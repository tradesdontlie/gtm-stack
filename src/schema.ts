import { readFileSync } from "node:fs";

/** The subset of JSON Schema this suite uses. An unknown keyword throws, so no rule is silently skipped. */
export type Schema = {
  $ref?: string;
  type?: "object" | "array" | "string" | "number" | "integer" | "boolean";
  const?: unknown;
  enum?: unknown[];
  anyOf?: Schema[];
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean | Schema;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  exclusiveMinimum?: number;
  maximum?: number;
  description?: string;
};

const KNOWN = new Set([
  "$ref", "type", "const", "enum", "anyOf", "properties", "required", "additionalProperties", "items",
  "minItems", "maxItems", "minLength", "maxLength", "pattern", "minimum", "exclusiveMinimum", "maximum", "description",
]);

const document = JSON.parse(readFileSync(new URL("../schema/launch-package.schema.json", import.meta.url), "utf8")) as {
  $defs: Record<string, Schema>;
};

const typeOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

function walk(schema: Schema, value: unknown, at: string, out: string[]): void {
  for (const key of Object.keys(schema)) if (!KNOWN.has(key)) throw new Error(`Schema keyword not supported: ${key}`);
  if (schema.$ref) return walk(definition(schema.$ref.replace("#/$defs/", "")), value, at, out);
  if (schema.anyOf) {
    const attempts = schema.anyOf.map((option) => {
      const errors: string[] = [];
      walk(option, value, at, errors);
      return errors;
    });
    if (attempts.some((errors) => errors.length === 0)) return;
    // The closest branch explains the mistake best.
    out.push(...attempts.reduce((best, next) => (next.length < best.length ? next : best)));
    return;
  }
  if ("const" in schema && value !== schema.const) out.push(`${at}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) out.push(`${at}: must be one of ${schema.enum.join(", ")}`);
  if (schema.type) {
    const actual = typeOf(value);
    const ok = schema.type === "integer" ? Number.isInteger(value) : actual === schema.type;
    if (!ok || (actual === "number" && !Number.isFinite(value))) {
      out.push(`${at}: must be ${schema.type}, found ${actual}`);
      return;
    }
  }
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.trim().length < schema.minLength) out.push(`${at}: must not be empty`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) out.push(`${at}: has ${value.length} characters. Say it in at most ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) out.push(`${at}: does not match ${schema.pattern}`);
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) out.push(`${at}: must be at least ${schema.minimum}`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) out.push(`${at}: must be more than ${schema.exclusiveMinimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) out.push(`${at}: must be at most ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) out.push(`${at}: needs at least ${schema.minItems}`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) out.push(`${at}: has ${value.length}. Keep the ${schema.maxItems} most important`);
    if (schema.items) value.forEach((item, i) => walk(schema.items!, item, `${at}[${i}]`, out));
  } else if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of schema.required ?? []) if (!Object.hasOwn(record, key)) out.push(`${at}: missing "${key}"`);
    for (const [key, item] of Object.entries(record)) {
      const property = schema.properties && Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
      if (property) walk(property, item, `${at}.${key}`, out);
      else if (schema.additionalProperties === false) out.push(`${at}: unexpected "${key}"`);
      else if (typeof schema.additionalProperties === "object") walk(schema.additionalProperties, item, `${at}.${key}`, out);
    }
  }
}

function definition(name: string): Schema {
  const found = document.$defs[name];
  if (!found) throw new Error(`No schema named ${name}`);
  return found;
}

/** Returns what is wrong with `value`, or an empty list. */
export function check(schema: string | Schema, value: unknown, at = typeof schema === "string" ? schema : "input"): string[] {
  const out: string[] = [];
  walk(typeof schema === "string" ? definition(schema) : schema, value, at, out);
  return out;
}

/** A named definition with every reference filled in, for a reader that does not have our schema file. */
export function inlined(name: string): Schema {
  const expand = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(expand);
    if (value === null || typeof value !== "object") return value;
    if ("$ref" in value) return expand(definition(String(value.$ref).replace("#/$defs/", "")));
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expand(item)]));
  };
  return expand(definition(name)) as Schema;
}

/** Reads JSON in a known form. The message names what is wrong in `where`. */
export function parse<T>(text: string, schema: Schema, where: string): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${where} is not valid JSON: ${(error as Error).message}`);
  }
  const mistakes = check(schema, value, where);
  if (mistakes.length) throw new Error(`${where} is not in the right form: ${mistakes.join("; ")}.`);
  return value as T;
}
