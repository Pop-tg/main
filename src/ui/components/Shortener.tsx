import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Domain, LinkItem } from "../../shared/api";
import { api, errorMessage } from "../lib/api";
import { copyText, shortDisplay } from "../lib/format";
import { Link } from "../lib/router";
import { Icon } from "./Icon";
import { LinkForm } from "./LinkForm";
import { Panel } from "./Panel";
import { CopyButton, toast } from "./ui";

const SUFFIX = ".pop.tg";
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function isSubdomain({ hostname }: Domain) {
  return hostname.endsWith(SUFFIX) && LABEL.test(hostname.slice(0, -SUFFIX.length));
}

interface ShortenerProps {
  domains: Domain[];
  domainError?: string;
  onDomainSaved: () => void;
  onCreated: (link: LinkItem) => void;
  filters: ComponentChildren;
  children: ComponentChildren;
}

export function Shortener({ domains, domainError, onDomainSaved, onCreated, filters, children }: ShortenerProps) {
  const [subdomain, setSubdomain] = useState(false);
  const [url, setUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<Domain | null>(null);
  const [busy, setBusy] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const domain = domains.length === 1 && !isSubdomain(domains[0]) ? domains[0].hostname : "*";
  const host = domain === "*" ? location.host : domain;

  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [role=dialog]")) return;
      e.preventDefault();
      input.current?.focus();
    };
    addEventListener("keydown", focus);
    return () => removeEventListener("keydown", focus);
  }, []);

  function destination() {
    const value = url.trim();
    return value && !/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? `https://${value}` : value;
  }

  function created(link: LinkItem) {
    setUrl("");
    setSlug("");
    setAdvanced(false);
    onCreated(link);
  }

  function edit(domain: Domain | null) {
    setEditing(domain);
    setName(domain ? domain.hostname.slice(0, -SUFFIX.length) : "");
    setUrl(domain?.root_redirect ?? "");
    input.current?.focus();
    input.current?.select();
  }

  async function saveSubdomain() {
    const label = name.trim().toLowerCase();
    if (!LABEL.test(label)) throw new Error("Use 1 to 63 letters, numbers or hyphens. Start and end with a letter or number.");
    const hostname = label + SUFFIX;
    const root_redirect = destination();
    if (!root_redirect) throw new Error("Enter a destination URL.");
    if (editing) {
      await api(`/domains/${editing.id}`, { method: "PATCH", body: { root_redirect } });
    } else {
      await api("/domains", { body: { hostname, root_redirect } });
    }
    edit(null);
    onDomainSaved();
    return `https://${hostname}`;
  }

  async function shorten() {
    const link = await api<LinkItem>("/links", { body: { url: destination(), slug: slug.trim() || undefined, domain } });
    created(link);
    return link.short_url;
  }

  async function submit() {
    setBusy(true);
    try {
      const result = await (subdomain ? saveSubdomain() : shorten());
      const copied = await copyText(result);
      toast(`${copied ? "Copied" : editing ? "Updated" : "Created"} ${shortDisplay(result)}`);
    } catch (e) {
      toast(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="dashboard">
      <h1 class="sr-only">{subdomain ? "Configure a subdomain" : "Shorten a URL"}</h1>
      <div class="pill link-mode" role="group" aria-label="Link type">
        <button class="btn" aria-pressed={!subdomain} disabled={busy} onClick={() => { if (editing) edit(null); setSubdomain(false); }}>
          <Icon name="link" size={15} /> Short link
        </button>
        <button class="btn" aria-pressed={subdomain} disabled={busy} onClick={() => setSubdomain(true)}>
          <Icon name="globe" size={15} /> Subdomain
        </button>
      </div>
      <Panel label={subdomain ? editing ? "Save redirect" : "Create subdomain" : "Shorten"} busy={busy} onSubmit={submit}>
        <label class="entry">
          <input ref={input} required autoFocus inputMode="url" autoCapitalize="off" autocomplete="off" spellcheck={false}
            placeholder="https://" aria-label={subdomain ? "Destination URL" : "URL to shorten"} aria-keyshortcuts="/" value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
        </label>
        {subdomain ? (
          <label class="entry subdomain">
            <input required readOnly={Boolean(editing)} placeholder="subdomain" aria-label="Subdomain" autoCapitalize="off" spellcheck={false}
              maxLength={63} autocomplete="off" value={name} onInput={(e) => setName(e.currentTarget.value)} />
            <span>{SUFFIX}</span>
          </label>
        ) : (
          <label class="entry">
            <span title={host}>{host}/</span>
            <input placeholder="key" aria-label="Custom slug" title="Leave empty for a random key" autoCapitalize="off" spellcheck={false}
              maxLength={100} autocomplete="off" value={slug} onInput={(e) => setSlug(e.currentTarget.value)} />
          </label>
        )}
      </Panel>
      {domainError && <p role="alert" class="error">{domainError}</p>}
      {subdomain ? (
        <>
          <div class="tools">
            {editing && <button class="quiet" disabled={busy} onClick={() => edit(null)}><Icon name="x" size={15} /> Cancel edit</button>}
            <Link class="quiet" href="/domains"><Icon name="globe" size={15} /> DNS &amp; HTTPS setup</Link>
          </div>
          <div class="histories">
            {domains.filter(isSubdomain).map((d) => {
              const address = `https://${d.hostname}`;
              return (
                <article class="link-row subdomain" key={d.id}>
                  <div class="link-main">
                    <div class="dest" title={d.root_redirect ?? undefined}>{d.root_redirect || "No root redirect set"}</div>
                    <div class="short">
                      <a href={address} target="_blank" rel="noopener">{address}</a>
                      <CopyButton text={address} />
                    </div>
                  </div>
                  <button class="icon-btn" title="Edit redirect" aria-label={`Edit ${d.hostname}`} disabled={busy} onClick={() => edit(d)}><Icon name="edit" /></button>
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div class="tools">
            <button class="quiet" disabled={busy} onClick={() => setAdvanced(true)} title="More options">
              <Icon name="sliders" size={15} /> Options
            </button>
            {filters}
          </div>
          {children}
          {advanced && <LinkForm initialUrl={destination()} initialSlug={slug} initialDomain={domain} domains={domains} onClose={() => setAdvanced(false)} onSaved={created} />}
        </>
      )}
    </div>
  );
}
