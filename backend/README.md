# Backend (ticket persistence) — owned by Leng, integrated into /src by Thomas

## Current state

The ticket workflow (domain state machine, Postgres/in-memory store, Zod
validation, Express routes) was built here in `backend/src/` and has since
been moved into `src/` — `src/domain.ts`, `src/store.ts`, `src/validation.ts`,
`src/server.ts` — which is the production entrypoint (`npm run server`).
This folder now only holds DB tooling: `backend/migrations/` (SQL files,
gitignored — local only) and `backend/scripts/migrate.mjs` (the migration
runner, `npm run db:migrate`).

`backend/migrations/` has `0001_faq_embeddings.sql` (Thomas's RAG table).
There is still no `tickets` table migration.

## What this folder is expected to produce

A migration (`backend/migrations/0002_tickets.sql` or similar) for a
`tickets` table that backs `PostgresTicketStore` in `src/store.ts` — same
shape as the `Ticket` schema in `docs/api/openapi.yaml`:

- `ticket_id` (uuid, PK)
- `status` (text, one of the `TicketStatus` enum — see openapi.yaml)
- `student_name`, `student_email`, `subject`, `body`
- `team` (text, nullable, one of the `SupportTeam` enum)
- `screening` (jsonb, nullable) — `{isSpam, isSensitive, isPromptInjectionAttempt, needsHumanReview, reason}`
- `draft` (jsonb, nullable) — `{content, sources[], draftedAt}`
- `reply` (jsonb, nullable) — same shape as `draft` plus `publishedAt`, `publishedBy`
- `review_note` (text, nullable)
- `content_hash` (text) — duplicate-submission detection
- `created_at`, `updated_at` (timestamptz)

A `ticket_events` table (`ticket_id`, `event_type`, `details` jsonb,
`created_at`) is also needed — `store.ts`'s `logEvent()` writes to it.

## Coordination

This table lives in the same Render Postgres as `faq_embeddings` (ADR 0010).
Thomas owns `faq_embeddings`; don't rename/drop its columns from a `tickets`
migration. `DATABASE_URL` is already set as an env var on the Render web
service (`aistudentservice-705d`).

## Not in scope yet

- Auth on staff endpoints (deliberately open in the MVP — see the note at the
  top of `docs/api/openapi.yaml`).
- Rate limiting / duplicate-ticket detection described in
  `docs/api/openapi.yaml`'s `POST /tickets` (409/429 responses) — not
  implemented in the stub, add only when something actually exercises it.
