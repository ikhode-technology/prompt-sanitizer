# Prompt Sanitizer

A local tool for DevOps text. Paste logs, configs or commands, and it gives back a **prompt that's safe to paste into an AI chat**.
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
docker build -t prompt-sanitizer https://github.com/ikhode-technology/prompt-sanitizer.git#main; docker rm -f prompt-sanitizer 2>$null; docker run -d --name prompt-sanitizer -p 127.0.0.1:8080:8080 -v prompt-sanitizer-data:/data --read-only --tmpfs /tmp --cap-drop ALL --restart unless-stopped prompt-sanitizer
```

Then open **http://localhost:8080**. The first build takes a few minutes; after that it starts with Docker automatically.

| Task | Command |
|---|---|
| Use another port | `curl -fsSL …/install.sh \| PORT=9090 bash` |
| Update to latest | re-run the install command (your chats and rules are kept) |
| Stop / start | `docker stop prompt-sanitizer` / `docker start prompt-sanitizer` |
| Logs | `docker logs prompt-sanitizer` |
| Uninstall | `docker rm -f prompt-sanitizer && docker volume rm prompt-sanitizer-data && rm -rf ~/.prompt-sanitizer` |

> On Linux, if you get *permission denied* from Docker, add yourself to the docker group (`sudo usermod -aG docker $USER`, then log out and in) or run the installer with `sudo bash` instead of `bash`.

## DevOps / cloud / AIOps coverage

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

Stop with `docker rm -f prompt-sanitizer`. Data is kept in the `prompt-sanitizer-data` volume.

## Privacy

- Port is bound to `127.0.0.1`, so other machines can't reach it.
- **Never saved:** your raw input and the placeholder → real value mapping. They exist only in your browser tab's memory.
- **Saved (SQLite):** the sanitized prompt, finding counts, and your Rules.
- No outbound network calls. No CDN fonts or scripts.
- Container runs as non-root with a read-only filesystem and all capabilities dropped.

## Structure

```
backend/                      FastAPI
  app/main.py                 app, middleware, SPA serving
  app/core/config.py          settings (env vars)
  app/db/                     SQLAlchemy engine/session/base
  app/models/                 Conversation, Message, Rule (ORM)
  app/schemas/                Pydantic request/response models
  app/crud/                   DB operations
  app/routers/                /api/sanitize, /api/restore, /api/conversations, /api/rules
  app/services/sanitizer.py   detection engine (also a CLI)
  tests/                      pytest
frontend/                     React + Vite + TypeScript
  src/api/client.ts           typed API client
  src/components/             PromptBar, CodeBlock, Trace, Recommendation, Section, ThemeToggle, ...
  src/views/                  Chat, Rules, Restore, Settings
install.sh                    one-command installer (curl … | bash)
run.sh                        build + run from a clone
```

API docs (Swagger) are at http://localhost:8080/docs

### Main endpoints
| Method | Path | |
|---|---|---|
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
