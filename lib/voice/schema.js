import { z } from "zod";

// How an agent's actions are written down, turned into what Gemini is told,
// and checked when it calls one. Used by the app's voice agent
// (lib/voice/tools.js) and the browser extension's (lib/browse/tools.js).

export const text = (description, max = 200) => ({ type: "STRING", description, max });
export const integer = (description) => ({ type: "INTEGER", description });
export const number = (description) => ({ type: "NUMBER", description });
export const flag = (description) => ({ type: "BOOLEAN", description });
export const choice = (options, description) => ({ type: "STRING", description, enum: options });
export const texts = (description) => ({ type: "ARRAY", description, items: { type: "STRING" } });
/** A list of small records, like several search results. */
export const records = (fields, description, max = 5) => ({ type: "ARRAY", description, fields, max });
export const optional = (field) => ({ ...field, optional: true });

/** An action that can't be done, with a message the agent can tell the user. */
export class VoiceError extends Error {}

function declareFields(fields) {
  const names = Object.keys(fields);
  return {
    type: "OBJECT",
    properties: Object.fromEntries(names.map((key) => [key, declare(fields[key])])),
    required: names.filter((key) => !fields[key].optional),
  };
}

function declare(field) {
  const { optional: _optional, max: _max, fields, ...schema } = field;
  return fields ? { ...schema, items: declareFields(fields) } : schema;
}

const checkFields = (fields) => z.object(Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, checkFor(field)])));

/** The list of actions in the form Gemini takes. */
export const declareTools = (tools) => Object.entries(tools).map(([name, { description, slow, fields }]) => {
  const names = Object.keys(fields);
  return {
    name,
    description,
    behavior: slow ? "NON_BLOCKING" : "BLOCKING",
    ...(names.length && { parameters: declareFields(fields) }),
  };
});

function checkFor(field) {
  let check;
  if (field.fields) check = z.array(checkFields(field.fields)).min(1).max(field.max);
  else if (field.enum) check = z.enum(field.enum);
  else if (field.type === "STRING") check = z.string().trim().min(1).max(field.max);
  else if (field.type === "INTEGER") check = z.coerce.number().int().min(1).max(1000);
  else if (field.type === "NUMBER") check = z.coerce.number().positive().max(1e9);
  else if (field.type === "BOOLEAN") check = z.boolean();
  else check = z.array(z.string().trim().min(1).max(100)).min(1).max(30);
  return field.optional ? check.optional() : check;
}

/** Returns `parseCall(name, args)`, which checks one call from the model and returns its clean arguments. */
export function createParser(tools) {
  const checks = Object.fromEntries(
    Object.entries(tools).map(([name, { fields }]) => [
      name,
      checkFields(fields),
    ])
  );
  return (name, args) => {
    if (!Object.hasOwn(checks, name)) throw new VoiceError(`There is no action called ${name}.`);
    const result = checks[name].safeParse(args || {});
    if (result.success) return result.data;
    throw new VoiceError(result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
  };
}
