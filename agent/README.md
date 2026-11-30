# Agent (screening / routing / RAG / drafting) — owned by Thomas

See `Pipeline.md`, `Routing.md`, `Draft.md`, `Prompts.md` in this folder for
the business rules and LLM prompts. This file is the integration contract:
what `src/server.ts` (repo root) expects to call, and what's wired up today.

## Current state

`src/server.ts` calls `retrieve()` from `agent/src/retriever.ts` on
`PATCH /tickets/:id/team`: if the result is sufficient, it builds a `Draft`
from `result.chunks` and moves the ticket to `PENDING_REVIEW`; otherwise it
sets `reviewNote` and escalates. Screening and routing aren't called yet —
every new ticket still goes straight to `NEEDS_ASSIGNMENT` (via a stub
pipeline in `src/server.ts`) and waits for a staff member to pick a team by
hand.

`retrieve()` needs a live `pg.Pool` (`DATABASE_URL`) and `VOYAGE_API_KEY` —
both already set as env vars on the Render web service
(`aistudentservice-705d`). It only returns FAQ chunks or a sufficiency
verdict; it does **not** write the reply text. `Draft.content` today is a
naive concatenation of the top chunk; the real LLM drafting step
(`Prompts.md`) still needs to replace it, once OpenRouter is wired per
ADR 0011.

## Not in scope yet

- Screening and routing as LLM calls (`Prompts.md` has the prompts, nothing
  calls them yet). Until then, tickets skip straight to `NEEDS_ASSIGNMENT`
  and staff assign the team manually — this is a deliberate simplification
  in `src/server.ts`, not a bug.
- The LLM groundedness check on the drafted reply (the second half of the
  insufficiency gate per ADR 0008 — `retriever.ts` only does the cosine-floor
  half).
