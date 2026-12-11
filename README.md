# Credential Vault

A self-hosted, **end-to-end encrypted** place for a team's operational knowledge: markdown runbooks, credentials, config files and any other file, organised into **projects** you can share with **viewer** or **editor** access. It also includes a **Prompt Sanitizer** that masks secrets and infra details before you paste logs into an AI chat.

- **Projects**: each holds markdown notes, credentials (username / password / URL / custom fields / notes) and uploaded files (images, PDFs, video and audio preview; text and code files editable in place).
- **Markdown**: GitHub-flavoured (tables, task lists, syntax highlighting for 20+ languages, heading anchors, code copy buttons), with a Write / Split / Preview editor, toolbar and shortcuts (`Ctrl+S`, `Ctrl+B`, `Ctrl+I`, `Ctrl+K`, list continuation).
- **Sharing with permissions**: *owner* (everything), *editor* (add / edit / delete items), *viewer* (open and copy only). Enforced by the server, and confidentiality is enforced by cryptography.
- **Prompt Sanitizer**: one tool in the vault. A note or text file can be sanitized and copied in one click.

> All names, hosts, IPs, emails, keys and passwords in this README, the samples and the tests are **fictional**. IPs come from the reserved documentation ranges (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`), `AKIAIOSFODNN7EXAMPLE` is AWS's published example key, and the tokens are made-up sequences. No real credentials are included in this repository.

## Using it

1. **Create an account.** Pick a username and a strong password (10+ characters). The password is never sent anywhere; write it down somewhere safe.
2. **Create a project**, e.g. *Production cluster*.
3. **Add content:**
   - **Note**: a markdown runbook. Use *Split* to write and preview side by side; `Ctrl+S` saves.
   - **Credential**: username, password (**Generate** makes a strong one), URL, extra fields such as API keys (toggle *secret* to hide them), and markdown notes.
   - **Upload**: or drag & drop any file (up to 50 MB). Images, PDFs, video and audio preview in place; text, code and config files can be edited; anything else can be downloaded.
4. **Share**: the owner clicks **Share**, enters a teammate's username, compares the key fingerprint with the one in the teammate's **Settings → Account**, and picks **viewer** or **editor**.
5. **Sanitize**: in a note, **Copy sanitized** copies the text with secrets masked, ready for an AI chat. The **Sanitize** page works with anything you paste.
6. **Lock**: the vault locks itself after 15 minutes idle and on reload. Use the lock icon (bottom-left) to lock it now, and the exit icon to sign out.

## Security model (zero-knowledge)

Everything is encrypted **in your browser** before it is sent. The server, the database file and backups contain only ciphertext.

| Step | Algorithm |
|---|---|
| Password → keys | **Argon2id** (64 MiB memory, 3 passes, random 16-byte salt) → 512 bits, split into a *master key* (never leaves the tab) and an *auth key* |
| Login | server stores only `scrypt(auth key)`, so the password and master key are never sent |
| Your identity | ECDH **P-256** key pair; the private key is stored encrypted with your master key |
| Project data | random **AES-256-GCM** key per project encrypts the project name, every title, note, credential and file |
| Sharing | the project key is wrapped for each member with **ECIES** (ephemeral ECDH + HKDF-SHA256 + AES-GCM) to their public key. Compare the **key fingerprint** shown in the share dialog with Settings → Account on their side |
| Sessions | random 256-bit bearer token (only its SHA-256 is stored), 12 h expiry, failed-login throttling, unknown usernames indistinguishable from real ones |
| In the browser | keys exist only in memory; **auto-lock** after inactivity (default 15 min) and on reload; strict CSP (no inline or remote scripts, no remote images) |

**There is no password reset.** If you forget your password, your data can't be recovered, by design. Removing a member stops their future access, but anything they already opened may have been copied, so rotate those credentials.

## Prompt Sanitizer

Paste logs, configs or commands, and it gives back a **prompt that's safe to paste into an AI chat**.
Credentials and infrastructure details are replaced with placeholders before anything leaves your machine.

| Input | Output |
|---|---|
| `198.51.100.24` | `198.xx.xxx.24` (or `[IP_1]`) |
| `registry.acmecloudhq.com/acmeplatformteam/ac-website:1.4.2` | `registry.acmxxxxxdhq.com/acmexxxxxxxxteam/ac-xxxxxte:1.4.2` |
| `git@gitlab.acmecloudhq.com:acmeplatformteam/ac-website.git` | `git@gitlab.acmxxxxxdhq.com:acmexxxxxxxxteam/ac-xxxxxte.git` |
| `--context do-sgp1-ac-k8s-01 -n ac-prod`, `deploy/ac-website` | `--context do-sxxx-xx-xxs-01 -n ac-xxod`, `deploy/ac-xxxxxte` |
| `jane.dev@company.com` | `jaxx.xev@coxxxny.com` |
| `DB_PASSWORD=hunter2` | `DB_PASSWORD=[SECRET_1]` |
| `postgres://admin:S3cr3t@db01.prod.internal/app` | `postgres://[USER_1]:[PASSWORD_1]@dxx1.prod.internal/app` |
| `admin:2003@mongodb`, `DB_USER=janedoe`, `User Id=sa;Password=2003`, `psql -U postgres` | usernames → `[USER_1]`, passwords (even numeric) → `[PASSWORD_1]` |
| `AKIA…`, `ghp_…`, `glpat-…`, `xox…`, `sk-…`, `dckr_pat_…`, JWT, `Bearer …` | `[AWS_ACCESS_KEY_1]`, `[GITHUB_TOKEN_1]`, … |
| `-----BEGIN … PRIVATE KEY-----` | `[PRIVATE_KEY_1]` |
| `mysql -pPw`, `--password x`, `curl -u u:p`, `docker login -p x` | password replaced |
| MAC, IPv6, AWS account IDs, random-looking keys | replaced |
| `github.com`, `kubernetes.io`, `docker.io`, `values.yaml`, `app.py` | **kept** (public / not hostnames) |
| `${GITHUB_TOKEN}`, `docker run -p 8080:80`, `127.0.0.1` | **kept** (not secrets) |

**Partial masking** keeps the start and end of names, hosts and IPs so *you* still recognise them, while the middle is hidden so an AI can't guess them. Switch to token style (`[HOST_1]`) in the Detection panel if you prefer. Secrets (passwords, tokens, keys) are always fully replaced. Once a value is masked, every other mention of it is masked too.

The same value always gets the same placeholder within one chat, so the AI can still follow which IP is which.
The **Restore answer** page puts your real values back into the AI's reply.

The UI is light by default; use the sun/moon toggle in the sidebar to switch (your choice is remembered). The design is inspired by [beautifului.dev](https://www.beautifului.dev/): numbered sections, a prompt bar, tool chips, a thinking trace, a code block with diff, a recommendation card and a filter table. Fonts are bundled, so it works fully offline.

## Quick install (one command)

The only requirement is **[Docker](https://docs.docker.com/get-docker/)** (Docker Desktop on macOS/Windows, Docker Engine on Linux), running.

**macOS / Linux / WSL:** copy, paste, enter:

```bash
curl -fsSL https://raw.githubusercontent.com/ikhode-technology/prompt-sanitizer/main/install.sh | bash
```

**Windows (PowerShell), Docker only:**

```powershell
docker build -t credential-vault https://github.com/ikhode-technology/prompt-sanitizer.git#main; docker rm -f credential-vault 2>$null; docker run -d --name credential-vault -p 127.0.0.1:8080:8080 -v credential-vault-data:/data --read-only --tmpfs /tmp --cap-drop ALL --restart unless-stopped credential-vault
```

Then open **http://localhost:8080** and **create your account** (the first account also inherits any chats and rules from an older Prompt Sanitizer install). The first build takes a few minutes; after that it starts with Docker automatically.

| Task | Command |
|---|---|
| Use another port | `curl -fsSL …/install.sh \| PORT=9090 bash` |
| Update to latest | re-run the install command (your vault, chats and rules are kept) |
| Stop / start | `docker stop credential-vault` / `docker start credential-vault` |
| Logs | `docker logs credential-vault` |
| Back up | `docker run --rm -v credential-vault-data:/data -v "$PWD":/b alpine tar czf /b/vault-backup.tgz -C /data .` (vault content stays encrypted) |
| Restore | `docker stop credential-vault && docker run --rm -v credential-vault-data:/data -v "$PWD":/b alpine sh -c 'rm -rf /data/* && tar xzf /b/vault-backup.tgz -C /data' && docker start credential-vault` |
| Uninstall | `docker rm -f credential-vault && docker volume rm credential-vault-data && rm -rf ~/.credential-vault` |

> On Linux, if you get *permission denied* from Docker, add yourself to the docker group (`sudo usermod -aG docker $USER`, then log out and in) or run the installer with `sudo bash` instead of `bash`.

### DevOps / cloud / AIOps coverage

| Area | What is hidden |
|---|---|
| CLI tables | `kubectl get …` (with or without the header, e.g. after `\| grep Running`), `helm list`, `docker ps`: NAMESPACE / NAME / NODE columns masked, hashes, READY, STATUS and AGE kept, built-ins like `kube-system` / `coredns` kept |
| Kubernetes | `kind: Secret` `data:`/`stringData:` values, `--from-literal=K=v`, kubeconfig cert/key data, clusters, namespaces, `deploy/x` refs, node names (`ip-192-x-x-34`, `gke-…`, `aks-…`) |
| AWS | access keys, account ids (ARNs, ECR, `AccountId`), ARN resource names, `s3://bucket/…`, `i-`/`vpc-`/`subnet-`/`sg-` ids, `*.amazonaws.com` endpoints |
| Azure / GCP | `/subscriptions/<guid>/resourceGroups/…` ids, tenant/client/subscription ids, `*.openai.azure.com` & other provider hosts, SAS tokens, `projects/<id>`, `--project`, `*.iam.gserviceaccount.com` |
| AIOps / logs | Prometheus/Alertmanager labels and JSON/logfmt fields (`namespace=`, `pod=`, `cluster=`, `service=`, `db_name=`, …), Sentry DSNs, Teams/Slack/Discord webhooks, Luhn-valid card numbers |
| AI platforms | OpenAI, Anthropic, OpenRouter, Hugging Face, Groq, Replicate, xAI, Perplexity, LangSmith, Pinecone keys |
| Deploy / CI | `ssh deploy@host`, `scp -l user`, `.netrc`, htpasswd/bcrypt/shadow hashes, SSH public keys, certificates, Ansible Vault blocks, Terraform Cloud / Pulumi / Doppler / Grafana / New Relic / GitLab runner tokens, `APP_KEY`, `*_KEY`, `salt`, `sig=` |

Pod and node names keep their generated hash, so `ac-website-7d9f8c-x2b4` becomes `ac-xxxxxte-7d9f8c-x2b4`.

## Run from a clone

```bash
git clone https://github.com/ikhode-technology/prompt-sanitizer.git && cd prompt-sanitizer
./run.sh            # builds and runs with plain docker → http://localhost:8080
# or, if you have the compose plugin:
docker compose up -d --build
```

Stop with `docker rm -f credential-vault`. Data is kept in the `credential-vault-data` volume (an old `prompt-sanitizer-data` volume is copied over automatically on first run).

### Settings (environment variables)

| Variable | Default | |
|---|---|---|
| `ALLOW_SIGNUP` | `true` | set `false` once your team has registered (the very first account can always be created) |
| `MAX_FILE_MB` | `50` | max upload size |
| `SESSION_HOURS` | `12` | login session lifetime |

## Sharing with your team (LAN / server)

By default the port is bound to `127.0.0.1`, so only your machine can reach it. Browsers allow WebCrypto only on `localhost` or **HTTPS**, so to let teammates in, put the vault behind TLS. For example, with [Caddy](https://caddyserver.com/) on the same host:

```bash
# Caddyfile
vault.example.internal {
    tls internal          # or a real certificate
    reverse_proxy 127.0.0.1:8080
}
```

Each teammate creates an account, then the project owner clicks **Share**, enters their username, checks the key fingerprint, and picks *viewer* or *editor*.

### Security checklist

- Keep the default `127.0.0.1` binding unless you've put HTTPS in front of it.
- After your team has signed up, set `ALLOW_SIGNUP=false`.
- Use long, unique passwords. Argon2id makes guessing slow, but a weak password is still weak.
- Back up the `credential-vault-data` volume. Backups are encrypted, but they also hold a `server.secret` and the sanitizer history, so store them privately.
- Never commit a `.env`, database file or backup to git. `.gitignore` already excludes them.

## Privacy

- **Vault:** names, titles, notes, credentials and files are stored as AES-256-GCM ciphertext only. The server sees sizes, timestamps, usernames and roles.
- **Sanitizer:** text you sanitize (including a note via *Copy sanitized*) is sent to your own server to be masked, never written to disk.
- **Sanitizer, never saved:** your raw input and the placeholder → real value mapping. They exist only in your browser tab's memory and are dropped when the vault locks.
- **Sanitizer, saved (SQLite, per user):** the sanitized prompt, finding counts, and your Rules.
- No outbound network calls. No CDN fonts or scripts. Markdown can't load remote images (blocked by CSP), so opening a note doesn't reveal anything to a third party.
- Container runs as non-root with a read-only filesystem and all capabilities dropped.

## Structure

```
backend/                      FastAPI
  app/main.py                 app, middleware, SPA serving
  app/core/config.py          settings (env vars)
  app/core/security.py        auth-key hashing, tokens, login throttle
  app/core/deps.py            current-user dependency (Bearer token)
  app/db/                     SQLAlchemy engine/session/base, upgrades old databases
  app/models/                 User, Project, Member, Resource, Conversation, Message, Rule (ORM)
  app/schemas/                Pydantic request/response models
  app/crud/                   DB operations
  app/routers/                /api/auth, /api/projects, /api/resources, /api/sanitize, /api/conversations, /api/rules
  app/services/sanitizer.py   detection engine (also a CLI)
  tests/                      pytest
frontend/                     React + Vite + TypeScript
  src/api/client.ts           typed API client
  src/lib/crypto.ts           Argon2id, AES-GCM, ECDH key wrapping (all client-side)
  src/lib/vault.ts            decrypting projects/resources
  src/lib/markdown.ts         marked + highlight.js + DOMPurify
  src/components/             Markdown editor/view, PromptBar, CodeBlock, Modal, ...
  src/views/                  Auth, Projects, Project, Resource, Share, Chat, Rules, Restore, Settings
install.sh                    one-command installer (curl … | bash)
run.sh                        build + run from a clone
```

API docs (Swagger) are at http://localhost:8080/docs

### Main endpoints
All endpoints except `/api/auth/*`, `/api/health` and `/api/templates` need `Authorization: Bearer <token>`.

| Method | Path | |
|---|---|---|
| POST | `/api/auth/prelogin` · `register` · `login` · `logout` · `password` | account (the browser sends derived keys, never the password) |
| GET | `/api/users/{username}` | public key, for sharing |
| GET/POST | `/api/projects` | list / create (encrypted name + your wrapped key) |
| PATCH/DELETE | `/api/projects/{id}` | rename / delete (owner) |
| GET/POST/PATCH/DELETE | `/api/projects/{id}/members[/{uid}]` | share, change role, remove, leave |
| GET/POST | `/api/projects/{id}/resources` | list / create note, credential, file |
| PATCH/DELETE | `/api/resources/{id}` | update encrypted meta / delete (editor) |
| GET/PUT | `/api/resources/{id}/content` | encrypted body (`X-Version` rejects stale writes with 409) |
| POST | `/api/sanitize` | stateless sanitize |
| POST | `/api/restore` | put real values back |
| GET/POST | `/api/conversations` | list / create |
| GET/PATCH/DELETE | `/api/conversations/{id}` | read / rename / delete |
| POST | `/api/conversations/{id}/messages` | sanitize and save into a chat |
| DELETE | `/api/conversations/{id}/messages/{mid}` | delete message |
| GET/POST | `/api/rules` | list / create rule (`term`, `domain`, `regex`) |
| GET/PATCH/DELETE | `/api/rules/{id}` | read / update / delete |

## Develop

```bash
# backend
cd backend && python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt pytest httpx
uvicorn app.main:app --reload --port 8080
pytest -q

# frontend (proxies /api to :8080)
cd frontend && npm install && npm run dev   # http://localhost:5173
```

## Clipboard CLI (no web UI)

```bash
# X11
xclip -o -sel clip | python3 backend/app/services/sanitizer.py --template troubleshoot | xclip -sel clip
# Wayland
wl-paste | python3 backend/app/services/sanitizer.py | wl-copy
# extra: --domain acme.com --term AcmeCorp --style token --json
```

> Detection uses patterns and can't catch everything. Check the output before you paste, and add your company names and domains on the **Rules** page.
