// Smallest real check for server.ts's state machine: walks the terminal paths
// (assign -> approve -> PUBLISHED, assign -> reject -> manual reply -> PUBLISHED,
// and an off-topic ticket landing on ESCALATED via the real RAG retriever),
// plus the duplicate-submission guard, against a live instance. Hits the real
// DB + Voyage API. Run manually, not part of an automated suite.
//
// Usage: node --env-file=.env --import tsx src/server.smoke.ts
import assert from "node:assert/strict";
import { app } from "./server.ts";

interface ApiResponse {
  success: boolean;
  data: Record<string, unknown> & { ticketId?: string; status?: string };
  error: string | null;
}

async function main() {
  const server = app.listen(0);
  const port = (server.address() as { port: number }).port;
  const base = `http://localhost:${port}`;

  async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: ApiResponse }> {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
    const json = (await res.json()) as ApiResponse;
    return { status: res.status, json };
  }

  async function waitForStatus(ticketId: string, expected: string) {
    for (let i = 0; i < 30; i++) {
      const response = await call("GET", `/tickets/${ticketId}/status`);
      if (response.json.data.status === expected) return response;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Ticket ${ticketId} did not reach ${expected}`);
  }

  // Path A: assign -> approve (on-topic ticket, retriever should find FAQ chunks)
  const created = await call("POST", "/tickets", {
    studentName: "Jordan Lee", studentEmail: "jordan@student.torrens.edu.au",
    subject: "Forgot my password", body: "I forgot my student email password, how do I reset it?"
  });
  assert.equal(created.status, 202);
  assert.equal(created.json.data.status, "RECEIVED");
  const id = created.json.data.ticketId as string;
  await waitForStatus(id, "NEEDS_ASSIGNMENT");

  const duplicate = await call("POST", "/tickets", {
    studentName: "Jordan Lee", studentEmail: "jordan@student.torrens.edu.au",
    subject: "Forgot my password", body: "I forgot my student email password, how do I reset it?"
  });
  assert.equal(duplicate.status, 409, "resubmitting the same ticket should be blocked as a duplicate");

  const assigned = await call("PATCH", `/tickets/${id}/team`, { team: "IT" });
  assert.equal(assigned.json.data.status, "PENDING_REVIEW", JSON.stringify(assigned.json));
  const assignedDraft = assigned.json.data.draft as { content: string; sources: unknown[] };
  assert.equal(assignedDraft.sources.length > 0, true, "expected at least one FAQ source");

  const approved = await call("POST", `/tickets/${id}/approve`, { reviewedBy: "Priya" });
  assert.equal(approved.json.data.status, "PUBLISHED");

  const status = await call("GET", `/tickets/${id}/status`);
  const publishedReply = status.json.data.reply as { content: string };
  assert.equal(publishedReply.content, assignedDraft.content);
  console.log("PASS: create -> background states -> assign -> approve -> published, status reply matches draft, duplicate blocked");

  // Path C: off-topic ticket should be gated to ESCALATED by the retriever, not drafted
  const created3 = await call("POST", "/tickets", {
    studentName: "Alex", studentEmail: "alex@student.torrens.edu.au",
    subject: "Random question", body: "what is the weather like in tokyo today"
  });
  const id3 = created3.json.data.ticketId as string;
  await waitForStatus(id3, "NEEDS_ASSIGNMENT");
  const assigned3 = await call("PATCH", `/tickets/${id3}/team`, { team: "STUDENT_SERVICES" });
  assert.equal(assigned3.json.data.status, "ESCALATED", JSON.stringify(assigned3.json));
  assert.equal(assigned3.json.data.draft, null);
  console.log("PASS: off-topic ticket escalated instead of drafted");

  // Path B: assign -> reject -> manual reply
  const created2 = await call("POST", "/tickets", {
    studentName: "Sam", studentEmail: "sam@student.torrens.edu.au",
    subject: "Fee question", body: "When is my next payment due?"
  });
  const id2 = created2.json.data.ticketId as string;
  await waitForStatus(id2, "NEEDS_ASSIGNMENT");
  await call("PATCH", `/tickets/${id2}/team`, { team: "FINANCE" });
  const rejected = await call("POST", `/tickets/${id2}/reject`, { reason: "needs manual check", reviewedBy: "Priya" });
  assert.equal(rejected.json.data.status, "ESCALATED");

  const notYet = await call("POST", `/tickets/${id2}/approve`, {});
  assert.equal(notYet.status, 409, "approve must be blocked once escalated");

  const replied = await call("POST", `/tickets/${id2}/reply`, { content: "Handled manually.", repliedBy: "Priya" });
  assert.equal(replied.json.data.status, "PUBLISHED");
  console.log("PASS: create -> assign -> reject -> manual reply -> published, approve blocked after escalation");

  server.close();
  console.log("\nAll smoke checks passed.");
}

main().catch((err) => { console.error(err); process.exit(1); });
