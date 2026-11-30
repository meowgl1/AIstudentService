import { test } from "node:test";
import assert from "node:assert/strict";
import { STATUSES, transitionTicket, type Ticket, type TicketStatus } from "./domain.ts";

function baseTicket(status: TicketStatus): Ticket {
  return {
    ticketId: "11111111-1111-1111-1111-111111111111",
    status,
    studentName: "Jordan Lee",
    studentEmail: "jordan@student.torrens.edu.au",
    subject: "Test subject",
    body: "Test body",
    team: null,
    screening: null,
    draft: null,
    reply: null,
    reviewNote: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const ALLOWED: Record<TicketStatus, TicketStatus[]> = {
  RECEIVED: ["SCREENING"],
  SCREENING: ["DISCARDED", "ESCALATED", "ROUTING"],
  DISCARDED: [],
  ROUTING: ["DRAFTING", "NEEDS_ASSIGNMENT"],
  DRAFTING: ["PENDING_REVIEW", "ESCALATED"],
  PENDING_REVIEW: ["PUBLISHED", "ESCALATED"],
  NEEDS_ASSIGNMENT: ["DRAFTING"],
  ESCALATED: ["PUBLISHED"],
  PUBLISHED: [],
};

test("transitionTicket allows every documented transition", () => {
  for (const from of STATUSES) {
    for (const to of ALLOWED[from]) {
      const result = transitionTicket(baseTicket(from), to);
      assert.equal(result.status, to);
    }
  }
});

test("transitionTicket rejects every undocumented transition", () => {
  for (const from of STATUSES) {
    for (const to of STATUSES) {
      if (ALLOWED[from].includes(to)) continue;
      assert.throws(() => transitionTicket(baseTicket(from), to), /Invalid ticket transition/);
    }
  }
});

test("terminal states (DISCARDED, PUBLISHED) have no outgoing transitions", () => {
  assert.deepEqual(ALLOWED.DISCARDED, []);
  assert.deepEqual(ALLOWED.PUBLISHED, []);
});

test("transitionTicket bumps updatedAt and preserves other fields", () => {
  const ticket = baseTicket("RECEIVED");
  const result = transitionTicket(ticket, "SCREENING");
  assert.notEqual(result.updatedAt, ticket.updatedAt);
  assert.equal(result.ticketId, ticket.ticketId);
  assert.equal(result.studentEmail, ticket.studentEmail);
});
