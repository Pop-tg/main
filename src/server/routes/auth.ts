import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import * as client from "openid-client";
import type { AppEnv } from "../types";
import { createSession, currentSession, destroySession, rateLimit } from "../lib/auth";
import { sha256 } from "../lib/crypto";

const auth = new Hono<AppEnv>();
const FLOW_COOKIE = "pop_oidc";
const FLOW_SECONDS = 600;

auth.get("/status", (c) => c.json({
  authed: Boolean(currentSession(c)),
  login_url: c.env.OIDC?.login.href ?? null,
}));

auth.get("/login", async (c) => {
  const oidc = c.env.OIDC;
  if (!oidc) return c.json({ error: "OIDC sign-in is not configured" }, 503);
  if (new URL(c.req.url).host !== oidc.login.host) return c.redirect(oidc.login.href);
  rateLimit(c, "oidc");
  const verifier = client.randomPKCECodeVerifier();
  const state = client.randomState();
  const nonce = client.randomNonce();
  let url: URL;
  try {
    url = client.buildAuthorizationUrl(await oidc.discover(), {
      redirect_uri: oidc.callback.href,
      response_type: "code",
      scope: oidc.scope,
      state, nonce,
      code_challenge_method: "S256",
      code_challenge: await client.calculatePKCECodeChallenge(verifier),
    });
  } catch (error) {
    console.error("OIDC discovery failed:", error instanceof Error ? error.message : "unknown provider error");
    return c.redirect("/_/?error=provider");
  }
  c.env.DB.query("INSERT INTO oidc_flows (id, state, nonce, expires_at) VALUES (?, ?, ?, ?)")
    .run(sha256(oidc.namespace + verifier), state, nonce, Date.now() + FLOW_SECONDS * 1000);
  setCookie(c, FLOW_COOKIE, verifier, {
    path: oidc.callback.pathname, httpOnly: true, sameSite: "Lax",
    secure: oidc.callback.protocol === "https:", maxAge: FLOW_SECONDS,
  });
  return c.redirect(url.href);
});

auth.get("/callback", async (c) => {
  const oidc = c.env.OIDC;
  const request = new URL(c.req.url);
  if (!oidc || request.host !== oidc.callback.host) return c.notFound();
  const verifier = getCookie(c, FLOW_COOKIE);
  if (!verifier) return c.redirect("/_/?error=expired");
  deleteCookie(c, FLOW_COOKIE, { path: oidc.callback.pathname });
  // Consume the browser-bound state once, before any network calls.
  const flow = c.env.DB.query<{ state: string; nonce: string }, [string, number]>(
    "DELETE FROM oidc_flows WHERE id = ? AND expires_at > ? RETURNING state, nonce",
  ).get(sha256(oidc.namespace + verifier), Date.now());
  if (!flow || request.searchParams.get("state") !== flow.state) return c.redirect("/_/?error=expired");

  const callback = new URL(oidc.callback);
  callback.search = request.search;
  try {
    const config = await oidc.discover();
    const tokens = await client.authorizationCodeGrant(config, callback, {
      expectedState: flow.state, expectedNonce: flow.nonce, pkceCodeVerifier: verifier,
    });
    const claims = tokens.claims()!;
    if (!oidc.allows(claims)) {
      // Some issuers return email claims only from UserInfo. Bind them to the signed subject.
      if (oidc.scope === "openid" || !config.serverMetadata().userinfo_endpoint ||
          !oidc.allows(await client.fetchUserInfo(config, tokens.access_token, claims.sub))) {
        return c.redirect("/_/?error=denied");
      }
    }
  } catch (error) {
    console.error("OIDC authorization failed:", error instanceof Error ? error.name : "unknown provider error");
    return c.redirect("/_/?error=signin");
  }
  createSession(c, oidc);
  return c.redirect("/_/");
});

auth.post("/logout", (c) => {
  destroySession(c);
  return c.json({ ok: true });
});

auth.all("*", (c) => c.json({ error: "Not found" }, 404));
export default auth;
