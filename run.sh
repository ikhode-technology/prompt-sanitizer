#!/usr/bin/env bash
# Build & run without docker compose.  Usage: ./run.sh [port]
set -euo pipefail
PORT="${1:-8080}"
cd "$(dirname "$0")"
docker build -t credential-vault:latest .

# One-time upgrade from the old "prompt-sanitizer" container/volume (keeps your chats & rules)
docker rm -f prompt-sanitizer >/dev/null 2>&1 || true
if docker volume inspect prompt-sanitizer-data >/dev/null 2>&1 && ! docker volume inspect credential-vault-data >/dev/null 2>&1; then
  echo "Migrating data from prompt-sanitizer-data → credential-vault-data"
  docker run --rm -v prompt-sanitizer-data:/old:ro -v credential-vault-data:/data --entrypoint sh credential-vault:latest -c 'cp -a /old/. /data/'
fi

docker rm -f credential-vault >/dev/null 2>&1 || true
docker run -d --name credential-vault \
  -p "127.0.0.1:${PORT}:8080" \
  -v credential-vault-data:/data \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  --restart unless-stopped \
  credential-vault:latest
echo "✅ Credential Vault running at http://localhost:${PORT}"
