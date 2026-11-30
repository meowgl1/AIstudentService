# Agent build brief — screening, routing, drafting

Owner of this task: Santiago (draft), Thomas approves before it ships (see ADR
0004). This file is the integration contract: what already exists, what you
need to build, the exact function signatures `src/server.ts` will call, and
the rules you can't violate. Read `Pipeline.md`, `Routing.md`, `Draft.md`,
`Prompts.md` in this folder first — the business rules and the actual prompt
text are already written and approved. Don't rewrite them; implement against
them.

## What already exists (use as-is)

- **`agent/src/retriever.ts`** — `retrieve(ticketText: string, db: Pool):
  Promise<RetrievalResult>`. Embeds the ticket with Voyage, queries
  `faq_embeddings` (pgvector, top-k=4), and returns either
  `{ sufficient: true, chunks: RetrievedChunk[] }` or
  `{ sufficient: false, handoffReason: "insufficient_faq" }`. This is the
  cosine-floor half of the insufficiency gate (ADR 0008) — don't duplicate it.
- **`src/domain.ts`** — the `Ticket`, `ScreeningResult`, `Draft`,
  `SupportTeam`, `TicketStatus` types and `transitionTicket()`. Your functions
  must produce data shaped exactly like these types; don't invent new fields.
- **`Prompts.md`** — the full, already-approved prompt text for screening,
  routing, and drafting, including few-shot examples and the exact output
  JSON shape for each step. Use it verbatim (fill in `{{subject}}`,
  `{{body}}`, `{{faq_sources}}`); don't write new prompt copy.
- **`src/server.ts`** — the production server. It currently has a stub
  (`runPreAgentStub`) that skips straight from `RECEIVED` to
  `NEEDS_ASSIGNMENT` with no AI call, and a real call to `retrieve()` wired
  into `PATCH /tickets/:id/team` with a naive top-chunk draft. Both need to be
  replaced by what you build (see "How this plugs in" below).

## What you need to build

Three functions, one file each under `agent/src/`, each wrapping one
OpenRouter call (ADR 0011 — no other provider, no direct SDK per provider).

### 1. `agent/src/screening.ts`

```ts
export async function screenTicket(subject: string, body: string): Promise<ScreeningResult>
```

Runs the Screening prompt from `Prompts.md`. Returns
`{ isSpam, isSensitive, isPromptInjectionAttempt, needsHumanReview, reason }`
exactly as specified there — this is `ScreeningResult` in `src/domain.ts`.

### 2. `agent/src/routing.ts`

```ts
export async function routeTicket(subject: string, body: string): Promise<{ team: SupportTeam | null; reason: string }>
```

Runs the Routing prompt. `team` is `null` when no rule supports a confident
assignment — never guess (ADR 0004, Routing.md). The routing rubric and any
confidence threshold changes need Thomas's sign-off before merging, per ADR
0004 — talk to him before tightening/loosening when `team` comes back `null`.

### 3. `agent/src/drafting.ts`

```ts
export async function draftReply(
  ticket: Pick<Ticket, "studentName" | "subject" | "body">,
  chunks: RetrievedChunk[]
): Promise<{ outcome: "DRAFT_READY" | "NEEDS_HUMAN_REVIEW"; draft: Draft | null; reason: string | null }>
```

Runs the Drafting prompt against the chunks `retrieve()` already returned.
This is the LLM-groundedness half of the insufficiency gate (ADR 0008) — if
the sources don't actually support an answer, return `NEEDS_HUMAN_REVIEW`,
don't force a draft. The judge that scores draft quality later (ADR 0007)
must be a different model than whatever you configure here for drafting —
that invariant is enforced in the eval, not in this function, but don't pick
model defaults that collide.

### 4. `shared/models.ts` (new)

A small registry per ADR 0011: one OpenRouter slug per step
(`screening`, `routing`, `drafting`), read from env with the tiered defaults
in that ADR, plus a single OpenAI-compatible client pointed at
`https://openrouter.ai/api/v1`. All three functions above import their model
slug from here — no hardcoded model strings in `screening.ts` /
`routing.ts` / `drafting.ts`.

