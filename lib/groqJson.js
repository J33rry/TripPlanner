import "server-only";
import Groq from "groq-sdk";
import { DEFAULT_GROQ_MODEL } from "./constants";
import { count, trackedFetch } from "./metrics";

export const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, fetch: trackedFetch("groq") });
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
 * Asks for JSON matching a schema. Each model has its own allowance on Groq, so
 * when the first one is busy or fails, the next is asked. Only the last one waits and retries.
 */
export async function askJson(models, question, { signal } = {}) {
  const list = [...new Set(models)];
  for (const [index, model] of list.entries()) {
    const last = index === list.length - 1;
    try {
      return await ask(model, question, { signal, maxRetries: last ? 1 : 0 });
    } catch (err) {
      if (last || signal?.aborted) throw err;
      console.warn(`${model} couldn’t answer (${question.name}):`, String(err?.message ?? err).slice(0, 160));
    }
  }
}
