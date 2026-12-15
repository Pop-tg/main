import { Hono } from "hono";
import type { Settings, TokenInfo } from "../../shared/api";
import { HttpError, type AppEnv } from "../types";
import { randomToken, sha256 } from "../lib/crypto";
import { getSetting, setSettings } from "../lib/settings";
import { verifyToken } from "../lib/cloudflare";
import { optionalUrl } from "../lib/validate";
import { idParam, jsonBody } from "../lib/input";

const settings = new Hono<AppEnv>();
const tokenFields = "id, name, prefix, last_used_at, created_at";
settings.get("/tokens", (c) => c.json(c.env.DB.query<TokenInfo, []>(`SELECT ${tokenFields} FROM api_tokens ORDER BY id DESC`).all()));
settings.post("/tokens", async (c) => {
  if (c.get("auth") !== "session") throw new HttpError(403, "Sign in to the dashboard to create tokens");
  const body = await jsonBody(c);
  const name = String(body.name ?? "").trim().slice(0, 60) || "API token";
  const token = `pop_${randomToken(24)}`;
  const row = c.env.DB.query<TokenInfo, [string, string, string, number]>(
    `INSERT INTO api_tokens (name, token_hash, prefix, created_at) VALUES (?, ?, ?, ?) RETURNING ${tokenFields}`,
  ).get(name, sha256(token), token.slice(0, 10), Date.now())!;
  return c.json({ ...row, token }, 201);
});
settings.delete("/tokens/:id", (c) => {
  c.env.DB.query("DELETE FROM api_tokens WHERE id = ?").run(idParam(c.req.param("id")));
  return c.json({ ok: true });
});

settings.get("/settings", (c) => {
  const env = c.env;
  return c.json({
    default_redirect_type: getSetting(env, "default_redirect_type") === "301" ? 301 : 302,
    root_redirect: getSetting(env, "root_redirect") ?? "",
    not_found_url: getSetting(env, "not_found_url") ?? "",
    track_clicks: getSetting(env, "track_clicks") !== "0",
    click_retention_days: Number(env.CLICK_RETENTION_DAYS ?? 365),
    cloudflare: env.CF_API_TOKEN?.trim() ? "secret" : getSetting(env, "cf_api_token") ? "settings" : null,
    cf_target: env.CF_TARGET || null,
  } satisfies Settings);
});
settings.patch("/settings", async (c) => {
  if (c.get("auth") !== "session") throw new HttpError(403, "Settings can only be changed from the dashboard");
  const body = await jsonBody(c);
  const update: Record<string, string | null> = {};
  if ("default_redirect_type" in body) update.default_redirect_type = Number(body.default_redirect_type) === 301 ? "301" : "302";
  if ("root_redirect" in body) update.root_redirect = optionalUrl(body.root_redirect, "Root redirect");
  if ("not_found_url" in body) update.not_found_url = optionalUrl(body.not_found_url, "Not-found URL");
  if ("track_clicks" in body) update.track_clicks = body.track_clicks ? "1" : "0";
  if ("cf_api_token" in body) {
    if (c.env.CF_API_TOKEN?.trim()) throw new HttpError(409, "The Cloudflare token is managed by CF_API_TOKEN.");
    const token = String(body.cf_api_token ?? "").trim();
    if (token) await verifyToken(token);
    update.cf_api_token = token || null;
  }
  setSettings(c.env, update);
  return c.json({ ok: true });
});

export default settings;
