import { useEffect, useState } from "preact/hooks";
import type { Settings, TokenInfo } from "../../shared/api";
import { api, errorMessage } from "../lib/api";
import { fullDate, relTime } from "../lib/format";
import { ImportExport } from "../components/ImportExport";
import { Icon } from "../components/Icon";
import { Confirm, CopyButton, Spinner, toast, useAsync } from "../components/ui";

function Cloudflare({ s, reload }: { s: Settings; reload: () => void }) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (value: string) => {
    setBusy(true);
    try {
      await api("/settings", { method: "PATCH", body: { cf_api_token: value } });
      toast(value ? "Cloudflare token saved" : "Cloudflare token removed");
      setToken("");
      reload();
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="card card-pad" id="cloudflare">
      <h2>Cloudflare</h2>
      <p class="sub">
        Optional: create proxied CNAME records when you add domains. Your reverse proxy still needs to handle HTTPS
        for each hostname and pass the original <code>Host</code> header to the Docker app.
      </p>
      {s.cf_target ? (
        <p class="notice">CNAME target: <code>{s.cf_target}</code></p>
      ) : (
        <p class="notice warn">
          DNS is manual. Set <code>CF_TARGET</code> to a DNS-only hostname pointing to your origin,
          such as <code>origin.example.com</code>, and recreate the app container to enable automatic DNS with a token.
        </p>
      )}
      <p class="sub">
        Limit the token to your domains with <b>Zone: Read</b> and <b>DNS: Edit</b>.
        Removing a token leaves existing DNS records in place.
      </p>
      {s.cloudflare === "secret" ? (
        <p class="notice"><Icon name="check" size={14} /> Using <code>CF_API_TOKEN</code> from the container environment. It overrides any saved token.</p>
      ) : s.cloudflare === "settings" ? (
        <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:12px">
          <span class="badge good"><Icon name="check" size={12} /> Token saved</span>
          <button class="btn btn-danger" disabled={busy} onClick={() => save("")}>Remove token</button>
        </div>
      ) : (
        <form class="stack" onSubmit={(e) => { e.preventDefault(); save(token.trim()); }}>
          <ol class="steps">
            <li><a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noopener">Create a Cloudflare API token</a> with the permissions above.</li>
            <li>Set <code>CF_API_TOKEN</code> in Docker or paste the token below to store it in SQLite. The dashboard won't show it again.</li>
          </ol>
          <div class="row" style="gap:8px">
            <input class="input" style="flex:1" type="password" autoComplete="off" required placeholder="Cloudflare API token" value={token} onInput={(e) => setToken(e.currentTarget.value)} />
            <button class="btn btn-primary" disabled={busy || !token.trim()}>{busy ? "Checking…" : "Save token"}</button>
          </div>
        </form>
      )}
    </div>
  );
}

function General({ s, reload }: { s: Settings; reload: () => void }) {
  const [form, setForm] = useState(s);
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(s), [s]);
  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { default_redirect_type, root_redirect, not_found_url, track_clicks } = form;
      await api("/settings", { method: "PATCH", body: { default_redirect_type, root_redirect, not_found_url, track_clicks } });
      toast("Settings saved");
      reload();
    } catch (err) {
      toast(errorMessage(err), true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form class="card card-pad" onSubmit={save}>
      <h2>General</h2>
      <p class="sub">Defaults for every domain. Each domain can override the redirects.</p>
      <div class="stack">
        <div class="grid-2">
          <label class="field">
            <span>Root redirect</span>
            <input class="input" type="url" placeholder="Opens the dashboard" value={form.root_redirect} onInput={(e) => setForm({ ...form, root_redirect: e.currentTarget.value })} />
          </label>
          <label class="field">
            <span>Not-found redirect</span>
            <input class="input" type="url" placeholder="Show a 404 page" value={form.not_found_url} onInput={(e) => setForm({ ...form, not_found_url: e.currentTarget.value })} />
          </label>
        </div>
        <label class="field">
          <span>Default redirect type</span>
          <select class="select" value={form.default_redirect_type} onChange={(e) => setForm({ ...form, default_redirect_type: Number(e.currentTarget.value) })}>
            <option value={302}>302 · Temporary (recommended)</option>
            <option value={301}>301 · Permanent</option>
          </select>
        </label>
        <label class="switch">
          <input type="checkbox" checked={form.track_clicks} onChange={(e) => setForm({ ...form, track_clicks: e.currentTarget.checked })} />
          Track clicks <span style="color:var(--muted)">· kept for {s.click_retention_days > 0 ? `${s.click_retention_days} days` : "ever"}, no cookies</span>
        </label>
        <div><button class="btn btn-primary" disabled={busy}>Save</button></div>
      </div>
    </form>
  );
}

