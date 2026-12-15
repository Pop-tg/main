import type { Context } from "hono";
import { HttpError, type AppEnv } from "../types";

export async function jsonBody(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  const input = await c.req.json<unknown>().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new HttpError(400, "Expected a JSON object");
  return input as Record<string, unknown>;
}

export function idParam(value: string) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, "Invalid id");
  return id;
}
