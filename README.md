# AIstudentService

An AI-assisted student support ticket portal for Torrens University, built as an ATW306 group project.

**Live:** https://aistudentservice-705d.onrender.com

## The problem

A student with a question doesn't know which of Torrens's support teams to contact, or writes to the wrong one and waits days for a redirect. Staff spend time triaging requests that a clear FAQ already answers.

## The solution

One portal. A student submits one ticket. The system screens it, routes it to the right team, and drafts a reply from the real Torrens FAQ using retrieval-augmented generation (RAG) with cited sources. A staff member reviews and approves every reply before the student ever sees it. Nothing reaches a student without a human in the loop.

## How it works

Each ticket moves through four stages, and every stage can hand the ticket to a human instead of letting an AI draft a reply:

```
Screening → Routing → RAG retrieval → Drafting → Published
    ↓           ↓                          ↓          ↑
Discarded   Needs team            Escalated ─────────┘
(spam)      (no confident            (insufficient FAQ match,
             match → staff            sensitive content, a prompt-
             assigns manually)        injection attempt, or a
                                       staff rejection)
```

- **Screening** classifies the ticket for spam, sensitive content, and prompt-injection attempts. Spam is discarded. Sensitive or uncertain tickets skip the AI draft entirely and go straight to staff ([ADR 0002](docs/adr/0002-injection-escalates-to-human.md)).
- **Routing** assigns one of the 8 real Torrens support teams, derived from the university's own support-contact data, not placeholder categories ([ADR 0003](docs/adr/0003-support-teams-from-hub-json.md), [ADR 0004](docs/adr/0004-llm-routing-on-free-text.md)). If routing can't confidently pick a team, the ticket waits for a staff member to assign one by hand.
- **Drafting** retrieves the most relevant FAQ chunks from a pgvector-backed corpus of real, scraped Torrens support pages and writes a reply grounded in them. If nothing relevant clears the similarity floor, the ticket escalates to a human instead of guessing ([ADR 0008](docs/adr/0008-retrieval-topk-and-insufficiency-gate.md)).
- All LLM calls run through OpenRouter, so the model behind each step is a config value, not a hardcoded vendor lock-in ([ADR 0011](docs/adr/0011-llm-via-openrouter-per-step-config.md)).

Every non-obvious decision behind this flow is written down as an Architecture Decision Record in [`docs/adr/`](docs/adr/), dated and amendable, so it doesn't just live in one person's head.

## Engineering rigor

- **25 unit tests** (domain state transitions, request validation, LLM JSON parsing) run in under half a second with no external dependencies.
- **Real end-to-end tests** exercise the full pipeline against the live Postgres database, OpenRouter, and Voyage embeddings, with no mocks.
- **Real browser tests** (Playwright) drive both the student and staff web pages against the running backend.
- **12 ADRs** document and justify the project's non-obvious design decisions, including two cases this week where a change was caught contradicting a documented decision and reverted before it shipped.
- **No secrets in the repo.** The full git history was scanned for API key patterns before this repo went public; none were found.

## Tech stack

| Layer | Choice |
| --- | --- |
| Backend | TypeScript, Node.js, Express |
| Validation | Zod |
| Database | PostgreSQL + pgvector |
| LLM access | OpenRouter (model chosen per pipeline step, not hardcoded) |
| Embeddings | Voyage AI |
| Frontend | Plain HTML/CSS/JS, no framework |

## Known limitations

- **No staff authentication yet.** The staff endpoints are open in this MVP; only synthetic data is used.
- **The "urgent" safety path is decided but not built.** [ADR 0005](docs/adr/0005-urgent-path-hardcoded-frontend-message.md) specifies a hardcoded crisis-message path for imminent-harm tickets; it hasn't been implemented.
- **No automated eval harness yet.** [ADR 0006](docs/adr/0006-golden-set-format-and-metrics.md), [0007](docs/adr/0007-draft-quality-llm-judge.md), and [0012](docs/adr/0012-eval-harness-promptfoo.md) specify a golden set and a promptfoo-based harness for measuring routing accuracy and draft quality; this is still manual, ad hoc verification rather than a repeatable benchmark.

## Project role

This repository is assembled and maintained by Thomas (project manager / integrator) from a team's parallel work across backend, agent, and frontend branches. Thomas checks every merge against the ADRs before treating it as done. That check caught two contradicting changes this week alone.

## Links

- Live deploy: https://aistudentservice-705d.onrender.com
- Design decisions: [`docs/adr/`](docs/adr/)
- API contract: [`docs/api/openapi.yaml`](docs/api/openapi.yaml)
