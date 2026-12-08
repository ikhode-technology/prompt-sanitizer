#!/usr/bin/env bash
# Build & run without docker compose.  Usage: ./run.sh [port]
set -euo pipefail
PORT="${1:-8080}"
cd "$(dirname "$0")"
docker build -t prompt-sanitizer:latest .
docker rm -f prompt-sanitizer >/dev/null 2>&1 || true
docker run -d --name prompt-sanitizer \
  -p "127.0.0.1:${PORT}:8080" \
  -v prompt-sanitizer-data:/data \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  --restart unless-stopped \
  prompt-sanitizer:latest
echo "✅ Prompt Sanitizer running at http://localhost:${PORT}"
