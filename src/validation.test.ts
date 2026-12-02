import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  approveSchema,
  assignTeamSchema,
  createTicketSchema,
  editDraftSchema,
  listTicketsQuerySchema,
  manualReplySchema,
  rejectSchema,
  ticketIdSchema,
} from "./validation.ts";

const validTicket = {
  studentName: "Jordan Lee",
  studentEmail: "jordan@student.torrens.edu.au",
  subject: "Forgot my password",
  body: "I forgot my student email password, how do I reset it?",
};

test("createTicketSchema accepts a valid ticket", () => {
  const result = createTicketSchema.safeParse(validTicket);
  assert.equal(result.success, true);
});

test("createTicketSchema rejects a missing field", () => {
  const { subject, ...rest } = validTicket;
  assert.equal(createTicketSchema.safeParse(rest).success, false);
});

test("createTicketSchema rejects an invalid email", () => {
  const result = createTicketSchema.safeParse({ ...validTicket, studentEmail: "not-an-email" });
  assert.equal(result.success, false);
});

test("createTicketSchema rejects an empty subject or body", () => {
  assert.equal(createTicketSchema.safeParse({ ...validTicket, subject: "" }).success, false);
  assert.equal(createTicketSchema.safeParse({ ...validTicket, body: "" }).success, false);
});

test("createTicketSchema rejects an oversized body", () => {
  const result = createTicketSchema.safeParse({ ...validTicket, body: "x".repeat(4001) });
  assert.equal(result.success, false);
});

test("createTicketSchema rejects unknown extra fields (.strict())", () => {
  const result = createTicketSchema.safeParse({ ...validTicket, isAdmin: true });
  assert.equal(result.success, false);
});

test("createTicketSchema trims whitespace", () => {
  const result = createTicketSchema.safeParse({ ...validTicket, studentName: "  Jordan Lee  " });
  assert.equal(result.success, true);
  assert.equal(result.success && result.data.studentName, "Jordan Lee");
});

test("ticketIdSchema accepts a UUID and rejects garbage", () => {
  assert.equal(ticketIdSchema.safeParse(randomUUID()).success, true);
  assert.equal(ticketIdSchema.safeParse("not-a-uuid").success, false);
});

test("listTicketsQuerySchema applies defaults and coerces numeric strings", () => {
  const result = listTicketsQuerySchema.safeParse({});
  assert.equal(result.success, true);
  assert.equal(result.success && result.data.page, 1);
  assert.equal(result.success && result.data.limit, 20);

  const coerced = listTicketsQuerySchema.safeParse({ page: "2", limit: "50" });
  assert.equal(coerced.success, true);
  assert.equal(coerced.success && coerced.data.page, 2);
  assert.equal(coerced.success && coerced.data.limit, 50);
});

test("listTicketsQuerySchema rejects an unknown status or team", () => {
  assert.equal(listTicketsQuerySchema.safeParse({ status: "NOT_A_STATUS" }).success, false);
  assert.equal(listTicketsQuerySchema.safeParse({ team: "NOT_A_TEAM" }).success, false);
});

test("listTicketsQuerySchema rejects limit above 100", () => {
  assert.equal(listTicketsQuerySchema.safeParse({ limit: "101" }).success, false);
});

test("assignTeamSchema accepts a known team and rejects an unknown one", () => {
  assert.equal(assignTeamSchema.safeParse({ team: "IT_SUPPORT" }).success, true);
  assert.equal(assignTeamSchema.safeParse({ team: "MARKETING" }).success, false);
});

test("editDraftSchema requires non-empty content, editedBy optional", () => {
  assert.equal(editDraftSchema.safeParse({ content: "Updated reply." }).success, true);
  assert.equal(editDraftSchema.safeParse({ content: "" }).success, false);
  assert.equal(editDraftSchema.safeParse({ content: "Updated reply.", editedBy: "Priya" }).success, true);
});

test("approveSchema accepts an empty body (reviewedBy optional)", () => {
  assert.equal(approveSchema.safeParse({}).success, true);
});

test("rejectSchema requires a reason", () => {
  assert.equal(rejectSchema.safeParse({ reason: "needs manual check" }).success, true);
  assert.equal(rejectSchema.safeParse({}).success, false);
});

test("manualReplySchema requires non-empty content", () => {
  assert.equal(manualReplySchema.safeParse({ content: "Handled manually." }).success, true);
  assert.equal(manualReplySchema.safeParse({ content: "" }).success, false);
});
