# Agent (screening / routing / RAG / drafting) — owned by Thomas

See `Pipeline.md`, `Routing.md`, `Draft.md`, `Prompts.md` in this folder for
the business rules and LLM prompts. This file is the integration contract:
what `src/server.ts` (repo root) expects to call, and what's wired up today.

## Current state

`src/server.ts` runs the full pipeline in its background task
(`runAgentPipeline`, triggered after `POST /tickets`):
`screenTicket()` -> `routeTicket()` -> `retrieve()` -> `draftReply()`.
Spam is discarded; sensitive/prompt-injection/uncertain screening results and
tickets routing can't confidently assign escalate to staff; everything else
gets a team and a draft attempt. If routing can't confidently pick a team,
the ticket still lands on `NEEDS_ASSIGNMENT` for a staff member to assign by
hand — `PATCH /tickets/:id/team` then runs the same retrieve+draft step
(`draftFromRetrieval`) that the automatic path uses.

`retrieve()` needs a live `pg.Pool` (`DATABASE_URL`) and `VOYAGE_API_KEY`;
`screenTicket`/`routeTicket`/`draftReply` need `OPENROUTER_API_KEY` — all
already set as env vars on the Render web service (`aistudentservice-705d`).
`retrieve()` only returns FAQ chunks or a sufficiency verdict; `draftReply()`
writes the actual reply text and validates every cited source against the
retrieved chunks.

## Not in scope yet

- The LLM groundedness check on the drafted reply (the second half of the
  insufficiency gate per ADR 0008 — `retriever.ts` only does the cosine-floor
  half; `draftReply()` can still independently return `NEEDS_HUMAN_REVIEW`
  when the retrieved chunks don't support an answer, but there's no separate
  post-hoc check of the LLM's own draft).
