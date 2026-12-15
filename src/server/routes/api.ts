import { Hono, type Context } from "hono";
import { HttpError, type AppEnv, type LinkRow } from "../types";
import { requireAuth } from "../lib/auth";
import { createLink, getLink, linkToApi, updateLink } from "../lib/links";
import { getStats } from "../lib/stats";
import { BULK_LIMIT } from "../../shared/api";
import { toCsv } from "../../shared/csv";
import { getSetting } from "../lib/settings";
import { idParam, jsonBody } from "../lib/input";
import domains from "./domains";
import settings from "./settings";

const api = new Hono<AppEnv>();
api.use("*", requireAuth);
api.route("/domains", domains);
api.route("/", settings);

const origin = (c: Context<AppEnv>) => new URL(c.env.PUBLIC_URL || c.req.url).origin;
const defaultRedirect = (c: Context<AppEnv>) => getSetting(c.env, "default_redirect_type") === "301" ? 301 : 302;

api.get("/links", (c) => {
  const q = c.req.query();
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (q.q) {
    where.push(`(slug LIKE ? ESCAPE '!' OR url LIKE ? ESCAPE '!' OR title LIKE ? ESCAPE '!')`);
    const pattern = `%${q.q.replace(/[!%_]/g, "!$&")}%`;
    args.push(pattern, pattern, pattern);
  }
  if (q.tag) {
    where.push("instr(tags, ?) > 0");
    args.push(`,${q.tag.toLowerCase()},`);
  }
  if (q.domain) {
    where.push("domain = ?");
    args.push(q.domain);
  }
  if (q.status === "active") {
    where.push("disabled = 0 AND (expires_at IS NULL OR expires_at > ?) AND (max_clicks IS NULL OR clicks < max_clicks)");
    args.push(Date.now());
  } else if (q.status === "disabled") where.push("disabled = 1");
  else if (q.status === "expired") {
    where.push("(expires_at <= ? OR clicks >= max_clicks)");
    args.push(Date.now());
  }
  const order = q.sort === "clicks" ? "clicks DESC, id DESC" : q.sort === "oldest" ? "id ASC" : "id DESC";
  const limit = Math.min(Math.max(Math.trunc(Number(q.limit)) || 50, 1), 200);
  const page = Math.min(Math.max(Math.trunc(Number(q.page)) || 1, 1), 1_000_000_000);
  const filter = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const rows = c.env.DB.query<LinkRow, typeof args>(`SELECT * FROM links ${filter} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...args, limit, (page - 1) * limit);
  const count = c.env.DB.query<{ n: number }, typeof args>(`SELECT COUNT(*) AS n FROM links ${filter}`).get(...args)!;
  const base = origin(c);
  return c.json({ links: rows.map((row) => linkToApi(row, base)), total: count.n, page, limit });
});

api.post("/links", async (c) => {
  const row = await createLink(c.env, await jsonBody(c), defaultRedirect(c));
  return c.json(linkToApi(row, origin(c)), 201);
});

api.post("/links/bulk", async (c) => {
  const { links } = await jsonBody(c);
  if (!Array.isArray(links) || !links.length) throw new HttpError(400, "Send { links: [...] }");
  if (links.length > BULK_LIMIT) throw new HttpError(400, `Up to ${BULK_LIMIT} links per request`);
  const def = defaultRedirect(c);
  const base = origin(c);
  const results = [];
  for (const item of links) {
    try {
      const row = await createLink(c.env, item, def);
      results.push({ ok: true, link: linkToApi(row, base) });
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      results.push({ ok: false, error: e.message });
    }
  }
  return c.json({ results, created: results.filter((r) => r.ok).length });
});

api.get("/links/export", (c) => {
  const rows = c.env.DB.query<LinkRow, []>("SELECT * FROM links ORDER BY id").all();
  const base = origin(c);
  const csv = toCsv(
    ["url", "slug", "domain", "short_url", "title", "tags", "redirect_type", "expires_at", "clicks", "disabled", "created_at"],
    rows.map((row) => {
      const l = linkToApi(row, base);
      return [l.url, l.slug, l.domain, l.short_url, l.title, l.tags.join(","), l.redirect_type,
        l.expires_at !== null ? new Date(l.expires_at).toISOString() : "", l.clicks, row.disabled, new Date(l.created_at).toISOString()];
    }),
  );
  return new Response(csv, { headers: {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="pop-links-${new Date().toISOString().slice(0, 10)}.csv"`,
  } });
});

api.get("/links/:id", (c) => c.json(linkToApi(getLink(c.env, idParam(c.req.param("id"))), origin(c))));
api.patch("/links/:id", async (c) => {
  const row = await updateLink(c.env, idParam(c.req.param("id")), await jsonBody(c));
  return c.json(linkToApi(row, origin(c)));
});
api.delete("/links/:id", (c) => {
  const { changes } = c.env.DB.query("DELETE FROM links WHERE id = ?").run(idParam(c.req.param("id")));
  if (!changes) throw new HttpError(404, "Link not found");
  return c.json({ ok: true });
});
api.get("/links/:id/stats", (c) => {
  const link = getLink(c.env, idParam(c.req.param("id")));
  return c.json(getStats(c.env, c.req.query(), link.id));
});

api.get("/tags", (c) => {
  const counts = new Map<string, number>();
  for (const { tags } of c.env.DB.query<{ tags: string }, []>("SELECT tags FROM links WHERE tags != ''").iterate()) {
    for (const tag of tags.split(",")) if (tag) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return c.json([...counts].sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count })));
});

api.get("/stats", (c) => {
  const stats = getStats(c.env, c.req.query());
  const totals = c.env.DB.query<{ total_links: number; total_clicks: number }, []>(
    "SELECT COUNT(*) AS total_links, COALESCE(SUM(clicks), 0) AS total_clicks FROM links",
  ).get()!;
  const top = c.env.DB.query<LinkRow & { period_clicks: number }, [number]>(
    `SELECT l.*, COUNT(k.id) AS period_clicks FROM clicks k JOIN links l ON l.id = k.link_id
     WHERE k.ts >= ? AND k.is_bot = 0 GROUP BY l.id ORDER BY period_clicks DESC LIMIT 8`,
  ).all(stats.since);
  const base = origin(c);
  return c.json({ ...stats, ...totals, top_links: top.map((row) => linkToApi(row, base)) });
});

export default api;
