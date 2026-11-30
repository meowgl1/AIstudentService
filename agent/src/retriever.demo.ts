// Demo script for showing the RAG retriever live: runs a few real ticket texts
// through retrieve() against the real Voyage embeddings + pgvector DB, and prints
// every candidate chunk with its cosine similarity score and whether it cleared
// the COSINE_FLOOR gate (ADR 0008). Not a test - just readable evidence for a demo.
//
// Usage: node --env-file=.env --import tsx agent/src/retriever.demo.ts
import pg from "pg";
import { retrieve } from "./retriever.ts";

const COSINE_FLOOR = Number(process.env.RAG_COSINE_FLOOR ?? "0.5");

const CASES = [
  { label: "On-topic (IT)", text: "I forgot my student email password, how do I reset it?" },
  { label: "On-topic (Finance)", text: "When is my next tuition payment due?" },
  { label: "Borderline", text: "My unit isn't showing up anywhere, not sure if it's enrolment or a tech issue." },
  { label: "Off-topic", text: "what is the weather like in tokyo today" },
];

async function main() {
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: true });

  console.log(`Cosine floor (gate threshold): ${COSINE_FLOOR}\n`);

  for (let i = 0; i < CASES.length; i++) {
    const { label, text } = CASES[i];
    console.log(`\n=== ${label} ===`);
    console.log(`Ticket: "${text}"`);

    try {
      const result = await retrieve(text, db);

      if (result.sufficient) {
        console.log(`Result: SUFFICIENT (top score clears ${COSINE_FLOOR})`);
        console.log("Retrieved chunks (ordered by similarity):");
        for (const chunk of result.chunks) {
          const gate = chunk.similarity >= COSINE_FLOOR ? "PASS" : "below floor";
          console.log(`  [${chunk.similarity.toFixed(4)}] (${gate}) ${chunk.team} - ${chunk.title}`);
          console.log(`           ${chunk.sectionId}`);
        }
      } else {
        console.log(`Result: INSUFFICIENT (handoffReason=${result.handoffReason})`);
        console.log(`Best similarity was ${result.bestSimilarity.toFixed(4)}, below the ${COSINE_FLOOR} floor -> escalated to staff.`);
      }
    } catch (err) {
      // ponytail: Voyage's free tier is 3 requests/minute without a payment method
      // on file. If this fires mid-demo, wait ~20s and re-run rather than retrying here.
      console.log(`Could not retrieve (Voyage API error - likely the free-tier rate limit): ${(err as Error).message}`);
    }

    // Stay under Voyage's 3 RPM free-tier limit between cases.
    if (i < CASES.length - 1) await new Promise((resolve) => setTimeout(resolve, 20000));
  }

  await db.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
