import { useState } from "preact/hooks";
import type { Domain, Settings } from "../../shared/api";
import { api, errorMessage } from "../lib/api";
import { Link } from "../lib/router";
import { Icon } from "../components/Icon";
import { Confirm, Modal, Spinner, toast, useAsync } from "../components/ui";

function DomainForm({ domain, linked, onClose, onSaved }: { domain?: Domain; linked: boolean; onClose: () => void; onSaved: () => void }) {
  const [hostname, setHostname] = useState(domain?.hostname ?? "");
  const [root, setRoot] = useState(domain?.root_redirect ?? "");
  const [nf, setNf] = useState(domain?.not_found_url ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={domain ? domain.hostname : "Add domain"}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        setError("");
        try {
          const body = { hostname, root_redirect: root, not_found_url: nf };
          if (domain) await api(`/domains/${domain.id}`, { method: "PATCH", body });
          else await api("/domains", { body });
          toast(domain ? "Domain updated" : linked ? "Cloudflare DNS connected" : "Domain added");
          onSaved();
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
      footer={
        <>
          {error && <p class="error" style="margin-right:auto;align-self:center">{error}</p>}
          <button type="button" class="btn" onClick={onClose}>Cancel</button>
          <button class="btn btn-primary" disabled={busy}>{domain ? "Save" : busy && linked ? "Connecting…" : "Add domain"}</button>
        </>
      }
    >
      {!domain && (
        <label class="field">
          <span>Hostname</span>
          <input class="input" required autoFocus placeholder="go.example.com" value={hostname} onInput={(e) => setHostname(e.currentTarget.value)} />
          <small>
            {linked
              ? "Use a hostname in a Cloudflare zone your token can edit. Existing DNS records won't be overwritten."
              : "Point this hostname at your server and configure HTTPS on your reverse proxy."}
          </small>
        </label>
      )}
      <label class="field">
        <span>Root redirect</span>
        <input class="input" type="url" placeholder="https://example.com" value={root} onInput={(e) => setRoot(e.currentTarget.value)} />
        <small>Where visitors to {hostname || "the domain"}/ go. Empty uses the global setting.</small>
      </label>
      <label class="field">
        <span>Not-found redirect</span>
        <input class="input" type="url" placeholder="Show a 404 page" value={nf} onInput={(e) => setNf(e.currentTarget.value)} />
        <small>Where unknown short links go.</small>
      </label>
    </Modal>
  );
}

export function DomainsPage() {
  const list = useAsync(() => api<Domain[]>("/domains"), []);
  const settings = useAsync(() => api<Settings>("/settings"), []);
  const linked = Boolean(settings.data?.cloudflare && settings.data.cf_target);
  const [connecting, setConnecting] = useState<number | null>(null);
  const connect = async (d: Domain) => {
    setConnecting(d.id);
    try {
      await api(`/domains/${d.id}/connect`, { body: {} });
      toast("Cloudflare DNS connected");
      list.reload();
    } catch (e) {
      toast(errorMessage(e), true);
    } finally {
      setConnecting(null);
    }
  };
  const [editing, setEditing] = useState<Domain | "new" | null>(null);
  const [deleting, setDeleting] = useState<Domain | null>(null);

  return (
    <div class="container">
      <div class="page-head">
        <div>
          <h1>Domains</h1>
          <p>Serve short links from your own domains. Links set to “Any domain” work on all of them.</p>
        </div>
        <button class="btn btn-primary" disabled={!settings.data} onClick={() => setEditing("new")}><Icon name="plus" size={14} /> Add domain</button>
      </div>

      <div class="stack">
        <div class="card card-pad">
          {list.error ? (
            <p class="error">{list.error} <button class="btn" onClick={list.reload}>Retry</button></p>
          ) : !list.data ? (
            <Spinner />
          ) : list.data.length === 0 ? (
            <div class="empty" style="padding:24px">
              <span class="empty-icon"><Icon name="globe" size={20} /></span>
              <h3>No custom domains yet</h3>
              <p>Links work on <b>{location.host}</b> right now. Add a domain to use your own.</p>
            </div>
          ) : (
            list.data.map((d) => (
              <div class="list-row" key={d.id}>
                <div style="min-width:0">
                  <div style="font-weight:600;display:flex;flex-wrap:wrap;gap:8px;align-items:center;overflow-wrap:anywhere">
                    <Icon name="globe" size={14} /> {d.hostname}
                    {d.hostname === location.hostname && <span class="badge">Current</span>}
                    {d.connected === true && <span class="badge good">DNS connected</span>}
                    {d.connected === false && <span class="badge warn">No matching CNAME</span>}
                    {linked && d.connected === null && <span class="badge warn">DNS status unknown</span>}
                  </div>
                  <div class="muted">
                    {d.links} link{d.links === 1 ? "" : "s"}
                    {d.root_redirect && <> · root → {d.root_redirect.replace(/^https?:\/\//, "")}</>}
                    {d.not_found_url && <> · 404 → {d.not_found_url.replace(/^https?:\/\//, "")}</>}
                  </div>
                </div>
                <div class="row" style="gap:2px">
                  {linked && d.connected === false && (
                    <button class="btn" style="margin-right:6px" disabled={connecting === d.id} onClick={() => connect(d)}>
                      {connecting === d.id ? "Connecting…" : "Connect"}
                    </button>
                  )}
                  <button class="icon-btn" aria-label="Edit" onClick={() => setEditing(d)}><Icon name="edit" /></button>
                  <button class="icon-btn" aria-label="Remove" disabled={!settings.data} onClick={() => setDeleting(d)}><Icon name="trash" /></button>
                </div>
              </div>
            ))
          )}
        </div>

        {settings.error && (
          <p class="error">{settings.error} <button class="btn" onClick={settings.reload}>Retry</button></p>
        )}
        {settings.data && (
          <div class="card card-pad">
            <h2>{linked ? "Cloudflare DNS" : "Connect a domain"}</h2>
            {linked ? (
              <p class="sub">
                Adding a domain creates a proxied CNAME to <code>{settings.data.cf_target}</code>. Use Connect for existing domains.
                DNS status only checks the record, not HTTPS or server availability.
              </p>
            ) : (
              <p class="sub">
                At your DNS provider, point the hostname to your server with an A or AAAA record,
                or use a CNAME to your origin hostname.
              </p>
            )}
            <ol class="steps">
              <li>Configure your reverse proxy to accept the hostname and serve HTTPS.{linked && " Use Full (strict) SSL/TLS in Cloudflare with a valid origin certificate."}</li>
              <li>Forward requests to the Docker app with the original <code>Host</code> header.</li>
              <li>Add the hostname here, then select it when creating links.</li>
            </ol>
            <div style="margin-top:18px">
              <Link href="/settings#cloudflare" class="btn">{linked ? "Cloudflare settings" : "Set up automatic DNS with Cloudflare"}</Link>
            </div>
          </div>
        )}
      </div>

      {editing && <DomainForm linked={linked} domain={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
      {deleting && (
        <Confirm
          title={`Remove ${deleting.hostname}?`}
          text={
            deleting.hostname === location.hostname
              ? "This is the current dashboard hostname. Removing it from the list will leave its DNS and reverse proxy unchanged."
              : linked
                ? "Only a matching proxied CNAME created by this installation will be removed. Check any manual records and reverse proxy settings separately."
                : "This removes the domain from the list. Remove its DNS and reverse proxy configuration separately if no longer needed."
          }
          action="Remove"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            try {
              await api(`/domains/${deleting.id}`, { method: "DELETE" });
              toast("Domain removed");
              list.reload();
            } catch (e) {
              toast(errorMessage(e), true);
            }
          }}
        />
      )}
    </div>
  );
}
