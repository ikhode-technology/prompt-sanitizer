#!/usr/bin/env bash
# Sealbook (Encrypted Team Notebook): one-command installer.
#
#   curl -fsSL https://raw.githubusercontent.com/ikhode-technology/prompt-sanitizer/main/install.sh | bash
#
# Options (environment variables):
#   PORT=9090        port on localhost (default 8080)
#   DIR=~/somewhere  where the source is kept (default ~/.sealbook)
#   BRANCH=main      git branch to install
set -euo pipefail

REPO="ikhode-technology/prompt-sanitizer"
BRANCH="${BRANCH:-main}"
PORT="${PORT:-8080}"
DIR="${DIR:-$HOME/.sealbook}"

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
docker build -t sealbook:latest "$DIR"

# 4. (Re)start the container, bound to localhost only
say "Starting container on http://localhost:$PORT"
docker rm -f prompt-sanitizer credential-vault sealbook >/dev/null 2>&1 || true
if ! docker volume inspect sealbook-data >/dev/null 2>&1; then
  for old in credential-vault-data prompt-sanitizer-data; do
    if docker volume inspect "$old" >/dev/null 2>&1; then
      say "Migrating data from $old → sealbook-data"
      docker run --rm -v "$old":/old:ro -v sealbook-data:/data --entrypoint sh sealbook:latest -c 'cp -a /old/. /data/'
      break
    fi
  done
fi
docker run -d --name sealbook \
  -p "127.0.0.1:${PORT}:8080" \
  -v sealbook-data:/data \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  --restart unless-stopped \
  sealbook:latest >/dev/null

# 5. Wait until it answers
for _ in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    printf '\n\033[1;32m✅ Sealbook is running at http://localhost:%s\033[0m\n' "$PORT"
    echo "   Update:    re-run the same install command"
    echo "   Stop:      docker stop sealbook"
    echo "   Uninstall: docker rm -f sealbook && docker volume rm sealbook-data && rm -rf \"$DIR\""
    exit 0
  fi
  sleep 1
done
fail "Container started but did not answer on port $PORT. Check: docker logs sealbook"