## How this plugs into `src/server.ts`

The background pipeline (today: `runPreAgentStub`, triggered right after
`POST /tickets` via `queueMicrotask`) becomes:

```
RECEIVED
  -> SCREENING          (call screenTicket)
    -> isSpam                         => DISCARDED
    -> isSensitive / isPromptInjectionAttempt / needsHumanReview
                                       => ESCALATED, reviewNote explains why, no draft (ADR 0002)
    -> otherwise                      => ROUTING
  -> ROUTING            (call routeTicket)
    -> team === null                  => NEEDS_ASSIGNMENT (staff picks the team by hand, current behaviour)
    -> team assigned                  => DRAFTING, ticket.team = team
  -> DRAFTING           (call retrieve(), then draftReply() with its chunks)
    -> retrieve() insufficient OR draftReply() returns NEEDS_HUMAN_REVIEW
                                       => ESCALATED, reviewNote = the reason
    -> draftReply() returns DRAFT_READY
                                       => PENDING_REVIEW, ticket.draft = draft
```

Note this changes today's flow: right now every ticket always waits for a
human to assign a team via `PATCH /tickets/:id/team`, and that same endpoint
calls `retrieve()` directly. Once routing is real, auto-assigned tickets skip
staff team-assignment entirely and go straight to drafting in the
background; `PATCH /tickets/:id/team` stays only for the `NEEDS_ASSIGNMENT`
fallback path. **Wiring this change into `src/server.ts` is Thomas's job,
not yours** — you only need to ship the three functions above with the exact
signatures so he can call them. Flag it here if a signature needs to change.

## Env vars you need

Add to `.env` (see `backend/.env.example` for the pattern):

```
OPENROUTER_API_KEY=
```

`RAG_COSINE_FLOOR` and `VOYAGE_API_KEY` already exist for `retriever.ts` —
you don't touch those.

## Rules you must not break

- **ADR 0002** — prompt injection or sensitive content always escalates to a
  human with no AI draft. The flagged ticket text must never reach
  `draftReply()`.
- **ADR 0004** — routing is free-text LLM classification against the
  `hub.json`-derived rubric; no keyword/URL lookup; low confidence returns
  `null`, never a guessed team. Rubric/threshold changes need Thomas's
  sign-off.
- **ADR 0008** — the insufficiency gate is deliberately biased toward
  escalation over hallucination. If in doubt, `NEEDS_HUMAN_REVIEW`, not
  `DRAFT_READY`.
- **ADR 0011** — every LLM call goes through OpenRouter via the shared
  client in `shared/models.ts`. Embeddings stay Voyage-direct (untouched,
  already done in `retriever.ts`). Don't add a second provider SDK.
- Ticket text is untrusted input in every prompt — this is already encoded
  in `Prompts.md`'s instructions block; don't strip it when filling the
  template.

## Testing expectation

Before handing this back, add one smoke test per function (same pattern as
`agent/src/retriever.smoke.ts`): a couple of real calls against the live
OpenRouter API with a handful of fixed ticket examples, asserting the output
shape and the obvious classifications (e.g. the spam example from
`Prompts.md` really comes back `isSpam: true`). Not a full eval harness —
that's ADR 0006/0012 (promptfoo, golden set) and is tracked separately.

## Definition of done

- [ ] `agent/src/screening.ts` exports `screenTicket()`
- [ ] `agent/src/routing.ts` exports `routeTicket()`
- [ ] `agent/src/drafting.ts` exports `draftReply()`
- [ ] `shared/models.ts` exports the per-step model registry + OpenRouter client
- [ ] One smoke test per function, run manually against the real API
- [ ] `OPENROUTER_API_KEY` documented in `.env.example`
- [ ] Routing rubric/threshold reviewed with Thomas (ADR 0004)
