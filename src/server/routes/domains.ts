import { Hono } from "hono";
import type { Domain } from "../../shared/api";
import { HttpError, type AppEnv, type Env } from "../types";
import { attachDomain, attachedHostnames, cfToken, detachDomain } from "../lib/cloudflare";
import { normalizeHost, optionalUrl } from "../lib/validate";
import { idParam, jsonBody } from "../lib/input";

type DomainRow = Omit<Domain, "links" | "connected">;

const domains = new Hono<AppEnv>();
const tokenFor = (env: Env) => env.CF_TARGET && cfToken(env);
function domainById(env: Env, id: number) {
  const row = env.DB.query<DomainRow, [number]>("SELECT * FROM domains WHERE id = ?").get(id);
  if (!row) throw new HttpError(404, "Domain not found");
  return row;
}

domains.get("/", async (c) => {
  const rows = c.env.DB.query<Omit<Domain, "connected">, []>(
    "SELECT d.*, (SELECT COUNT(*) FROM links WHERE domain = d.hostname) AS links FROM domains d ORDER BY d.hostname",
  ).all();
  const token = tokenFor(c.env);
  const attached = token && rows.length
    ? await attachedHostnames(c.env, token, rows.map((d) => d.hostname)).catch(() => null) : null;
  return c.json(rows.map((d) => ({ ...d, connected: attached?.has(d.hostname) ?? null })));
});

domains.post("/", async (c) => {
  const body = await jsonBody(c);
  const host = normalizeHost(body.hostname);
  const root = optionalUrl(body.root_redirect, "Root redirect");
  const nf = optionalUrl(body.not_found_url, "Not-found URL");
  if (c.env.DB.query("SELECT 1 FROM domains WHERE hostname = ?").get(host)) throw new HttpError(409, `${host} is already added`);
  const token = tokenFor(c.env);
  if (token) await attachDomain(c.env, token, host);
  const row = c.env.DB.query(
    "INSERT OR IGNORE INTO domains (hostname, root_redirect, not_found_url, created_at) VALUES (?, ?, ?, ?) RETURNING *",
  ).get(host, root, nf, Date.now());
  if (!row) throw new HttpError(409, `${host} is already added`);
  return c.json({ ...row, links: 0, connected: token ? true : null }, 201);
});

domains.patch("/:id", async (c) => {
  const body = await jsonBody(c);
  const row = domainById(c.env, idParam(c.req.param("id")));
  const root = "root_redirect" in body ? optionalUrl(body.root_redirect, "Root redirect") : row.root_redirect;
  const nf = "not_found_url" in body ? optionalUrl(body.not_found_url, "Not-found URL") : row.not_found_url;
  return c.json(c.env.DB.query("UPDATE domains SET root_redirect = ?, not_found_url = ? WHERE id = ? RETURNING *").get(root, nf, row.id));
});

domains.post("/:id/connect", async (c) => {
  const row = domainById(c.env, idParam(c.req.param("id")));
  const token = tokenFor(c.env);
  if (!token) throw new HttpError(400, "Set CF_TARGET and connect Cloudflare in Settings first");
  await attachDomain(c.env, token, row.hostname);
  return c.json({ ok: true });
});

domains.delete("/:id", async (c) => {
  const row = domainById(c.env, idParam(c.req.param("id")));
  if (c.env.DB.query("SELECT 1 FROM links WHERE domain = ?").get(row.hostname)) {
    throw new HttpError(409, `${row.hostname} still has links. Move or delete them first.`);
  }
  const token = tokenFor(c.env);
  if (token && row.hostname !== new URL(c.req.url).hostname && row.hostname !== new URL(c.env.PUBLIC_URL || c.req.url).hostname) {
    await detachDomain(c.env, token, row.hostname);
  }
  const result = c.env.DB.query("DELETE FROM domains WHERE id = ? AND NOT EXISTS (SELECT 1 FROM links WHERE domain = ?)").run(row.id, row.hostname);
  if (!result.changes) throw new HttpError(409, "Domain changed during removal");
  return c.json({ ok: true });
});

export default domains;
