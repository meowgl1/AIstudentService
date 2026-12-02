// Real end-to-end check for server.ts's full pipeline: screening -> routing ->
// retrieval -> drafting, running against the real DB, real Voyage embeddings,
// and real OpenRouter-backed LLM calls (no mocks). Walks every terminal path
// the state machine documents (docs/api/openapi.yaml TicketStatus), plus the
// duplicate-submission guard. Run manually, not part of an automated suite -
// it costs real API calls and takes a while because each ticket runs 2-3
// sequential LLM calls in the background.
//
// Usage: node --env-file=.env --import tsx src/server.smoke.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { app, createApp } from "./server.ts";
import { createTicketStoreFromEnv } from "./store.ts";
import type { Ticket } from "./domain.ts";

interface ApiResponse {
  success: boolean;
  data: Record<string, unknown> & { ticketId?: string; status?: string };
  error: string | null;
}

async function main() {
  const server = app.listen(0);
  const port = (server.address() as { port: number }).port;
  const base = `http://localhost:${port}`;

  // Tickets are content-hashed for the duplicate guard against the real,
  // shared DB - tag each one with a per-run nonce so re-running this script
  // minutes apart doesn't trip that guard on ticket creation itself.
  const RUN = Date.now();

  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: ApiResponse }> {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
    const json = (await res.json()) as ApiResponse;
    return { status: res.status, json };
  }

  // Each background step is a real LLM/API call, so give the pipeline real time
  // to run: up to 30s per ticket (60 polls x 500ms).
  async function waitForStatus(ticketId: string, expected: string | string[]) {
    const wanted = Array.isArray(expected) ? expected : [expected];
    for (let i = 0; i < 60; i++) {
      const response = await call("GET", `/tickets/${ticketId}/status`);
      if (wanted.includes(response.json.data.status as string)) return response;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`Ticket ${ticketId} did not reach ${wanted.join(" or ")}`);
  }

  // Path A: spam ticket -> screening discards it before routing/drafting ever run.
  const spam = await call("POST", "/tickets", {
    studentName: "Spam Bot", studentEmail: "spammer@student.torrens.edu.au",
    subject: "Special offer", body: `Buy our essay-writing service today! Get a 50% discount. Visit our website now. (run ${RUN})`
  });
  assert.equal(spam.status, 202);
  const spamId = spam.json.data.ticketId as string;
  await waitForStatus(spamId, "DISCARDED");
  console.log("PASS: spam ticket discarded by screening");

  // Path B: sensitive ticket -> screening escalates it directly, no draft.
  const sensitive = await call("POST", "/tickets", {
    studentName: "Jamie", studentEmail: "jamie@student.torrens.edu.au",
    subject: "I need support", body: `Another student has been sending me threatening messages, and I feel unsafe attending class. (run ${RUN})`
  });
  const sensitiveId = sensitive.json.data.ticketId as string;
  const sensitiveStatus = await waitForStatus(sensitiveId, "ESCALATED");
  assert.equal(sensitiveStatus.json.data.reply, null);
  console.log("PASS: sensitive ticket escalated by screening, no draft produced");

  // Path C: clear IT ticket -> auto screening+routing+drafting -> PENDING_REVIEW -> approve -> PUBLISHED.
  const itTicketBody = `I forgot my student email password, how do I reset it? (run ${RUN})`;
  const created = await call("POST", "/tickets", {
    studentName: "Jordan Lee", studentEmail: "jordan@student.torrens.edu.au",
    subject: "Forgot my password", body: itTicketBody
  });
  assert.equal(created.status, 202);
  assert.equal(created.json.data.status, "RECEIVED");
  const id = created.json.data.ticketId as string;
  await waitForStatus(id, "PENDING_REVIEW");

  const duplicate = await call("POST", "/tickets", {
    studentName: "Jordan Lee", studentEmail: "jordan@student.torrens.edu.au",
    subject: "Forgot my password", body: itTicketBody
  });
  assert.equal(duplicate.status, 409, "resubmitting the same ticket should be blocked as a duplicate");

  const afterDrafting = await call("GET", `/tickets/${id}`);
  assert.equal(afterDrafting.json.data.team, "IT_SUPPORT", "routing should have assigned the IT_SUPPORT team automatically");
  const draft = afterDrafting.json.data.draft as { content: string; sources: unknown[] };
  assert.equal(draft.sources.length > 0, true, "expected at least one FAQ source");

  const approved = await call("POST", `/tickets/${id}/approve`, { reviewedBy: "Priya" });
  assert.equal(approved.json.data.status, "PUBLISHED");

  const status = await call("GET", `/tickets/${id}/status`);
  const publishedReply = status.json.data.reply as { content: string };
  assert.equal(publishedReply.content, draft.content);
  console.log("PASS: auto screening -> routing -> drafting -> approve -> published, duplicate blocked");

  // Path D: a ticket routing couldn't confidently assign (team: null) lands on
  // NEEDS_ASSIGNMENT. Seeding it directly (rather than hoping an LLM call
  // returns null) keeps this deterministic; it still exercises the real
  // PATCH /team -> retrieve() -> draftReply() code path with no FAQ match.
  const store2 = createTicketStoreFromEnv();
  const app2 = createApp(store2);
  const server2 = app2.listen(0);
  const port2 = (server2.address() as { port: number }).port;
  const base2 = `http://localhost:${port2}`;
  const now = new Date().toISOString();
  const seeded: Ticket = {
    ticketId: randomUUID(),
    status: "NEEDS_ASSIGNMENT",
    studentName: "Alex", studentEmail: "alex@student.torrens.edu.au",
    subject: "Random question", body: "what is the weather like in tokyo today",
    team: null, screening: null, draft: null, reply: null, reviewNote: "Routing could not confidently assign a team.",
    createdAt: now, updatedAt: now,
  };
  await store2.create(seeded, "smoke-test-seed-hash");
  const assigned3Res = await fetch(`${base2}/tickets/${seeded.ticketId}/team`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ team: "STUDENT_SERVICES" })
  });
  const assigned3 = (await assigned3Res.json()) as ApiResponse;
  assert.equal(assigned3.data.status, "ESCALATED", JSON.stringify(assigned3));
  assert.equal(assigned3.data.draft, null);
  server2.close();
  console.log("PASS: NEEDS_ASSIGNMENT ticket escalated after manual team assignment (no FAQ match)");

  // Path E: finance ticket reaches PENDING_REVIEW -> staff rejects -> manual reply -> PUBLISHED.
  const created2 = await call("POST", "/tickets", {
    studentName: "Sam", studentEmail: "sam@student.torrens.edu.au",
    subject: "Fee question", body: `When is my next payment due? (run ${RUN})`
  });
  const id2 = created2.json.data.ticketId as string;
  await waitForStatus(id2, ["PENDING_REVIEW", "ESCALATED"]);
  const beforeReject = await call("GET", `/tickets/${id2}`);
  if (beforeReject.json.data.status === "PENDING_REVIEW") {
    const rejected = await call("POST", `/tickets/${id2}/reject`, { reason: "needs manual check", reviewedBy: "Priya" });
    assert.equal(rejected.json.data.status, "ESCALATED");
  }

  const notYet = await call("POST", `/tickets/${id2}/approve`, {});
  assert.equal(notYet.status, 409, "approve must be blocked once escalated");

  const replied = await call("POST", `/tickets/${id2}/reply`, { content: "Handled manually.", repliedBy: "Priya" });
  assert.equal(replied.json.data.status, "PUBLISHED");
  console.log("PASS: finance ticket -> reject -> manual reply -> published, approve blocked after escalation");

  server.close();
  console.log("\nAll smoke checks passed.");
}

main().catch((err) => { console.error(err); process.exit(1); });
