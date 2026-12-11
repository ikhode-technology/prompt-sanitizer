#!/usr/bin/env bash
# Build & run without docker compose.  Usage: ./run.sh [port]
set -euo pipefail
PORT="${1:-8080}"
cd "$(dirname "$0")"
docker build -t sealbook:latest .

# One-time upgrade from older installs (Prompt Sanitizer / Credential Vault): keeps your data
docker rm -f prompt-sanitizer credential-vault >/dev/null 2>&1 || true
if ! docker volume inspect sealbook-data >/dev/null 2>&1; then
  for old in credential-vault-data prompt-sanitizer-data; do
    if docker volume inspect "$old" >/dev/null 2>&1; then
      echo "Migrating data from $old → sealbook-data"
      docker run --rm -v "$old":/old:ro -v sealbook-data:/data --entrypoint sh sealbook:latest -c 'cp -a /old/. /data/'
      break
    fi
  done
fi

docker rm -f sealbook >/dev/null 2>&1 || true
docker run -d --name sealbook \
  -p "127.0.0.1:${PORT}:8080" \
  -v sealbook-data:/data \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  --restart unless-stopped \
  sealbook:latest
echo "✅ Sealbook running at http://localhost:${PORT}"
