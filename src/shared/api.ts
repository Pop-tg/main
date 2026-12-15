export const BULK_LIMIT = 100;

export interface Rule {
  type: "device" | "os" | "country";
  value: string;
  url: string;
}

export interface LinkItem {
  id: number;
  domain: string;
  slug: string;
  short_url: string;
  url: string;
  title: string | null;
  redirect_type: number;
  has_password: boolean;
  expires_at: number | null;
  expired_url: string | null;
  max_clicks: number | null;
  clicks: number;
  disabled: boolean;
  tags: string[];
  og_title: string | null;
  og_description: string | null;
  og_image: string | null;
  rules: Rule[];
  created_at: number;
  updated_at: number;
}

export interface Domain {
  id: number;
  hostname: string;
  root_redirect: string | null;
  not_found_url: string | null;
  created_at: number;
  links: number;
  /** Whether the proxied DNS record matches. Null if its status is unknown. */
  connected: boolean | null;
}

export interface TokenInfo {
  id: number;
  name: string;
  prefix: string;
  last_used_at: number | null;
  created_at: number;
}

export interface Settings {
  default_redirect_type: number;
  root_redirect: string;
  not_found_url: string;
  track_clicks: boolean;
  click_retention_days: number;
  cloudflare: "secret" | "settings" | null;
  cf_target: string | null;
}

export interface Stats {
  days: number;
  since: number;
  total: number;
  bots: number;
  timeseries: { day: string; clicks: number }[];
  referrers: BreakdownRow[];
  countries: BreakdownRow[];
  devices: BreakdownRow[];
  browsers: BreakdownRow[];
  os: BreakdownRow[];
}

export interface BreakdownRow {
  key: string;
  clicks: number;
}
