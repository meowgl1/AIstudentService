import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJsonResponse } from "./models.ts";

test("parseJsonResponse parses plain JSON", () => {
  assert.deepEqual(parseJsonResponse('{"a":1}'), { a: 1 });
});

test("parseJsonResponse strips ```json fences", () => {
  const content = '```json\n{"a":1}\n```';
  assert.deepEqual(parseJsonResponse(content), { a: 1 });
});

test("parseJsonResponse strips fences without a language tag", () => {
  const content = '```\n{"a":1}\n```';
  assert.deepEqual(parseJsonResponse(content), { a: 1 });
});

test("parseJsonResponse strips fences with surrounding prose", () => {
  const content = 'Sure, here you go:\n```json\n{"a":1}\n```\nLet me know if you need more.';
  assert.deepEqual(parseJsonResponse(content), { a: 1 });
});

test("parseJsonResponse throws on invalid JSON", () => {
  assert.throws(() => parseJsonResponse("not json"));
});
