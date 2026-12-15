import type { LinkItem } from "../../shared/api";
import { HttpError, type Env, type LinkRow } from "../types";
import { hashPassword, randomSlug } from "./crypto";
import {
  assertSlug,
  assertUrl,
  normalizeHost,
  normalizeRules,
  normalizeTags,
  optionalInt,
  optionalText,
  optionalTimestamp,
  optionalUrl,
  packTags,
  unpackTags,
} from "./validate";

type Fields = Partial<Omit<LinkRow, "id" | "clicks" | "created_at" | "updated_at">>;

/** Turn an API body into DB columns. On create every field is set; on update only keys present. */
async function buildFields(body: unknown, partial: boolean): Promise<Fields> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Expected a JSON object");
  const data = body as Record<string, unknown>;
  const has = (k: string) => !partial || k in body;
  const f: Fields = {};

  if (has("url")) f.url = assertUrl(data.url);
  const slug = String(data.slug ?? "").trim();
  if (slug) f.slug = assertSlug(slug);
  if (has("domain")) f.domain = !data.domain || data.domain === "*" ? "*" : normalizeHost(data.domain);
  if (has("title")) f.title = optionalText(data.title, 200);
  if ("redirect_type" in data) f.redirect_type = Number(data.redirect_type) === 301 ? 301 : 302;
  if (has("expires_at")) f.expires_at = optionalTimestamp(data.expires_at, "Expiry date");
  if (has("expired_url")) f.expired_url = optionalUrl(data.expired_url, "Expired URL");
  if (has("max_clicks")) f.max_clicks = optionalInt(data.max_clicks, "Click limit", 1);
  if ("disabled" in data) f.disabled = data.disabled ? 1 : 0;
  if (has("tags")) f.tags = packTags(normalizeTags(data.tags));
  if (has("og_title")) f.og_title = optionalText(data.og_title, 200);
  if (has("og_description")) f.og_description = optionalText(data.og_description, 500);
  if (has("og_image")) f.og_image = optionalUrl(data.og_image, "Preview image");
  if (has("rules")) {
    const rules = normalizeRules(data.rules);
    f.rules = rules.length ? JSON.stringify(rules) : null;
  }
  if ("password" in data) {
    const password = String(data.password ?? "");
    if (password.length > 256) throw new HttpError(400, "Password is too long");
    f.password_hash = password ? await hashPassword(password) : null;
  }
  return f;
}

function requireDomain(env: Env, domain?: string) {
  if (domain && domain !== "*" && !env.DB.query("SELECT 1 FROM domains WHERE hostname = ?").get(domain)) {
    throw new HttpError(400, `Add ${domain} under Domains first`);
  }
}

export function linkToApi(row: LinkRow, origin: string): LinkItem {
  const { password_hash, ...link } = row;
  const base = row.domain === "*" ? origin : `https://${row.domain}`;
  return {
    ...link,
    short_url: `${base}/${row.slug}`,
    has_password: Boolean(password_hash),
    disabled: Boolean(row.disabled),
    tags: unpackTags(row.tags),
    rules: row.rules ? JSON.parse(row.rules) : [],
  };
}

function isUniqueError(e: unknown): boolean {
  return /UNIQUE constraint failed/i.test(String((e as Error)?.message ?? e));
}

export function getLink(env: Env, id: number): LinkRow {
  const row = env.DB.query<LinkRow, [number]>("SELECT * FROM links WHERE id = ?").get(id);
  if (!row) throw new HttpError(404, "Link not found");
  return row;
}

export async function createLink(env: Env, body: unknown, defaultRedirect: number): Promise<LinkRow> {
  const f = await buildFields(body, false);
  requireDomain(env, f.domain);
  f.redirect_type ??= defaultRedirect === 301 ? 301 : 302;
  f.disabled ??= 0;
  const now = Date.now();
  const custom = Boolean(f.slug);

  for (let attempt = 0; attempt < 6; attempt++) {
    const slug = custom ? f.slug! : randomSlug(attempt < 3 ? 6 : 8);
    const cols = { ...f, slug, created_at: now, updated_at: now };
    const keys = Object.keys(cols);
    try {
      return env.DB.query<LinkRow, (string | number | null)[]>(
        `INSERT INTO links (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")}) RETURNING *`,
      ).get(...Object.values(cols))!;
    } catch (e) {
      if (!isUniqueError(e)) throw e;
      if (custom) throw new HttpError(409, `The slug "${slug}" is already taken`);
    }
  }
  throw new HttpError(500, "Couldn't generate a unique slug, try again");
}

export async function updateLink(env: Env, id: number, body: unknown): Promise<LinkRow> {
  const f = await buildFields(body, true);
  requireDomain(env, f.domain);
  const keys = Object.keys(f);
  if (!keys.length) return getLink(env, id);
  try {
    const row = env.DB.query<LinkRow, (string | number | null)[]>(
      `UPDATE links SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ? RETURNING *`,
    ).get(...Object.values(f), Date.now(), id);
    if (!row) throw new HttpError(404, "Link not found");
    return row;
  } catch (e) {
    if (isUniqueError(e)) throw new HttpError(409, "The slug is already taken on that domain");
    throw e;
  }
}
