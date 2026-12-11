#!/usr/bin/env bash
# Credential Vault: one-command installer.
#
#   curl -fsSL https://raw.githubusercontent.com/ikhode-technology/prompt-sanitizer/main/install.sh | bash
#
# Options (environment variables):
#   PORT=9090        port on localhost (default 8080)
#   DIR=~/somewhere  where the source is kept (default ~/.credential-vault)
#   BRANCH=main      git branch to install
set -euo pipefail

REPO="ikhode-technology/prompt-sanitizer"
BRANCH="${BRANCH:-main}"
PORT="${PORT:-8080}"
DIR="${DIR:-$HOME/.credential-vault}"

say()  { printf '\033[1;33m▸\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# 1. Docker is the only requirement
command -v docker >/dev/null 2>&1 || fail "Docker is not installed. Get it from https://docs.docker.com/get-docker/ and re-run."
docker info >/dev/null 2>&1 || fail "Docker is installed but not running (or needs sudo). Start Docker Desktop / 'sudo systemctl start docker', or add yourself to the docker group."

# 2. Get (or update) the source
if command -v git >/dev/null 2>&1; then
  if [ -d "$DIR/.git" ]; then
    say "Updating source in $DIR"
    git -C "$DIR" fetch --depth 1 origin "$BRANCH" && git -C "$DIR" reset --hard "origin/$BRANCH"
  else
    say "Downloading source to $DIR"
    rm -rf "$DIR"
    git clone --depth 1 --branch "$BRANCH" "https://github.com/$REPO.git" "$DIR"
  fi
else
  say "Downloading source archive to $DIR (git not found)"
  rm -rf "$DIR" && mkdir -p "$DIR"
  curl -fsSL "https://github.com/$REPO/archive/refs/heads/$BRANCH.tar.gz" | tar -xz -C "$DIR" --strip-components=1
fi

# 3. Build the image (first build takes a few minutes)
say "Building Docker image"
docker build -t credential-vault:latest "$DIR"

# 4. (Re)start the container, bound to localhost only
say "Starting container on http://localhost:$PORT"
docker rm -f prompt-sanitizer credential-vault >/dev/null 2>&1 || true
if docker volume inspect prompt-sanitizer-data >/dev/null 2>&1 && ! docker volume inspect credential-vault-data >/dev/null 2>&1; then
  say "Migrating data from the old prompt-sanitizer volume"
  docker run --rm -v prompt-sanitizer-data:/old:ro -v credential-vault-data:/data --entrypoint sh credential-vault:latest -c 'cp -a /old/. /data/'
fi
docker run -d --name credential-vault \
  -p "127.0.0.1:${PORT}:8080" \
  -v credential-vault-data:/data \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  --restart unless-stopped \
  credential-vault:latest >/dev/null

# 5. Wait until it answers
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    printf '\n\033[1;32m✅ Credential Vault is running at http://localhost:%s\033[0m\n' "$PORT"
    echo "   Update:    re-run the same install command"
    echo "   Stop:      docker stop credential-vault"
    echo "   Uninstall: docker rm -f credential-vault && docker volume rm credential-vault-data && rm -rf \"$DIR\""
    exit 0
  fi
  sleep 1
done
fail "Container started but did not answer on port $PORT. Check: docker logs credential-vault"
