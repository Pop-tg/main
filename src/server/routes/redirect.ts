import type { Context } from "hono";
import type { Rule } from "../../shared/api";
import type { AppEnv, LinkRow } from "../types";
import { verifyPassword } from "../lib/crypto";
import { parseUA, type UAInfo } from "../lib/ua";
import { getSetting } from "../lib/settings";
import { rateLimit } from "../lib/auth";
import { expiredPage, notFoundPage, ogPage, passwordPage } from "../lib/pages";

function redirect(url: string, status: 301 | 302): Response {
  return new Response(null, {
    status,
    headers: {
      location: url,
      // Keep browsers from caching forever so clicks keep being counted.
      "cache-control": "private, no-store",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
  });
}

/** Pick a destination based on device / OS / country targeting rules. */
export function pickTarget(rules: Rule[] | undefined, ua: UAInfo, country: string | undefined): string | null {
  if (!rules) return null;
  const os = ua.os.toLowerCase();
  const c = (country ?? "").toLowerCase();
  for (const r of rules) {
    const values = r.value.split(",").map((v) => v.trim());
    if (r.type === "device" && values.includes(ua.device)) return r.url;
    if (r.type === "os" && values.includes(os)) return r.url;
    if (r.type === "country" && c && values.includes(c)) return r.url;
  }
  return null;
}

/** Forward query params from the short URL (e.g. ?utm_source=x) to the destination. */
export function mergeQuery(target: string, incoming: URLSearchParams): string {
  if (!incoming.size) return target;
  const u = new URL(target);
  const existing = new Set(u.searchParams.keys());
  for (const [k, v] of incoming) if (!existing.has(k)) u.searchParams.append(k, v);
  return u.toString();
}

function referrerHost(req: Request, host: string): string | null {
  const ref = req.headers.get("referer");
  if (!ref) return null;
  try {
    const h = new URL(ref).hostname.replace(/^www\./, "");
    return h === host ? null : h;
  } catch {
    return null;
  }
}

export async function handleRedirect(c: Context<AppEnv>): Promise<Response> {
  const { DB, ADMIN_HOST, COUNTRY_HEADER } = c.env;
  const req = c.req.raw;
  const url = new URL(req.url);
  const host = url.hostname.toLowerCase();
  let slug: string;
  try {
    slug = decodeURIComponent(url.pathname.slice(1)).replace(/\/+$/, "");
  } catch {
    return notFoundPage();
  }
  if (!slug) {
    const root = DB.query<{ root_redirect: string | null }, [string]>("SELECT root_redirect FROM domains WHERE hostname = ?")
      .get(host)?.root_redirect ?? getSetting(c.env, "root_redirect");
    if (root) return redirect(root, 302);
    return ADMIN_HOST && host !== ADMIN_HOST ? notFoundPage() : redirect("/_/", 302);
  }

  const lookup = DB.query<LinkRow, [string, string]>(
    "SELECT * FROM links WHERE domain = ? AND slug = ? AND disabled = 0",
  );
  const link = lookup.get(host, slug) ?? lookup.get("*", slug);
  if (!link) {
    const fallback = DB.query<{ not_found_url: string | null }, [string]>("SELECT not_found_url FROM domains WHERE hostname = ?")
      .get(host)?.not_found_url ?? getSetting(c.env, "not_found_url");
    return fallback ? redirect(fallback, 302) : notFoundPage();
  }

  const expired = () => link.expired_url ? redirect(link.expired_url, 302) : expiredPage();
  if ((link.expires_at !== null && link.expires_at <= Date.now()) ||
      (link.max_clicks !== null && link.clicks >= link.max_clicks)) return expired();

  if (link.password_hash) {
    if (req.method !== "POST") return passwordPage();
    rateLimit(c, "unlock");
    const form = await req.formData().catch(() => null);
    const pw = form?.get("password");
    if (typeof pw !== "string" || !(await verifyPassword(pw, link.password_hash))) return passwordPage(true);
    // Other requests can disable, replace or exhaust this link during password verification.
    const current = lookup.get(link.domain, slug);
    if (!current || current.id !== link.id || current.updated_at !== link.updated_at) return notFoundPage();
    if ((current.expires_at !== null && current.expires_at <= Date.now()) ||
        (current.max_clicks !== null && current.clicks >= current.max_clicks)) return expired();
  }

  const ua = parseUA(req.headers.get("user-agent"));
  const code = COUNTRY_HEADER && req.headers.get(COUNTRY_HEADER)?.toUpperCase();
  const country = code && /^[A-Z]{2}$/.test(code) ? code : undefined;
  const rules: Rule[] | undefined = link.rules ? JSON.parse(link.rules) : undefined;
  const target = mergeQuery(pickTarget(rules, ua, country) ?? link.url, url.searchParams);

  const track = getSetting(c.env, "track_clicks") !== "0";
  if (req.method !== "HEAD" && (track || link.max_clicks !== null)) {
    const allowed = DB.transaction(() => {
      // A limit still needs its counter when detailed analytics are off.
      if (!ua.isBot) {
        const result = DB.query(
          `UPDATE links SET clicks = clicks + 1 WHERE id = ? AND (max_clicks IS NULL OR clicks < max_clicks)`,
        ).run(link.id);
        if (!result.changes) return false;
      }
      if (track) {
        DB.query(`INSERT INTO clicks (link_id, ts, country, referrer, device, browser, os, is_bot)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(link.id, Date.now(), country ?? null, referrerHost(req, host), ua.device, ua.browser, ua.os, Number(ua.isBot));
      }
      return true;
    })();
    if (!allowed) return expired();
  }

  if (ua.isPreviewBot && (link.og_title || link.og_description || link.og_image)) {
    return ogPage(target, {
      title: link.og_title ?? undefined, description: link.og_description ?? undefined, image: link.og_image ?? undefined,
    });
  }
  if (req.method === "POST") return Response.redirect(target, 303);
  return redirect(target, link.redirect_type === 301 ? 301 : 302);
}
