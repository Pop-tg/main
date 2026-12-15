let onUnauthorized: (() => void) | undefined;
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/_/api${path}`, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: { "content-type": "application/json", "x-pop": "1" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    credentials: "same-origin",
  });
  const isJson = res.headers.get("content-type")?.includes("json");
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth")) onUnauthorized?.();
    const data: unknown = isJson ? await res.json() : null;
    const message = data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return res.json();
}
