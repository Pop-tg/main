import { Panel } from "../components/Panel";

const errors: Record<string, string> = {
  provider: "The identity provider is unavailable. Try again later.",
  expired: "This sign-in request expired or was already used. Start again.",
  denied: "This identity does not have access to the dashboard.",
  signin: "Sign-in failed. Please try again.",
};

export function Login({ loginUrl }: { loginUrl: string | null }) {
  if (!loginUrl) {
    return (
      <main class="auth">
        <section class="card card-pad stack">
          <h1>Pop.tg</h1>
          <p>Dashboard sign-in is disabled. Configure OpenID Connect and an admin allowlist on the server.</p>
          <a href="https://github.com/Pop-tg/main#openid-connect" target="_blank" rel="noopener noreferrer">Configuration guide</a>
        </section>
      </main>
    );
  }
  const error = new URLSearchParams(location.search).get("error");
  return (
    <main class="auth">
      <Panel label="Sign in with OpenID Connect" busy={false} onSubmit={() => location.assign(loginUrl)}>
        <h1 class="entry">Pop.tg</h1>
        <a class="entry" href={loginUrl}>Sign in with OpenID Connect</a>
      </Panel>
      {error && Object.hasOwn(errors, error) && <p class="notice error" role="alert">{errors[error]}</p>}
    </main>
  );
}
