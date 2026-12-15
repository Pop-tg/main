#!/bin/sh
set -eu

# Dex's mockCallback signs in anyone who can reach this dashboard.
export BIND_ADDRESS=127.0.0.1 ADMIN_HOST=127.0.0.1 PORT=31846
export PUBLIC_URL="http://$BIND_ADDRESS:$PORT"
export DATABASE_PATH=data/mock.sqlite
# Never give a passwordless dashboard DNS access just because .env is present.
if [ "${MOCK_CLOUDFLARE:-}" != 1 ]; then
  export CF_API_TOKEN= CF_TARGET=
fi
export OIDC_ISSUER=http://127.0.0.1:31848/dex OIDC_CLIENT_ID=pop-dev
export OIDC_ALLOWED_EMAILS=kilgore@kilgore.trout OIDC_ALLOWED_SUBJECTS=
OIDC_CLIENT_SECRET=$(bun -e 'console.log(crypto.randomUUID())')
export OIDC_CLIENT_SECRET

dex=$(docker run --detach --rm --publish 127.0.0.1:31848:5556 \
  --env PUBLIC_URL --env OIDC_ISSUER --env OIDC_CLIENT_ID --env OIDC_CLIENT_SECRET \
  --volume "$PWD/dev/dex.yaml:/etc/dex/pop.yaml:ro" \
  ghcr.io/dexidp/dex:v2.44.0 dex serve /etc/dex/pop.yaml)
trap 'docker stop "$dex" >/dev/null' EXIT
trap 'exit 0' HUP INT TERM

echo "Mock OIDC enabled: passwordless local access, database $DATABASE_PATH"
bun run dev
