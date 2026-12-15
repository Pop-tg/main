import { HttpError, type Env } from "../types";
import { getSetting, setSettings } from "./settings";
import { normalizeHost } from "./validate";

interface CloudflareResponse<T> {
  success: boolean;
  errors?: { code: number; message: string }[];
  result: T;
  result_info?: { total_pages: number };
}

interface Zone { id: string; name: string }
interface DnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  proxied: boolean;
  comment?: string | null;
}

async function cf<T>(token: string, path: string, init?: RequestInit): Promise<CloudflareResponse<T>> {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(10000),
  }).catch((err: unknown) => {
    if (err instanceof Error && err.name === "TimeoutError") throw new HttpError(504, "Cloudflare DNS request timed out.");
    if (err instanceof TypeError) throw new HttpError(502, "Could not reach the Cloudflare API.");
    throw err;
  });
  const data = (await res.json().catch(() => null)) as CloudflareResponse<T> | null;
  if (!res.ok || !data?.success) {
    const err = data?.errors?.[0];
    if (res.status === 401 || res.status === 403 || [6003, 6111, 9106, 9109, 10000, 10001].includes(err?.code ?? 0)) {
      throw new HttpError(400, "Check the Cloudflare API token and grant Zone: Read and DNS: Edit for this zone.");
    }
    throw new HttpError(400, err?.message ? `Cloudflare: ${err.message}` : `Cloudflare API error (${res.status})`);
  }
  return data;
}

async function* list<T>(token: string, path: string) {
  for (let page = 1; ; page++) {
    const data = await cf<T[]>(token, `${path}&per_page=50&page=${page}`);
    yield* data.result;
    if (page >= (data.result_info?.total_pages ?? 1)) return;
  }
}

export function cfToken(env: Env): string | undefined {
  return env.CF_API_TOKEN?.trim() || getSetting(env, "cf_api_token") || undefined;
}

const activeZones = "/zones?status=active";

export async function verifyToken(token: string): Promise<void> {
  const { result } = await cf<Zone[]>(token, `${activeZones}&per_page=5`);
  if (!result.length) throw new HttpError(400, "This token needs access to an active Cloudflare zone.");
}

// One zone lookup per request, even when checking many hosts. Prefer a delegated
// subzone over its parent, and match only at DNS label boundaries.
async function zones(token: string): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for await (const zone of list<Zone>(token, activeZones)) ids.set(zone.name, zone.id);
  return ids;
}

function zoneFor(ids: Map<string, string>, hostname: string): string | undefined {
  let name = hostname;
  while (name.includes(".")) {
    const id = ids.get(name);
    if (id) return id;
    name = name.slice(name.indexOf(".") + 1);
  }
}

function canonical(name: string): string {
  return name.toLowerCase().replace(/\.$/, "");
}

function origin(env: Env): string {
  const target = canonical(env.CF_TARGET?.trim() ?? "");
  if (!target || /[:/]/.test(target)) throw new HttpError(400, "Set CF_TARGET to the origin hostname, like origin.example.com.");
  return normalizeHost(target);
}

function pointsTo(record: DnsRecord, target: string): boolean {
  return record.type === "CNAME" && record.proxied && canonical(record.content) === target;
}

// A matching target alone is not proof of ownership. Keep the installation ID
// in SQLite so rotating the API token doesn't orphan records.
function ownerComment(id: string): string {
  return `Managed by pop.tg: ${id}`;
}

export async function attachDomain(env: Env, token: string, hostname: string): Promise<void> {
  const target = origin(env);
  if (hostname === target) throw new HttpError(400, "Choose a hostname different from CF_TARGET. A CNAME cannot point to itself.");
  const zone = zoneFor(await zones(token), hostname);
  if (!zone) throw new HttpError(400, `No active Cloudflare zone for ${hostname}. Check the token's zone access.`);
  const path = `/zones/${zone}/dns_records`;
  for await (const record of list<DnsRecord>(token, `${path}?name=${encodeURIComponent(hostname)}`)) {
    if (canonical(record.name) !== hostname) continue;
    if (pointsTo(record, target)) return;
    if (["A", "AAAA", "CNAME", "NS"].includes(record.type)) {
      throw new HttpError(409, `${hostname} already has a DNS record (${record.type}). Review it in Cloudflare or choose another hostname.`);
    }
  }
  let owner = getSetting(env, "cf_dns_owner");
  if (!owner) {
    owner = crypto.randomUUID();
    setSettings(env, { cf_dns_owner: owner });
  }
  // Create only. If a conflicting record appeared since the lookup Cloudflare
  // will reject the request instead of replacing it.
  await cf(token, path, {
    method: "POST",
    body: JSON.stringify({ type: "CNAME", name: hostname, content: target, proxied: true, ttl: 1, comment: ownerComment(owner) }),
  });
}

export async function detachDomain(env: Env, token: string, hostname: string): Promise<void> {
  const owner = getSetting(env, "cf_dns_owner");
  if (!owner) return;
  const target = origin(env);
  const zone = zoneFor(await zones(token), hostname);
  if (!zone) return;
  const path = `/zones/${zone}/dns_records`;
  for await (const record of list<DnsRecord>(token, `${path}?type=CNAME&name=${encodeURIComponent(hostname)}`)) {
    if (canonical(record.name) === hostname && record.comment === ownerComment(owner) && pointsTo(record, target)) {
      await cf(token, `${path}/${record.id}`, { method: "DELETE" });
      return;
    }
  }
}

export async function attachedHostnames(env: Env, token: string, hosts: string[]): Promise<Set<string>> {
  const connected = new Set<string>();
  if (!hosts.length) return connected;
  const target = origin(env);
  const ids = await zones(token);
  const byZone = new Map<string, Set<string>>();
  for (const host of hosts) {
    const zone = zoneFor(ids, host);
    if (!zone) continue;
    if (!byZone.has(zone)) byZone.set(zone, new Set());
    byZone.get(zone)!.add(host);
  }
  for (const [zone, names] of byZone) {
    const path = `/zones/${zone}/dns_records?type=CNAME&proxied=true&content=${encodeURIComponent(target)}`;
    for await (const record of list<DnsRecord>(token, path)) {
      const hostname = canonical(record.name);
      if (names.has(hostname) && pointsTo(record, target)) connected.add(hostname);
    }
  }
  return connected;
}
