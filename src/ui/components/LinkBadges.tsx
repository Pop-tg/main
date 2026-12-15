import type { LinkItem } from "../../shared/api";
import { compact, fullDate } from "../lib/format";
import { Icon } from "./Icon";

function linkStatus(link: LinkItem) {
  if (link.disabled) return { label: "Disabled", cls: "danger" };
  if (link.expires_at !== null && link.expires_at <= Date.now()) return { label: "Expired", cls: "warn" };
  if (link.max_clicks !== null && link.clicks >= link.max_clicks) return { label: "Limit reached", cls: "warn" };
  return null;
}

export function LinkBadges({ link, onTag }: { link: LinkItem; onTag?: (tag: string) => void }) {
  const status = linkStatus(link);
  const { expires_at, max_clicks, has_password, rules, tags, redirect_type } = link;
  if (!status && !has_password && expires_at === null && max_clicks === null && !rules.length && !tags.length && redirect_type !== 301) return null;
  return (
    <div class="meta">
      {status && <span class={`badge ${status.cls}`}>{status.label}</span>}
      {has_password && <span class="badge" title="Password protected"><Icon name="lock" size={11} /> Password</span>}
      {expires_at !== null && !status && <span class="badge" title={`Expires ${fullDate(expires_at)}`}><Icon name="clock" size={11} /> {new Date(expires_at).toLocaleDateString()}</span>}
      {max_clicks !== null && !status && <span class="badge" title="Click limit">{compact(link.clicks)}/{compact(max_clicks)}</span>}
      {rules.length > 0 && <span class="badge" title="Targeting rules"><Icon name="target" size={11} /> {rules.length}</span>}
      {redirect_type === 301 && <span class="badge">301</span>}
      {tags.map((tag) =>
        onTag ? <button key={tag} class="badge accent" onClick={() => onTag(tag)}>#{tag}</button> : <span key={tag} class="badge accent">#{tag}</span>,
      )}
    </div>
  );
}
