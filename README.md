# pop.tg

A self-hosted link shortener. Sign in through OpenID Connect at `/_/` to manage a shared collection of links. Redirects are public, with optional password, expiry and click limits. SQLite stores links, settings and analytics in the Docker volume.

## Run

Download [compose.yaml](https://raw.githubusercontent.com/Pop-tg/main/master/compose.yaml) and [configure OpenID Connect](#openid-connect) in `.env` alongside it. Start or update the app using the image built by GitHub Actions:

```sh
docker compose up -d --pull always
```

The default is `ghcr.io/pop-tg/main:latest`. If the GitHub package is private, sign in with `docker login ghcr.io` using a token with `read:packages`.

Open `PUBLIC_URL` and sign in. Compose listens only on loopback by default. For production, put an HTTPS reverse proxy in front, preserve the original `Host` and restrict the hosts your proxy accepts.

Enter a destination, optionally choose a key, then press Enter or the arrow. Advanced options include UTM parameters, tags, targeting rules (first match wins), a social preview, expiry fallback and 301/302 redirects. Destination query parameters win over incoming ones. Use the history to copy, edit, disable, delete, download SVG/PNG QR codes or view analytics.

For `https://a.pop.tg/` instead of `https://pop.tg/a`, select **Subdomain** on the main page. Enter the destination and `a`, then press Enter or the arrow. Use the edit button beside a saved subdomain to change its root redirect. [DNS and HTTPS](#domains) must also be set up for the hostname.

**Load** imports CSV. **Dump** exports links as CSV, not a full backup. For a full backup stop the app and copy the `/data` volume, including SQLite sidecar files. Protect backups like secrets. `docker compose down` keeps the volume; `down -v` deletes it.

## OpenID Connect

Register a confidential web client with your provider. Enable authorization code flow with PKCE (S256) and `client_secret_basic`. Register the exact redirect URI `PUBLIC_URL/_/api/auth/callback`. For example, use `https://pop.tg/_/api/auth/callback` with:

```dotenv
PUBLIC_URL=https://pop.tg
OIDC_ISSUER=https://id.example.com
OIDC_CLIENT_ID=pop-tg
OIDC_CLIENT_SECRET=your-client-secret
OIDC_ALLOWED_SUBJECTS=your-provider-subject-id
```

Use the provider's issuer URL, not its authorization endpoint. Use HTTPS except for local loopback development. For a local instance on port 3000, set `PUBLIC_URL=http://127.0.0.1:3000` and register `http://127.0.0.1:3000/_/api/auth/callback`.

- `OIDC_ALLOWED_SUBJECTS` lists exact, case-sensitive `sub` values. Alternatively, set `OIDC_ALLOWED_EMAILS` to verified email addresses. Each list is comma-separated. A match in **either** grants full dashboard access. Email requires `email_verified: true` from the provider.
- Missing credentials, `PUBLIC_URL` or both allowlists disables dashboard sign-in. Public redirects and API tokens still work.
- Sessions last 12 hours. Sign out ends the pop.tg session, not the provider session. No local accounts or provider tokens are stored.
- Upgrading removes the old admin credentials, reset tokens and sessions. Links, link passwords and API tokens are preserved.

## Configuration

Set optional variables in `.env`, then run `docker compose up -d`.

| Name | Purpose |
| --- | --- |
| `POP_IMAGE` | Full image reference. Pin a release, e.g. `ghcr.io/pop-tg/main:v1.2.3`, or a digest. |
| `PORT`, `BIND_ADDRESS` | Published port and interface, default `3000` and `127.0.0.1` |
| `PUBLIC_URL` | Canonical dashboard and wildcard link origin, e.g. `https://pop.tg` |
| `ADMIN_HOST` | Limit the dashboard and API to the hostname in `PUBLIC_URL`, without scheme or port. |
| `COUNTRY_HEADER` | Trusted two-letter country header, e.g. `CF-IPCountry`, for analytics and country targeting. Otherwise country is unknown. |
| `CLIENT_IP_HEADER` | Trusted single client IP header for rate limiting. Defaults to the direct peer address. |
| `CLICK_RETENTION_DAYS` | Keep detailed clicks for 365 days by default, or `0` indefinitely. Lifetime counters remain. |
| `CF_TARGET`, `CF_API_TOKEN` | Optional automatic Cloudflare DNS, described below. |

Only enable proxy headers if the proxy overwrites them and direct access is blocked. Visitor analytics store no IP, cookie or fingerprint. Bots are recorded separately. Disabling tracking stops detailed events; capped links still increment the counter needed to enforce the limit.

## Domains

For manual setup, point DNS at the server and configure HTTPS on the proxy. Add the hostname in **Domains**. Choose that hostname when creating a link or leave the link on any domain. Host-specific links take priority. Each domain can override the default root and not-found redirects.

For automatic DNS, create a Cloudflare token with **Zone: Read** and **DNS: Edit** limited to the zones you manage. Set the token and a DNS-only origin hostname in `.env`:

```dotenv
CF_API_TOKEN=your-cloudflare-api-token
CF_TARGET=origin.example.com
```

Run `docker compose up -d` or restart the Bun server. **Settings > Cloudflare** shows the token source, not its value. The environment token takes precedence and is not saved to SQLite. If you remove it, any token previously saved in Settings takes effect again.

Cloudflare proxies the CNAME and provides edge TLS. Use Full (strict) with a valid origin certificate for each hostname. The app does not configure your reverse proxy.

Existing records are not overwritten. Only matching CNAMEs marked by this installation can be removed automatically. Changing the target or disconnecting Cloudflare leaves records in place.

## API

Create a token in Settings. Use the dashboard hostname and send the token as a Bearer credential:

```sh
curl http://127.0.0.1:3000/_/api/links \
  -H "Authorization: Bearer $POP_TOKEN" -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com/launch","slug":"launch","tags":["social"]}'
```

Paths below are relative to `/_/api`.

| Method | Path | Options |
| --- | --- | --- |
| GET | `/links` | `q`, `tag`, `domain`, `status` (active, disabled, expired), `sort` (newest, oldest, clicks), `page`, `limit` |
| POST | `/links` | Required `url`. Optional `slug`, `domain`, `title`, `tags`, `redirect_type`, `password`, `expires_at` (ISO or Unix milliseconds), `expired_url`, `max_clicks`, `rules`, `og_title`, `og_description`, `og_image`, `disabled` |
| POST | `/links/bulk` | `{"links":[...]}`, up to 100. Per-row results. |
| GET, PATCH, DELETE | `/links/:id` | Partial updates use create fields. `password: null` removes protection. |
| GET | `/links/export`, `/tags` | CSV and tag counts respectively |
| GET | `/links/:id/stats`, `/stats` | `days` (1 to 365), `tz` (minutes as in `getTimezoneOffset()`) |
| GET, POST | `/domains` | List or add `hostname`, `root_redirect`, `not_found_url` |
| PATCH, DELETE | `/domains/:id` | Update redirects or remove an unused hostname |

Example rule: `{"type":"country","value":"us,ca","url":"https://example.com/na"}`. Other types: `os` (e.g. `ios`) and `device` (e.g. `mobile`).

## Docker images

GitHub Actions runs typechecking and tests before publishing Linux amd64 and arm64 images to `ghcr.io/pop-tg/main`. Pushes to `master` update `latest`; Git tags starting with `v` publish the matching tag. Both publish `sha-<full commit SHA>`. Pull requests build locally on the runner without registry write access.

To test an unpublished checkout locally:

```sh
docker build -t pop-tg:dev .
POP_IMAGE=pop-tg:dev docker compose up -d --pull never
```

If the Docker build network cannot resolve the npm registry on Linux, add `--network=host` to `docker build`.

## Development

Use Bun 1.4.5 and run `bun install --frozen-lockfile`.

- **Mock OIDC:** With Docker running, use `bun run dev:mock`. Open [the local dashboard](http://127.0.0.1:31846/_/) and click the sign-in arrow. Dex on `127.0.0.1:31848` returns a fixed development identity without a password. Anyone with local access can sign in, so do not expose or tunnel these ports. The app uses `data/mock.sqlite`. Ctrl+C stops both servers.
- **Mock OIDC with Cloudflare:** DNS automation is off by default. To use the [Cloudflare variables](#domains) from `.env`, run `MOCK_CLOUDFLARE=1 bun run dev:mock`. Use a token scoped to a test zone. Adding and removing domains can change real DNS records.
- **Your own OIDC provider:** Configure the [OIDC variables](#openid-connect) and run `bun run dev`. Local data defaults to `data/pop.sqlite`; override with `DATABASE_PATH`.

Run `bun run typecheck`, `bun run test` and `bun run build` for checks and the production UI bundle.

Adapted from [Kurz](https://github.com/mddanishyusuf/kurz/tree/c3361c74b47fa9854b532660768f6108892f5121) under the [MIT license](LICENSE.kurz).
