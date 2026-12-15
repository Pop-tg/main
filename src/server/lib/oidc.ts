import * as client from "openid-client";
import { sha256 } from "./crypto";

function secureUrl(value: string, name: string) {
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new Error(`${name} requires HTTPS outside loopback`);
  }
  if (url.username || url.password || url.search || url.hash) throw new Error(`Invalid ${name}`);
  return url;
}

function allowlist(value = "") {
  return new Set(value.split(",").map((item) => item.trim()).filter(Boolean));
}

export interface Oidc {
  login: URL;
  callback: URL;
  scope: "openid" | "openid email";
  namespace: string;
  allows(claims: { sub: string; email?: unknown; email_verified?: unknown }): boolean;
  discover(): Promise<client.Configuration>;
}

export function configureOidc(env: Record<string, string | undefined>): Oidc | undefined {
  const { PUBLIC_URL, OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET } = env;
  const subjects = allowlist(env.OIDC_ALLOWED_SUBJECTS);
  const emails = allowlist(env.OIDC_ALLOWED_EMAILS?.toLowerCase());
  if (!PUBLIC_URL || !OIDC_ISSUER || !OIDC_CLIENT_ID || !OIDC_CLIENT_SECRET || (!subjects.size && !emails.size)) {
    return undefined;
  }
  const origin = secureUrl(PUBLIC_URL, "PUBLIC_URL");
  const issuer = secureUrl(OIDC_ISSUER, "OIDC_ISSUER");
  if (origin.pathname !== "/" || (env.ADMIN_HOST && origin.hostname !== env.ADMIN_HOST.trim().toLowerCase())) {
    throw new Error("PUBLIC_URL must be the dashboard origin and match ADMIN_HOST when set");
  }

  let discovery: Promise<client.Configuration> | undefined;
  return {
    login: new URL("/_/api/auth/login", origin),
    callback: new URL("/_/api/auth/callback", origin),
    scope: emails.size ? "openid email" : "openid",
    // Changing the issuer, client or admin policy invalidates existing sessions.
    namespace: sha256(JSON.stringify([origin.origin, OIDC_ISSUER, OIDC_CLIENT_ID, [...subjects], [...emails]])),
    allows(claims) {
      return subjects.has(claims.sub) || (claims.email_verified === true && typeof claims.email === "string" &&
        emails.has(claims.email.toLowerCase()));
    },
    discover() {
      discovery ??= client.discovery(issuer, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, client.ClientSecretBasic(), {
        timeout: 10,
        execute: issuer.protocol === "http:"
          ? [client.allowInsecureRequests, client.enableNonRepudiationChecks]
          : [client.enableNonRepudiationChecks],
      }).catch((error) => {
        discovery = undefined;
        throw error;
      });
      return discovery;
    },
  };
}
