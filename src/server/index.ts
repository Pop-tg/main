import app from "./app";
import { openDatabase, prune } from "./db/schema";
import { configureOidc } from "./lib/oidc";
import type { Env } from "./types";

const env: Env = {
  DB: openDatabase(process.env.DATABASE_PATH || "data/pop.sqlite"),
  OIDC: configureOidc(process.env),
  ADMIN_HOST: process.env.ADMIN_HOST?.trim().toLowerCase(),
  PUBLIC_URL: process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).origin : undefined,
  CF_API_TOKEN: process.env.CF_API_TOKEN,
  CF_TARGET: process.env.CF_TARGET,
  COUNTRY_HEADER: process.env.COUNTRY_HEADER,
  CLIENT_IP_HEADER: process.env.CLIENT_IP_HEADER,
  CLICK_RETENTION_DAYS: process.env.CLICK_RETENTION_DAYS,
};
if (!env.OIDC) console.warn("Dashboard sign-in disabled: configure PUBLIC_URL, OIDC credentials and an allowlist.");
const retention = Number(env.CLICK_RETENTION_DAYS ?? 365);
if (!Number.isSafeInteger(retention) || retention < 0) throw new Error("Invalid CLICK_RETENTION_DAYS");
prune(env.DB, retention);
setInterval(() => prune(env.DB, retention), 86_400_000).unref();

const server = Bun.serve({
  hostname: process.env.BIND_ADDRESS || "127.0.0.1",
  port: Number(process.env.PORT || 3000),
  maxRequestBodySize: 2 * 1024 * 1024,
  fetch(request, server) {
    return app.fetch(request, { ...env, clientIP: server.requestIP(request)?.address });
  },
});
console.log(`pop.tg listening on ${server.url}_/`);

process.once("SIGTERM", async () => {
  await server.stop();
  env.DB.close();
});
