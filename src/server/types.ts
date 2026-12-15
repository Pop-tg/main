import type { Database } from "bun:sqlite";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { LinkItem } from "../shared/api";
import type { Oidc } from "./lib/oidc";

export interface Env {
  DB: Database;
  PUBLIC_URL?: string;
  OIDC?: Oidc;
  ADMIN_HOST?: string;
  CLICK_RETENTION_DAYS?: string;
  CF_API_TOKEN?: string;
  CF_TARGET?: string;
  COUNTRY_HEADER?: string;
  CLIENT_IP_HEADER?: string;
  clientIP?: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: { auth: "session" | "token" };
};

export interface LinkRow extends Omit<LinkItem, "short_url" | "has_password" | "disabled" | "tags" | "rules"> {
  password_hash: string | null;
  disabled: number;
  tags: string;
  rules: string | null;
}

export class HttpError extends Error {
  constructor(public status: ContentfulStatusCode, message: string) {
    super(message);
  }
}
