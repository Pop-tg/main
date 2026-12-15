import type { BreakdownRow, Stats } from "../../shared/api";
import type { Env } from "../types";

export function getStats({ DB }: Env, q: Record<string, string | undefined>, linkId?: number): Stats {
  const days = Math.min(Math.max(Math.trunc(Number(q.days)) || 30, 1), 365);
  const tz = Math.min(Math.max(Math.trunc(Number(q.tz)) || 0, -840), 840);
  const offset = -tz * 60_000;
  const dayMs = 86_400_000;
  const start = (Math.floor((Date.now() + offset) / dayMs) - days + 1) * dayMs;
  const since = start - offset;
  const where = `ts >= ?${linkId ? " AND link_id = ?" : ""}`;
  const args = linkId ? [since, linkId] : [since];
  const series = DB.query<{ day: string; n: number }, number[]>(
    `SELECT date((ts + ?) / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM clicks WHERE ${where} AND is_bot = 0 GROUP BY day`,
  ).all(offset, ...args);
  const byDay = new Map(series.map((row) => [row.day, row.n]));
  const timeseries = Array.from({ length: days }, (_, i) => {
    const day = new Date(start + i * dayMs).toISOString().slice(0, 10);
    return { day, clicks: byDay.get(day) ?? 0 };
  });
  const breakdown = (column: string, fallback: string) => DB.query<BreakdownRow, (string | number)[]>(
    `SELECT COALESCE(${column}, ?) AS key, COUNT(*) AS clicks FROM clicks WHERE ${where} AND is_bot = 0
     GROUP BY key ORDER BY clicks DESC LIMIT 10`,
  ).all(fallback, ...args);
  const bots = DB.query<{ n: number }, number[]>(`SELECT COUNT(*) AS n FROM clicks WHERE ${where} AND is_bot = 1`).get(...args)!;
  return {
    days, since, timeseries, total: series.reduce((sum, row) => sum + row.n, 0), bots: bots.n,
    referrers: breakdown("referrer", "Direct"), countries: breakdown("country", "Unknown"),
    devices: breakdown("device", "Unknown"), browsers: breakdown("browser", "Other"), os: breakdown("os", "Other"),
  };
}
