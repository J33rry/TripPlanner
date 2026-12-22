// Reading what Gemini Decision answers. It doesn't write text: it picks one of
// the options it's given and says how likely each is.

const SURE = 0.8; // clear messages score 0.95 or more; anything under this gets a second opinion

/**
 * The answer as { category, rationale }. Throws when there isn't a sure one,
 * so that another model is asked. Google refuses to look at some messages at
 * all, which is an answer too: `blocked`.
 */
export function readDecision(body, { blocked }) {
  if (body?.error?.code === "prohibited_content" || body?.prompt_feedback?.block_reason) return { category: blocked, rationale: "Blocked by Google's own filter" };
  if (body?.error) throw new Error(String(body.error.message || body.error.code || "Decision failed").slice(0, 200));
  const { choice, probabilities } = body?.answers?.category ?? {};
  const likely = probabilities?.[choice];
  if (typeof choice !== "string" || !Number.isFinite(likely)) throw new Error("Decision gave no answer");
  if (likely < SURE) throw new Error(`Decision wasn't sure: ${choice} ${likely.toFixed(2)}`);
  return { category: choice, rationale: `${choice} ${likely.toFixed(2)}` };
}
