import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { HttpError, type AppEnv } from "../types";
import { randomToken, sha256 } from "./crypto";
import type { Oidc } from "./oidc";

const COOKIE = "pop_session";
const TTL = 12 * 3_600_000;

export function createSession(c: Context<AppEnv>, oidc: Oidc) {
  destroySession(c);
  const token = randomToken();
  const now = Date.now();
  c.env.DB.query("INSERT INTO sessions (id, expires_at, created_at) VALUES (?, ?, ?)").run(sha256(oidc.namespace + token), now + TTL, now);
  setCookie(c, COOKIE, token, {
    path: "/_/", httpOnly: true, sameSite: "Lax", maxAge: TTL / 1000,
    secure: oidc.callback.protocol === "https:",
  });
}

export function destroySession(c: Context<AppEnv>) {
  const token = getCookie(c, COOKIE);
  if (!token) return;
  if (c.env.OIDC) c.env.DB.query("DELETE FROM sessions WHERE id = ?").run(sha256(c.env.OIDC.namespace + token));
  deleteCookie(c, COOKIE, { path: "/_/" });
}

export function currentSession(c: Context<AppEnv>) {
  const token = getCookie(c, COOKIE);
  if (!token || !c.env.OIDC) return null;
  const id = sha256(c.env.OIDC.namespace + token);
  return c.env.DB.query("SELECT 1 FROM sessions WHERE id = ? AND expires_at > ?").get(id, Date.now()) ? id : null;
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const bearer = c.req.header("authorization")?.match(/^Bearer\s+(\S+)$/i);
  if (c.req.header("authorization") && !bearer) throw new HttpError(401, "Invalid authorization header");
  if (bearer) {
    const token = c.env.DB.query<{ id: number; last_used_at: number | null }, [string]>(
      "SELECT id, last_used_at FROM api_tokens WHERE token_hash = ?",
    ).get(sha256(bearer[1]));
    if (!token) throw new HttpError(401, "Invalid API token");
    if (!token.last_used_at || Date.now() - token.last_used_at > 3_600_000) {
      c.env.DB.query("UPDATE api_tokens SET last_used_at = ? WHERE id = ?").run(Date.now(), token.id);
    }
    c.set("auth", "token");
  } else {
    if (!currentSession(c)) throw new HttpError(401, "Not signed in");
    c.set("auth", "session");
  }
  await next();
};

const attempts = new Map<string, number>();
let minute = 0;
export function rateLimit(c: Context<AppEnv>, scope: string) {
  const now = Math.floor(Date.now() / 60_000);
  if (minute !== now) {
    attempts.clear();
    minute = now;
  }
  const ip = c.env.CLIENT_IP_HEADER ? c.req.header(c.env.CLIENT_IP_HEADER) : c.env.clientIP;
  const key = `${scope}:${ip}`;
  const count = attempts.get(key) ?? 0;
  if (count >= 10) throw new HttpError(429, "Too many attempts. Wait a minute and try again.");
  attempts.set(key, count + 1);
}
