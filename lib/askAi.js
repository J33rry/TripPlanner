import "server-only";
import Groq from "groq-sdk";
import { askDecision, askGemini, decisionReady, geminiEnabled, geminiReady } from "./askGemini";
import { DEFAULT_GROQ_MODEL } from "./constants";
import { count, trackedFetch } from "./metrics";

// Trip planning's AI: Gemini Live answers, and Groq steps in when it's busy or
// fails. Either one works alone.

/** Null without a key. Its browser search is also what finds travel guides. */
export const groq = process.env.GROQ_API_KEY ? new Groq({ apiKey: process.env.GROQ_API_KEY, fetch: trackedFetch("groq") }) : null;
export const hasAi = () => Boolean(groq) || geminiEnabled();
export const SMALL_MODEL = "openai/gpt-oss-20b";
export const mainModel = () => process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;

async function ask(model, { system, user, name, schema, tokens, temperature = 0 }, options) {
  const strict = model.startsWith("openai/gpt-oss");
  const completion = await groq.chat.completions.create(
    {
      model,
      messages: [
        { role: "system", content: strict ? system : `${system}\n\nAnswer only with JSON matching this schema:\n${JSON.stringify(schema)}` },
        { role: "user", content: user },
      ],
      temperature,
      max_completion_tokens: tokens,
      ...(strict
        ? { reasoning_effort: "low", response_format: { type: "json_schema", json_schema: { name, schema, strict: true } } }
        : { response_format: { type: "json_object" } }),
    },
    options
  );
  count("generate.tokens", completion.usage?.total_tokens || 0);
  return JSON.parse(completion.choices?.[0]?.message?.content || "{}");
}

/**
 * Asks for JSON matching a schema: { system, user, name, schema, tokens, temperature }.
 * Gemini first, then the given Groq models in turn, as each has its own
 * allowance. Only the last one waits and retries. Throws when none could answer.
 */
export async function askJson(models, question, { signal } = {}) {
  const list = groq ? [...new Set(models)] : [];
  const steps = [
    ...(geminiReady() || (geminiEnabled() && !list.length) ? [["Gemini", () => askGemini(question, { signal })]] : []),
    ...list.map((model, index) => [model, () => ask(model, question, { signal, maxRetries: index === list.length - 1 ? 1 : 0 })]),
  ];
  for (const [index, [name, run]] of steps.entries()) {
    try {
      return await run();
    } catch (err) {
      if (index === steps.length - 1 || signal?.aborted) throw err;
      console.warn(`${name} couldn’t answer (${question.name}):`, String(err?.message ?? err).slice(0, 160));
    }
  }
  throw new Error("No AI is set up");
}

/**
 * Asks which of `question.options` fits, for the safety checks: Gemini Decision
 * first, as it's made for this, then the same models as askJson. Throws when
 * none could answer.
 */
export async function askChoice(models, question, options = {}) {
  if (decisionReady()) {
    try {
      return await askDecision(question, options);
    } catch (err) {
      if (options.signal?.aborted) throw err;
      console.warn(`Gemini Decision couldn’t answer (${question.name}):`, String(err?.message ?? err).slice(0, 160));
    }
  }
  return askJson(models, question, options);
}
