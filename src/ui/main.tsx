import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { api, errorMessage, setUnauthorizedHandler } from "./lib/api";
import { Link, usePath } from "./lib/router";
import { Icon } from "./components/Icon";
import { Spinner, toast, Toasts } from "./components/ui";
import { Login } from "./pages/Auth";
import { LinksPage } from "./pages/Links";
import { AnalyticsPage, LinkDetailPage } from "./pages/Stats";
import { DomainsPage } from "./pages/Domains";
import { SettingsPage } from "./pages/Settings";

interface Status { authed: boolean; login_url: string | null }

const REPO = "https://github.com/Pop-tg/main";

function CornerLinks() {
  return (
    <footer class="corner-links">
      <a href={REPO} target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub"><Icon name="github" size={32} /></a>
      <a href="mailto:gm@miao.dev" aria-label="Email" title="Email"><Icon name="mail" size={32} /></a>
      <a href="https://miao.dev" target="_blank" rel="noopener noreferrer" aria-label="About the author" title="About the author"><Icon name="contact" size={32} /></a>
    </footer>
  );
}

const NAV = [
  { href: "/", label: "Links", icon: "link", match: (p: string) => p === "/" || p.startsWith("/links") },
  { href: "/analytics", label: "Analytics", icon: "chart", match: (p: string) => p.startsWith("/analytics") },
  { href: "/domains", label: "Domains", icon: "globe", match: (p: string) => p.startsWith("/domains") },
  { href: "/settings", label: "Settings", icon: "sliders", match: (p: string) => p.startsWith("/settings") },
] as const;

function Shell({ path, onLogout }: { path: string; onLogout: () => void }) {
  const linkMatch = path.match(/^\/links\/(\d+)/);
  let page;
  if (linkMatch) page = <LinkDetailPage id={Number(linkMatch[1])} />;
  else if (path.startsWith("/analytics")) page = <AnalyticsPage />;
  else if (path.startsWith("/domains")) page = <DomainsPage />;
  else if (path.startsWith("/settings")) page = <SettingsPage />;
  else page = <LinksPage />;

  const logout = async () => {
    try {
      await api("/auth/logout", { body: {} });
      onLogout();
    } catch (e) {
      toast(errorMessage(e), true);
    }
  };

  return (
    <>
      <header class="topbar">
        <Link href="/" class="brand">Pop.tg</Link>
        <nav class="tabs" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={n.match(path) ? "page" : undefined}>
              <Icon name={n.icon} /> {n.label}
            </Link>
          ))}
        </nav>
        <button class="icon-btn" aria-label="Sign out" title="Sign out" onClick={logout}>
          <Icon name="logout" />
        </button>
      </header>
      <main key={path}>{page}</main>
    </>
  );
}

function App() {
  const path = usePath();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Status>("/auth/status").then(setStatus, (e) => setError(errorMessage(e)));
    setUnauthorizedHandler(() => setStatus((s) => (s ? { ...s, authed: false } : s)));
  }, []);

  if (error) return <div class="center"><p class="error">{error}</p></div>;
  if (!status) return <Spinner />;

  return (
    <>
      {status.authed
        ? <Shell path={path} onLogout={() => setStatus({ ...status, authed: false })} />
        : <Login loginUrl={status.login_url} />}
      <CornerLinks />
      <Toasts />
    </>
  );
}

render(<App />, document.getElementById("app")!);
