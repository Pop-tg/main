import { afterEach, beforeEach, expect, test } from "bun:test";
import app from "../src/server/app";
import { openDatabase, prune } from "../src/server/db/schema";
import { Context } from "hono";
import type { AppEnv, Env } from "../src/server/types";
import { createSession } from "../src/server/lib/auth";
import { configureOidc } from "../src/server/lib/oidc";

let env: Env;
let cookie: string;
const password = "a test passphrase";
const identity = {
  PUBLIC_URL: "https://pop.test",
  OIDC_ISSUER: "https://identity.test",
  OIDC_CLIENT_ID: "pop",
  OIDC_CLIENT_SECRET: "test-client-secret",
  OIDC_ALLOWED_SUBJECTS: "admin",
};
const url = "https://target.example/launch";
const browser = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile Safari/604.1";
function request(path: string, init?: RequestInit, host = "pop.test") {
  return app.request(`https://${host}${path}`, init, env);
}
function api(path: string, body?: unknown, method = body ? "POST" : "GET", token?: string) {
  return request(`/_/api${path}`, {
    method, headers: token ? { authorization: `Bearer ${token}` } : { cookie, "x-pop": "1" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

beforeEach(() => {
  const oidc = configureOidc(identity)!;
  env = { DB: openDatabase(":memory:"), OIDC: oidc, clientIP: crypto.randomUUID() };
  const context = new Context<AppEnv>(new Request(oidc.callback), { env });
  createSession(context, oidc);
  cookie = context.res.headers.get("set-cookie")!.split(";")[0];
});
afterEach(() => env.DB.close());

test("admin host, write protection, token scope and revocation", async () => {
  env.ADMIN_HOST = "pop.test";
  expect((await request("/_/api/auth/status", {}, "go.test")).status).toBe(404);
  expect((await request("/_/api/links")).status).toBe(401);
  expect((await request("/_/api/links", { method: "POST", headers: { cookie } })).status).toBe(403);
  const { token, id } = await (await api("/tokens", { name: "script" })).json();
  expect((await api("/settings", { track_clicks: false }, "PATCH", token)).status).toBe(403);
  const created = await (await api("/links", { url }, "POST", token)).json();
  expect(created.short_url).toMatch(/^https:\/\/pop\.test\/[a-z2-9]{6}$/);
  expect((await api(`/tokens/${id}`, undefined, "DELETE")).status).toBe(200);
  expect((await api("/links", undefined, "GET", token)).status).toBe(401);
});

test("an environment-managed Cloudflare token stays private and protects the saved fallback", async () => {
  env.DB.query("INSERT INTO settings (key, value) VALUES ('cf_api_token', ?)").run("saved-token");
  env.CF_API_TOKEN = "environment-token";
  env.CF_TARGET = "origin.pop.test";
  const settings = await (await api("/settings")).json();
  expect(settings).toMatchObject({ cloudflare: "secret", cf_target: "origin.pop.test" });
  expect(JSON.stringify(settings)).not.toContain("environment-token");
  expect(JSON.stringify(settings)).not.toContain("saved-token");
  expect((await api("/settings", { cf_api_token: "" }, "PATCH")).status).toBe(409);

  env.CF_API_TOKEN = "  ";
  expect(await (await api("/settings")).json()).toMatchObject({ cloudflare: "settings" });
  expect((await api("/settings", { cf_api_token: "" }, "PATCH")).status).toBe(200);
  expect(await (await api("/settings")).json()).toMatchObject({ cloudflare: null });
});

test("domain overrides, global fallback, link updates and deletion", async () => {
  const domain = "go.example.com";
  const root = "https://target.example/home";
  const missing = "https://target.example/missing";
  const added = await api("/domains", { hostname: domain, root_redirect: root });
  expect(added.status).toBe(201);
  const { id } = await added.json();
  await api(`/domains/${id}`, { not_found_url: missing }, "PATCH");
  const onDomain = (path: string) => request(path, { headers: { "user-agent": browser } }, domain);
  expect((await onDomain("/")).headers.get("location")).toBe(root);
  expect((await onDomain("/missing")).headers.get("location")).toBe(missing);
  await api("/links", { slug: "hello", url });
  const link = await (await api("/links", { slug: "hello", url: root, domain, redirect_type: 301 })).json();
  expect((await onDomain("/HeLLo")).status).toBe(301);
  expect((await onDomain("/hello")).headers.get("location")).toBe(root);
  expect((await request("/hello")).headers.get("location")).toBe(url);
  expect((await api(`/domains/${id}`, undefined, "DELETE")).status).toBe(409);
  await api(`/links/${link.id}`, { disabled: true }, "PATCH");
  expect((await onDomain("/hello")).headers.get("location")).toBe(url);
  await api(`/links/${link.id}`, { slug: "new", disabled: false }, "PATCH");
  expect((await onDomain("/new")).headers.get("location")).toBe(root);
  await api(`/links/${link.id}`, undefined, "DELETE");
  expect((await onDomain("/new")).headers.get("location")).toBe(missing);
  expect((await api(`/domains/${id}`, undefined, "DELETE")).status).toBe(200);
});

test("preview bots, HEAD and targeting do not corrupt human analytics or limits", async () => {
  env.COUNTRY_HEADER = "x-country";
  const link = await (await api("/links", {
    url, slug: "campaign", og_title: "A & B", max_clicks: 1, expired_url: url,
    rules: [{ type: "country", value: "de,at", url: "https://de.example/?utm_source=fixed" }],
  })).json();
  const preview = await request("/campaign", { headers: { "user-agent": "Slackbot" } });
  expect(await preview.text()).toContain('property="og:title" content="A &#38; B"');
  const headers = { "user-agent": browser, "x-country": "de", referer: "https://www.news.test/foo" };
  expect((await request("/campaign", { method: "HEAD", headers })).status).toBe(302);
  const redirect = await request("/campaign?utm_source=other&x=1&x=2", { headers });
  expect(redirect.headers.get("location")).toBe("https://de.example/?utm_source=fixed&x=1&x=2");
  expect((await request("/campaign", { headers })).headers.get("location")).toBe(url);
  for (const path of ["/stats", `/links/${link.id}/stats`]) {
    const stats = await (await api(`${path}?days=1&tz=-180`)).json();
    expect(stats).toMatchObject({
      total: 1, bots: 1, referrers: [{ key: "news.test", clicks: 1 }],
      countries: [{ key: "DE", clicks: 1 }], browsers: [{ key: "Safari", clicks: 1 }],
      devices: [{ key: "mobile", clicks: 1 }], os: [{ key: "iOS", clicks: 1 }]
    });
    expect(stats.timeseries[0].clicks).toBe(1);
  }
  env.DB.run("UPDATE clicks SET ts = 0");
  prune(env.DB, 1);
  expect(await (await api("/stats")).json()).toMatchObject({ total: 0, bots: 0, total_clicks: 1 });
});

test("simultaneous password submissions respect the last click even with analytics off", async () => {
  await api("/settings", { track_clicks: false }, "PATCH");
  const created = await api("/links", { url, slug: "secret", password, max_clicks: 1 });
  expect(await created.json()).not.toHaveProperty("password_hash");
  expect(await (await request("/secret")).text()).toContain("Password required");
  const unlock = (value: string) => request("/secret", {
    method: "POST", headers: { "user-agent": browser }, body: new URLSearchParams({ password: value }),
  });
  expect((await unlock("no")).status).toBe(401);
  const results = await Promise.all([unlock(password), unlock(password)]);
  expect(results.map((r) => r.status).sort()).toEqual([303, 410]);
  expect(await (await api("/stats")).json()).toMatchObject({ total: 0, bots: 0 });
});

test("bulk import preserves successes, handles duplicates, expiry, search and export", async () => {
  const result = await api("/links/bulk", {
    links: [
      { url, slug: "post_1", title: "one, two", tags: ["A_B"], expires_at: 0 },
      { url, slug: "POST_1" }, { url: "file:///x" }, { url, slug: "post21", tags: ["axb"] },
    ]
  });
  expect(await result.json()).toMatchObject({ created: 2 });
  expect((await request("/post_1")).status).toBe(410);
  for (const filter of ["q=post_", "tag=a_b", "status=expired"]) {
    const list = await (await api(`/links?${filter}`)).json();
    expect(list.total).toBe(1);
    expect(list.links[0].slug).toBe("post_1");
  }
  expect(await (await api("/links/export")).text()).toContain('"one, two",a_b');
  expect((await api("/links/bulk", { links: Array(101).fill({ url }) })).status).toBe(400);
});

test("only allowlisted subjects or verified email addresses can administer links", () => {
  const oidc = configureOidc({ ...identity, OIDC_ALLOWED_EMAILS: "a@pop.test, B@pop.test" })!;
  expect(oidc.allows({ sub: "admin" })).toBe(true);
  expect(oidc.allows({ sub: "ADMIN" })).toBe(false);
  expect(oidc.allows({ sub: "other", email: "a@pop.test" })).toBe(false);
  expect(oidc.allows({ sub: "other", email: "a@pop.test", email_verified: "true" })).toBe(false);
  expect(oidc.allows({ sub: "other", email: "b@pop.test", email_verified: true })).toBe(true);
  expect(oidc.allows({ sub: "other", email: "ab@pop.test", email_verified: true })).toBe(false);
  expect(() => configureOidc({ ...identity, OIDC_ISSUER: "http://identity.test" })).toThrow("HTTPS");
});

test("missing configuration disables sign-in without enabling local setup", async () => {
  env.OIDC = configureOidc({ ...identity, OIDC_ALLOWED_SUBJECTS: "" });
  expect(await (await api("/auth/status")).json()).toEqual({ authed: false, login_url: null });
  expect((await api("/auth/login")).status).toBe(503);
  for (const path of ["setup", "login", "forgot", "reset"]) {
    expect((await api(`/auth/${path}`, { email: "admin@pop.test", password })).status).toBe(404);
  }
  expect((await api("/links")).status).toBe(401);
});

test("a callback without the initiating browser cannot establish a session", async () => {
  const result = await request("/_/api/auth/callback?code=unused&state=unexpected");
  expect(result.headers.get("location")).toBe("/_/?error=expired");
  expect(result.headers.has("set-cookie")).toBe(false);
});

test("logout and OIDC policy changes invalidate dashboard sessions", async () => {
  expect((await api("/links")).status).toBe(200);
  env.OIDC = configureOidc({ ...identity, OIDC_ALLOWED_SUBJECTS: "different" });
  expect((await api("/links")).status).toBe(401);
  env.OIDC = configureOidc(identity);
  expect((await api("/auth/logout", {})).status).toBe(200);
  expect((await api("/links")).status).toBe(401);
});