function Tokens() {
  const list = useAsync(() => api<TokenInfo[]>("/tokens"), []);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<TokenInfo | null>(null);
  return (
    <div class="card card-pad">
      <h2>API tokens</h2>
      <p class="sub">
        Use a <code>pop_</code> token as a Bearer token for <code>/_/api</code>. Keep it private and revoke it when no longer needed.
        {" "}<a href="https://github.com/Pop-tg/main#api" target="_blank" rel="noopener noreferrer">API docs</a>
      </p>
      <div class="stack">
        <form
          class="row"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const t = await api<TokenInfo & { token: string }>("/tokens", { body: { name } });
              setCreated(t.token);
              setName("");
              list.reload();
            } catch (err) {
              toast(errorMessage(err), true);
            }
          }}
        >
          <input class="input" placeholder="Token name, e.g. Raycast" value={name} onInput={(e) => setName(e.currentTarget.value)} />
          <button class="btn"><Icon name="key" size={14} /> Create</button>
        </form>
        {created && (
          <div class="stack" style="gap:8px">
            <div class="notice warn">Copy this token now. It won't be shown again. Set <code>POP_TOKEN</code> to its value to use the example.</div>
            <div class="token-box"><span style="flex:1">{created}</span><CopyButton text={created} /></div>
            <pre class="token-box" style="white-space:pre-wrap;margin:0">{`curl -X POST ${location.origin}/_/api/links \\
  -H "Authorization: Bearer $POP_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://example.com","slug":"hello"}'`}</pre>
          </div>
        )}
        {list.data && list.data.length > 0 && (
          <div>
            {list.data.map((t) => (
              <div class="list-row" key={t.id}>
                <div>
                  <div style="font-weight:550">{t.name} <span class="mono" style="color:var(--muted)">{t.prefix}…</span></div>
                  <div class="muted">Created {fullDate(t.created_at)} · {t.last_used_at ? `last used ${relTime(t.last_used_at)}` : "never used"}</div>
                </div>
                <button class="btn btn-sm btn-danger" onClick={() => setRevoking(t)}>Revoke</button>
              </div>
            ))}
          </div>
        )}
      </div>
      {revoking && (
        <Confirm
          title="Revoke token?"
          text={`Anything using “${revoking.name}” will stop working immediately.`}
          action="Revoke"
          onClose={() => setRevoking(null)}
          onConfirm={async () => {
            await api(`/tokens/${revoking.id}`, { method: "DELETE" });
            toast("Token revoked");
            list.reload();
          }}
        />
      )}
    </div>
  );
}

export function SettingsPage() {
  const s = useAsync(() => api<Settings>("/settings"), []);
  const loaded = Boolean(s.data);
  useEffect(() => {
    if (loaded && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [loaded]);
  return (
    <div class="container">
      <div class="page-head"><div><h1>Settings</h1><p>Defaults, API access and data.</p></div></div>
      {s.error ? (
        <p class="error">{s.error} <button class="btn" onClick={s.reload}>Retry</button></p>
      ) : !s.data ? (
        <Spinner />
      ) : (
        <div class="stack" style="max-width:760px">
          <General s={s.data} reload={s.reload} />
          <Cloudflare s={s.data} reload={s.reload} />
          <Tokens />
          <ImportExport />
        </div>
      )}
    </div>
  );
}
