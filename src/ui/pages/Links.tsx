import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Domain, LinkItem } from "../../shared/api";
import { api, errorMessage } from "../lib/api";
import { Link } from "../lib/router";
import { compact, copyText, fullDate, num, relTime, shortDisplay } from "../lib/format";
import { Icon } from "../components/Icon";
import { ImportExport } from "../components/ImportExport";
import { LinkBadges } from "../components/LinkBadges";
import { LinkForm } from "../components/LinkForm";
import { Panel } from "../components/Panel";
import { QrModal } from "../components/QrModal";
import { Confirm, CopyButton, Menu, Spinner, toast, useAsync } from "../components/ui";

function Shortener({ domains, onCreated, children }: {
  domains: Domain[];
  onCreated: (link: LinkItem) => void;
  children: ComponentChildren;
}) {
  const [url, setUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const domain = domains.length === 1 ? domains[0].hostname : "*";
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

  async function shorten() {
    setBusy(true);
    try {
      const link = await api<LinkItem>("/links", { body: { url: destination(), slug: slug.trim() || undefined, domain } });
      created(link);
      const copied = await copyText(link.short_url);
      toast(`${copied ? "Copied" : "Created"} ${shortDisplay(link.short_url)}`);
    } catch (e) {
      toast(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Panel label="Shorten" busy={busy} onSubmit={shorten}>
        <label class="entry">
          <input ref={input} required autoFocus inputMode="url" autoCapitalize="off" autocomplete="off" spellcheck={false}
            placeholder="https://" aria-label="URL to shorten" aria-keyshortcuts="/" value={url} onInput={(e) => setUrl(e.currentTarget.value)} />
        </label>
        <label class="entry">
          <span title={host}>{host}/</span>
          <input placeholder="key" aria-label="Custom slug" title="Leave empty for a random key" autoCapitalize="off" spellcheck={false}
            maxLength={100} autocomplete="off" value={slug} onInput={(e) => setSlug(e.currentTarget.value)} />
        </label>
      </Panel>
      <div class="tools">
        <button class="quiet" disabled={busy} onClick={() => setAdvanced(true)} title="More options">
          <Icon name="sliders" size={15} /> Options
        </button>
        {children}
      </div>
      {advanced && (
        <LinkForm initialUrl={destination()} initialSlug={slug} domains={domains} onClose={() => setAdvanced(false)} onSaved={created} />
      )}
    </>
  );
}

interface LinkList { links: LinkItem[]; total: number; limit: number }
interface Action { kind: "edit" | "qr" | "delete"; link: LinkItem }

export function LinksPage() {
  const [params] = useState(() => new URLSearchParams(location.search));
  const [q, setQ] = useState(params.get("q") ?? "");
  const [query, setQuery] = useState(q);
  const [tag, setTag] = useState(params.get("tag") ?? "");
  const [domain, setDomain] = useState(params.get("domain") ?? "");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<Action | null>(null);
  const [recent, setRecent] = useState<number | null>(null);
  const filtered = Boolean(query || tag || status || domain);
  const [showFilters, setShowFilters] = useState(filtered);

  useEffect(() => {
    if (query === q) return;
    const timer = setTimeout(() => { setQuery(q); setPage(1); }, 250);
    return () => clearTimeout(timer);
  }, [q, query]);

  const qs = new URLSearchParams({ q: query, tag, domain, status, sort, page: String(page), limit: "50" }).toString();
  const list = useAsync(() => api<LinkList>(`/links?${qs}`), [qs]);
  const domains = useAsync(() => api<Domain[]>("/domains"), []);
  const tags = useAsync(() => api<{ tag: string; count: number }[]>("/tags"), []);
  const data = list.data;

  function resetFilters() {
    setQ("");
    setQuery("");
    setTag("");
    setDomain("");
    setStatus("");
    setSort("newest");
    setPage(1);
  }

  function reload() {
    list.reload();
    tags.reload();
  }

  function filterTag(value: string) {
    setTag(value);
    setShowFilters(true);
    setPage(1);
  }

  async function toggle(l: LinkItem) {
    try {
      await api(`/links/${l.id}`, { method: "PATCH", body: { disabled: !l.disabled } });
      toast(l.disabled ? "Link enabled" : "Link disabled");
      list.reload();
    } catch (e) {
      toast(errorMessage(e), true);
    }
  }

  useEffect(() => {
    if (data && !list.loading && page > 1 && !data.links.length) setPage(Math.max(1, Math.ceil(data.total / data.limit)));
  }, [data, list.loading, page]);

  const closeAction = () => setAction(null);
  return (
    <div class="dashboard">
      <h1 class="sr-only">Shorten a URL</h1>
      <Shortener domains={domains.data ?? []} onCreated={(link) => {
        setRecent(link.id);
        resetFilters();
        list.reload();
        if (link.tags.length) tags.reload();
      }}>
        {(showFilters || filtered || Boolean(data?.total)) && (
          <button class="quiet" aria-expanded={showFilters} aria-controls="link-filters" onClick={() => setShowFilters(!showFilters)}>
            <Icon name="search" size={15} /> Search & filter
            {data && <span class="count">{num(data.total)}</span>}
          </button>
        )}
      </Shortener>
      {domains.error && <p role="alert" class="error">{domains.error}</p>}
      <div class="histories">
        {showFilters && (
          <div class="filters" id="link-filters">
            <input class="input" type="search" placeholder="Search links" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Search links" />
            {Boolean(tags.data?.length || tag) && (
              <select class="select" value={tag} onChange={(e) => filterTag(e.currentTarget.value)} aria-label="Filter by tag">
                <option value="">All tags</option>
                {tags.data?.map((t) => <option key={t.tag} value={t.tag}>#{t.tag} ({t.count})</option>)}
              </select>
            )}
            {Boolean(domains.data?.length || domain) && (
              <select class="select" value={domain} onChange={(e) => { setDomain(e.currentTarget.value); setPage(1); }} aria-label="Filter by domain">
                <option value="">All domains</option>
                <option value="*">Any domain</option>
                {domains.data?.map((d) => <option key={d.id} value={d.hostname}>{d.hostname}</option>)}
              </select>
            )}
            <select class="select" value={status} onChange={(e) => { setStatus(e.currentTarget.value); setPage(1); }} aria-label="Filter by status">
              <option value="">All links</option>
              <option value="active">Active</option>
              <option value="expired">Expired</option>
              <option value="disabled">Disabled</option>
            </select>
            <select class="select" value={sort} onChange={(e) => { setSort(e.currentTarget.value); setPage(1); }} aria-label="Sort">
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="clicks">Most clicks</option>
            </select>
            {(filtered || sort !== "newest") && <button class="quiet" onClick={resetFilters}><Icon name="x" /> Clear</button>}
            {tags.error && <p role="alert" class="error">{tags.error}</p>}
          </div>
        )}
        {list.loading && !data ? (
          <Spinner />
        ) : list.error ? (
          <p role="alert" class="notice error">{list.error}</p>
        ) : data && data.links.length === 0 && filtered ? (
          <div class="empty"><h3>No links match</h3><button class="quiet" onClick={resetFilters}>Clear filters</button></div>
        ) : data?.links.map((l) => (
          <article class={`link-row${recent === l.id ? " recent" : ""}`} key={l.id}>
            <div class="link-main">
              <div class="dest" title={l.url}>{l.title && <>{l.title} · </>}{l.url}</div>
              <div class="short">
                <a href={l.short_url} target="_blank" rel="noopener" title={l.short_url}>{l.short_url}</a>
                <CopyButton text={l.short_url} />
              </div>
              <LinkBadges link={l} onTag={filterTag} />
            </div>
            <Link href={`/links/${l.id}`} class="clicks-cell" title={`View stats · Created ${fullDate(l.created_at)}`}>
              {compact(l.clicks)} {l.clicks === 1 ? "click" : "clicks"}
              <small>{relTime(l.created_at)}</small>
            </Link>
            <div class="actions">
              <button class="icon-btn" title="QR code" aria-label="QR code" onClick={() => setAction({ kind: "qr", link: l })}><Icon name="qr" /></button>
              <button class="icon-btn" title="Edit" aria-label="Edit" onClick={() => setAction({ kind: "edit", link: l })}><Icon name="edit" /></button>
              <Menu>
                {(close) => (
                  <>
                    <a href={l.url} target="_blank" rel="noopener noreferrer" onClick={close}><Icon name="external" /> Open destination</a>
                    <button onClick={() => { close(); toggle(l); }}><Icon name={l.disabled ? "play" : "ban"} /> {l.disabled ? "Enable" : "Disable"}</button>
                    <button class="danger" onClick={() => { close(); setAction({ kind: "delete", link: l }); }}><Icon name="trash" /> Delete</button>
                  </>
                )}
              </Menu>
            </div>
          </article>
        ))}
        {data && data.total > data.limit && (
          <div class="pager">
            <span>{(page - 1) * data.limit + 1} - {Math.min(page * data.limit, data.total)} of {num(data.total)}</span>
            <div class="row">
              <button class="btn btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
              <button class="btn btn-sm" disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>
      <ImportExport compact onImported={() => { resetFilters(); reload(); }} />
      {action?.kind === "edit" && (
        <LinkForm link={action.link} domains={domains.data ?? []} onClose={closeAction} onSaved={() => { closeAction(); reload(); }} />
      )}
      {action?.kind === "qr" && <QrModal url={action.link.short_url} slug={action.link.slug} onClose={closeAction} />}
      {action?.kind === "delete" && (
        <Confirm
          title="Delete link?"
          text={`${shortDisplay(action.link.short_url)} will stop working and its ${num(action.link.clicks)} recorded clicks will be deleted. This can't be undone.`}
          action="Delete"
          onClose={closeAction}
          onConfirm={async () => {
            await api(`/links/${action.link.id}`, { method: "DELETE" });
            toast("Link deleted");
            reload();
          }}
        />
      )}
    </div>
  );
}
