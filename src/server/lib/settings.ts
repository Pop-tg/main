import type { Env } from "../types";

export function getSetting(env: Env, key: string) {
  return env.DB.query<{ value: string }, [string]>("SELECT value FROM settings WHERE key = ?").get(key)?.value;
}

export function setSettings(env: Env, values: Record<string, string | null>) {
  const db = env.DB;
  db.transaction(() => {
    for (const [key, value] of Object.entries(values)) {
      if (value === null) db.query("DELETE FROM settings WHERE key = ?").run(key);
      else db.query("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, value);
    }
  })();
}
