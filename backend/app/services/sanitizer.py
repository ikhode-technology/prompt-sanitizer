"""
Offline secret / infrastructure-detail scrubber for DevOps prompts.

Every sensitive value is swapped for a stable placeholder (same input -> same
placeholder), so the AI can still reason about "IP_1 talks to IP_2", and the
mapping can be used locally to restore the AI's answer afterwards.

Usable as a library, or as a CLI:
    xclip -o -selection clipboard | python3 sanitizer.py | xclip -selection clipboard
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from collections import Counter
from typing import Callable

try:  # package import (FastAPI) or script import (CLI)
    from . import masking as mk
except ImportError:  # pragma: no cover
    import masking as mk  # type: ignore

PLACEHOLDER_RE = re.compile(r"^\[[A-Z0-9_]+_\d+\]$")
_PH_SPAN = re.compile(r"\[[A-Z0-9_]+_\d+\]")

DEFAULT_OPTIONS = {
    "ip_mode": "partial",        # partial -> 198.xx.xxx.24 | token -> [IP_1]
    "mask_style": "partial",     # hosts/names: partial -> acmxxxxxdhq.com | token -> [HOST_1]
    "projects": True,            # repo / image / cluster / namespace names
    "keep_loopback": True,       # keep 127.0.0.1, 0.0.0.0, 255.255.255.0 ...
    "ips": True,
    "macs": True,
    "emails": True,
    "hosts": True,               # *.internal, *.local, *.corp, ... + custom domains
    "entropy": True,             # long random-looking strings
    "custom_domains": [],        # e.g. ["acme.com", "acme.io"]
    "custom_terms": [],          # e.g. ["AcmeCorp", "project-falcon", "john.doe"]
    "custom_regex": [],          # [{"label": "TICKET", "pattern": r"JIRA-\d+"}]
    "known_mapping": [],         # [{"placeholder": "[SECRET_1]", "original": "..."}]
}

HARMLESS_IPS = {"0.0.0.0", "127.0.0.1", "255.255.255.255", "255.255.255.0",
                "255.255.0.0", "255.0.0.0", "8.8.8.8", "8.8.4.4", "1.1.1.1", "1.0.0.1"}

# Built into every cluster: reveal nothing, so they stay readable. Add-ons you chose to install
# (cert-manager, ingress-nginx, argocd, ...) DO describe your stack and are masked.
GENERIC_NAMES = {"default", "kube-system", "kube-public", "kube-node-lease",
                 "monitoring", "logging", "minikube", "kind-kind", "docker-desktop",
                 "local", "localhost", "production", "staging", "development", "test", "dev", "prod"}

HARMLESS_VALUES = {"", "true", "false", "null", "none", "nil", "yes", "no", "on", "off",
                   "|", ">", "|-", ">-", "bearer", "basic", "required", "optional",
                   "string", "secret", "password", "changeme?", "***", "xxx", "<redacted>",
                   "redacted", "[redacted]", "-", "[]", "{}"}


# Default account names: hidden where they are used as a login, but not every time the word appears.
COMMON_USERS = {"admin", "administrator", "root", "postgres", "mongo", "mongodb", "mysql", "redis", "guest",
                "user", "test", "sa", "elastic", "kibana", "default", "ubuntu", "ec2-user", "centos", "git",
                "oracle", "system", "rabbitmq", "minio", "grafana", "jenkins", "docker"}


class Scrubber:
    def __init__(self, options: dict | None = None):
        self.opt = {**DEFAULT_OPTIONS, **(options or {})}
        self.forward: dict[str, str] = {}   # original -> placeholder
        self.reverse: dict[str, str] = {}   # placeholder -> original
        self.counters: Counter = Counter()
        self.findings: Counter = Counter()
        self.kind_of: dict[str, str] = {}
        # Seed with placeholders from earlier turns of the same conversation so the
        # same secret always maps to the same placeholder.
        for item in self.opt.get("known_mapping") or []:
            ph, orig, known_kind = item.get("placeholder"), item.get("original"), item.get("kind")
            if not ph or not orig:
                continue
            self.forward[orig] = ph
            self.reverse[ph] = orig
            km = re.match(r"^\[([A-Z0-9_]+)_\d+\]$", ph)
            self.kind_of[orig] = known_kind or (km.group(1) if km else "IP" if re.match(r"^\d+\.x+\.x+\.\d+$", ph)
                                  else "EMAIL" if "@" in ph else "HOST" if "." in ph else "PATH")
            m = re.match(r"^\[([A-Z0-9_]+)_(\d+)\]$", ph)
            if m:
                self.counters[m.group(1)] = max(self.counters[m.group(1)], int(m.group(2)))

    # ------------------------------------------------------------------ helpers
    def ph(self, kind: str, original: str, preferred: str | None = None) -> str:
        """Return a stable placeholder for `original`."""
        self.findings[kind] += 1
        if original in self.forward:
            return self.forward[original]
        if preferred is None or preferred in self.reverse:
            self.counters[kind] += 1
            preferred = f"[{kind}_{self.counters[kind]}]"
        self.forward[original] = preferred
        self.reverse[preferred] = original
        self.kind_of[original] = kind
        return preferred

    def mask(self, kind: str, original: str, masked: str) -> str:
        """Partial (owner-readable) mask, or a [KIND_n] token depending on mask_style."""
        if self.opt.get("mask_style") == "token":
            return self.ph(kind, original)
        if masked == original:       # too short to mask meaningfully
            return original
        return self.ph(kind, original, masked)

    @staticmethod
    def _skip_value(v: str, strict: bool = False) -> bool:
        """True when `v` is not a real value (empty, placeholder, template ref).
        strict=True is for places that are certainly credentials (password=, user:pass@):
        there short numbers like 2003 or 1234 ARE secrets and must be hidden."""
        s = v.strip()
        if s.lower() in HARMLESS_VALUES or PLACEHOLDER_RE.match(s):
            return True
        if re.fullmatch(r"[a-z][\w+.-]*:/*|[\W_]+", s, re.I):
            return True  # bare URL scheme left after an inner value was hidden, or only punctuation
        if re.fullmatch(r"\$\{?[\w.:-]+\}?|\{\{.*\}\}|%\(?\w+\)?s?|<[\w\s-]+>|\$\([^)]*\)", s):
            return True  # env/template references, not real secrets
        if not strict and re.fullmatch(r"\d{1,5}", s):
            return True  # e.g. max_tokens: 4096
        return False

    def user(self, name: str) -> str:
        """Usernames are always fully replaced: [USER_1]."""
        s = name.strip()
        if len(s) < 2 or s[0] in "${<%" or self._skip_value(s):
            return name
        return self.ph("USER", name)

    # ------------------------------------------------------------------ rules
    def _rules(self) -> list[tuple[re.Pattern, Callable[[re.Match], str]]]:
        o = self.opt
        R: list[tuple[re.Pattern, Callable[[re.Match], str]]] = []

        def whole(kind):
            return lambda m: self.ph(kind, m.group(0))

        def group(kind, g, *, check=True, strict=False):
            def fn(m):
                val = m.group(g)
                if val is None or (check and self._skip_value(val, strict)):
                    return m.group(0)
                s, e = m.span(g)
                base = m.start(0)
                full = m.group(0)
                return full[: s - base] + self.ph(kind, val) + full[e - base:]
            return fn

        # --- private keys / certificates bodies
        R.append((re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?"
                             r"-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----"), whole("PRIVATE_KEY")))

        R.append((re.compile(r"-----BEGIN (?:CERTIFICATE|CERTIFICATE REQUEST|PGP MESSAGE|OPENSSH PUBLIC KEY)-----"
                             r"[\s\S]*?-----END [A-Z ]+-----"), whole("CERTIFICATE")))
        R.append((re.compile(r"\$ANSIBLE_VAULT;[\d.]+;\w+(?:;[\w-]+)?(?:\s*\n\s*[0-9a-f]{20,})+"),
                  whole("ANSIBLE_VAULT")))
        R.append((re.compile(r"\b(?:ssh-(?:rsa|ed25519|dss)|ecdsa-sha2-nistp\d+|sk-ssh-ed25519@openssh\.com)\s+"
                             r"(AAAA[0-9A-Za-z+/]{40,}={0,3})"), group("SSH_KEY", 1, check=False)))

        # --- Kubernetes Secret manifests: every value under data:/stringData: is secret
        def k8s_secret_fn(m: re.Match) -> str:
            doc = m.group(0)
            out, in_data, data_indent = [], False, 0
            for line in doc.split("\n"):
                hm = re.match(r"^(\s*)(data|stringData)\s*:\s*$", line)
                if hm:
                    in_data, data_indent = True, len(hm.group(1))
                    out.append(line)
                    continue
                if in_data:
                    km = re.match(r"^(\s*)([\w.-]+\s*:\s*)([\"']?)(.+?)\3\s*$", line)
                    if line.strip() and len(line) - len(line.lstrip()) <= data_indent:
                        in_data = False
                    elif km and not self._skip_value(km.group(4), strict=True) and km.group(4) not in "|>":
                        line = km.group(1) + km.group(2) + km.group(3) + self.ph("SECRET", km.group(4)) + km.group(3)
                out.append(line)
            return "\n".join(out)
        R.append((re.compile(r"(?ms)^(?:(?!^---[ \t]*$).)*?^kind:[ \t]*Secret\b(?:(?!^---[ \t]*$).)*"), k8s_secret_fn))

        # --- user-defined regex rules (from the Rules page)
        for rule in o.get("custom_regex") or []:
            try:
                pat = re.compile(rule["pattern"])
            except (re.error, KeyError, TypeError):
                continue
            kind = re.sub(r"[^A-Z0-9_]", "_", str(rule.get("label") or "CUSTOM").upper())[:24] or "CUSTOM"
            # pattern with a capture group -> hide only group 1, otherwise hide the whole match
            R.append((pat, group(kind, 1, check=False) if pat.groups else whole(kind)))

        # --- well-known token formats
        token_rules = [
            ("JWT", r"\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}"),
            ("ANTHROPIC_KEY", r"\bsk-ant-[A-Za-z0-9_-]{20,}"),
            ("OPENROUTER_KEY", r"\bsk-or-v1-[A-Za-z0-9]{32,}"),
            ("OPENAI_KEY", r"\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}"),
            ("AWS_ACCESS_KEY", r"\b(?:AKIA|ASIA|AGPA|AIDA|AROA|ANPA|ANVA|AIPA)[A-Z0-9]{16}\b"),
            ("GITHUB_TOKEN", r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b"),
            ("GITLAB_TOKEN", r"\bgl(?:pat|ptt|dt|rt|cbt|oas|ft|imt|soat|agent)-[A-Za-z0-9_-]{20,}|\bGR1348941[A-Za-z0-9_-]{20,}"),
            ("SLACK_TOKEN", r"\bxox[abposr]-[A-Za-z0-9-]{10,}"),
            ("SLACK_WEBHOOK", r"https://hooks\.slack\.com/services/[A-Za-z0-9/_-]+"),
            ("DISCORD_WEBHOOK", r"https://(?:ptb\.|canary\.)?discord(?:app)?\.com/api/webhooks/[\w/-]+"),
            ("STRIPE_KEY", r"\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}"),
            ("GOOGLE_API_KEY", r"\bAIza[0-9A-Za-z_-]{35}"),
            ("NPM_TOKEN", r"\bnpm_[A-Za-z0-9]{36}\b"),
            ("DOCKER_TOKEN", r"\bdckr_pat_[A-Za-z0-9_-]{20,}"),
            ("VAULT_TOKEN", r"\bhv[sbr]\.[A-Za-z0-9_-]{20,}"),
            ("DO_TOKEN", r"\bdo[pro]_v1_[a-f0-9]{64}\b"),
            ("TELEGRAM_TOKEN", r"\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b"),
            ("SENDGRID_KEY", r"\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b"),
            # --- AI / LLM platforms
            ("HF_TOKEN", r"\bhf_[A-Za-z0-9]{30,}"),
            ("GROQ_KEY", r"\bgsk_[A-Za-z0-9]{40,}"),
            ("REPLICATE_TOKEN", r"\br8_[A-Za-z0-9]{30,}"),
            ("XAI_KEY", r"\bxai-[A-Za-z0-9]{60,}"),
            ("PERPLEXITY_KEY", r"\bpplx-[A-Za-z0-9]{40,}"),
            ("LANGSMITH_KEY", r"\blsv2_(?:pt|sk)_[a-f0-9]{32}_[a-f0-9]{8,}"),
            ("PINECONE_KEY", r"\bpcsk_[A-Za-z0-9_]{40,}"),
            # --- cloud / deployment platforms
            ("GOOGLE_OAUTH", r"\bGOCSPX-[A-Za-z0-9_-]{20,}|\bya29\.[0-9A-Za-z_-]{20,}"),
            ("AZURE_SAS", r"\bsv=\d{4}-\d\d-\d\d&[^\s\"'<>]*sig=[A-Za-z0-9%+/=]{20,}"),
            ("TFC_TOKEN", r"\b[A-Za-z0-9]{14}\.atlasv1\.[A-Za-z0-9_-]{60,}"),
            ("PULUMI_TOKEN", r"\bpul-[a-f0-9]{40}\b"),
            ("DOPPLER_TOKEN", r"\bdp\.(?:pt|st|sa|ct|scim|audit)\.[A-Za-z0-9]{40,}"),
            ("CLOUDFLARE_KEY", r"\bv1\.0-[a-f0-9]{24}-[a-f0-9]{100,}"),
            ("ATLASSIAN_TOKEN", r"\bATATT3[A-Za-z0-9_=-]{100,}"),
            ("NEWRELIC_KEY", r"\bNR(?:AK|II|JS)-[A-Za-z0-9]{20,}"),
            ("GRAFANA_TOKEN", r"\bgl(?:sa|c)_[A-Za-z0-9_+/=-]{30,}"),
            ("SHOPIFY_TOKEN", r"\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}\b"),
            ("TWILIO_KEY", r"\b(?:AC|SK)[a-f0-9]{32}\b"),
            ("MAILGUN_KEY", r"\bkey-[a-f0-9]{32}\b"),
            ("SENTRY_TOKEN", r"\bsntry[su]_[A-Za-z0-9_+/=]{30,}"),
            ("TEAMS_WEBHOOK", r"https://[\w.-]*webhook\.office\.com/webhook\w*/[^\s\"'<>]+"),
            ("PASSWORD_HASH", r"\$(?:2[abyx]|apr1|1|5|6|y|argon2(?:id?|d))\$[^\s:\"'`]{20,}"),
        ]
        for kind, pat in token_rules:
            R.append((re.compile(pat), whole(kind)))

        # --- Authorization: Bearer xxx / Basic xxx
        R.append((re.compile(r"(?i)\b(?:Bearer|Basic)\s+([A-Za-z0-9._~+/=-]{8,})"), group("AUTH_TOKEN", 1)))

        def creds(user_g: int, pass_g: int):
            """Replace user and password groups of one match (password first, so user==password
            still ends up fully hidden)."""
            def fn(m: re.Match) -> str:
                full, base = m.group(0), m.start(0)
                user, pw = m.group(user_g), m.group(pass_g)
                new_pw = pw if (not pw or self._skip_value(pw, strict=True)) else self.ph("PASSWORD", pw)
                new_user = self.user(user) if user else user
                (us, ue), (ps, pe) = m.span(user_g), m.span(pass_g)
                if not user:
                    us = ue = ps                       # empty user: nothing to replace
                return (full[: us - base] + (new_user or "") + full[ue - base: ps - base] + new_pw +
                        full[pe - base:])
            return fn

        # --- ~/.netrc: machine host login user password pw
        R.append((re.compile(r"\bmachine\s+\S+\s+login\s+(\S+)\s+password\s+(\S+)"), creds(1, 2)))
        # --- kubectl create secret ... --from-literal=KEY=value / helm --set-string
        R.append((re.compile(r"--from-literal[= ][\w.-]+=([\"']?)([^\s\"']+)\1"), group("SECRET", 2, strict=True)))
        # --- ssh / scp / rsync logins: deploy@host, -l deploy
        def ssh_user(m: re.Match) -> str:
            g = 1 if m.group(1) else 2
            u = m.group(g)
            if u.lower() in COMMON_USERS:
                return m.group(0)
            return m.group(0)[: m.start(g) - m.start(0)] + self.user(u) + m.group(0)[m.end(g) - m.start(0):]
        R.append((re.compile(r"\b(?:ssh|scp|sftp|rsync|ssh-copy-id|mosh)\b[^\n|;&]*?\s(?:-l\s+([a-z_][\w.-]{1,31})|"
                             r"([a-z_][\w.-]{1,31})@(?=[\w.-]))"), ssh_user))

        # --- CLI flags
        R.append((re.compile(r"(?i)(?<![\w-])--?(?:password|passwd|pass|token|secret|api-?key|auth-token|"
                             r"access-key|secret-key|client-secret)(?:\s+|=)([\"']?)([^\s\"']+)\1"),
                  group("PASSWORD", 2, strict=True)))
        R.append((re.compile(r"\b(?:mysql|mysqldump|mysqladmin|mariadb)\b[^\n]*?\s-p([^\s-][^\s]*)"),
                  group("PASSWORD", 1, strict=True)))
        R.append((re.compile(r"\b(?:mongo|mongosh|mongodump|mongorestore|mongoexport|mongoimport|mongostat|"
                             r"mongotop|sqlcmd|bcp|influx|cqlsh)\b[^\n|;&]*?\s-[pP]\s+([\"']?)([^\s\"']+)\1"),
                  group("PASSWORD", 2, strict=True)))
        R.append((re.compile(r"\bredis-cli\b[^\n|;&]*?\s-a\s+([\"']?)([^\s\"']+)\1"),
                  group("PASSWORD", 2, strict=True)))
        R.append((re.compile(r"\bsshpass\s+-p\s*([\"']?)([^\s\"']+)\1"), group("PASSWORD", 2, strict=True)))
        R.append((re.compile(r"\b(?:docker|podman|nerdctl|buildah)\s+login\b[^\n]*?\s-p\s+([\"']?)([^\s\"']+)\1"),
                  group("PASSWORD", 2, strict=True)))
        # curl -u user:pass
        R.append((re.compile(r"(?:\s|^)(?:-u|--user)\s+[\"']?([^\s:\"']+):([^\s\"']+?)[\"']?(?=\s|$)"),
                  creds(1, 2)))
        # usernames given to DB / registry CLIs: mysql -u root, psql -U postgres, mongosh --username admin
        R.append((re.compile(r"\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump|psql|pg_dump|pg_dumpall|"
                             r"pg_restore|pg_basebackup|createdb|dropdb|createuser|mongo|mongosh|mongodump|"
                             r"mongorestore|mongoexport|mongoimport|redis-cli|sqlcmd|bcp|clickhouse-client|"
                             r"influx|cqlsh|(?:docker|podman|nerdctl|buildah|helm\s+registry)\s+login)\b"
                             r"[^\n|;&]*?\s(?:-u\s*|-U\s*|--user(?:name)?(?:\s+|=))([\"']?)([^\s:\"'-][^\s:\"']*)\1"
                             r"(?=\s|$)"),
                  lambda m: m.group(0)[: m.start(2) - m.start(0)] + self.user(m.group(2)) +
                  m.group(0)[m.end(2) - m.start(0):]))


        # --- credentials inside URLs / connection strings: scheme://user:pass@host
        R.append((re.compile(r"(?i)\b[a-z][a-z0-9+.-]*://([^\s:/@\"']*):([^\s/\"']*?)@"
                             r"(?=[^@\s/]*(?:[/:?\s\"',;)]|$))"), creds(1, 2)))

        # --- Sentry-style DSNs: https://<public_key>@o123.ingest.sentry.io/456
        R.append((re.compile(r"(?i)\bhttps?://([a-f0-9]{32})(?::[a-f0-9]{32})?@"), group("DSN_KEY", 1, check=False)))

        # --- credentials without a scheme: admin:2003@mongodb, root:pw@192.0.2.50:3306
        not_user = {"from", "to", "cc", "bcc", "mailto", "email", "e-mail", "author", "contact", "reply-to",
                    "sender", "by", "signed-off-by", "co-authored-by"}

        def bare_creds(m: re.Match) -> str:
            if m.group(1).lower() in not_user or re.match(r"(?i)sha\d+$", m.group(3)):
                return m.group(0)                   # "From:a@b.com", image:tag@sha256:...
            return creds(1, 2)(m)
        R.append((re.compile(r"(?<![\w/:.@%+-])([A-Za-z_][\w.%+-]{0,63}):([^\s:/@\"'`]{1,128})@"
                             r"([A-Za-z0-9][\w.-]*)(?=[:/\s\"'?,;)]|$)"), bare_creds))

        # --- key = value / key: value (env, yaml, json, ini, connection strings)
        kw = (r"password|passwd|passphrase|pwd|pass\b|pw\b|secret|token|api[_-]?key|apikey|access[_-]?key|"
              r"private[_-]?key|client[_-]?secret|credentials?|accountkey|sharedaccesskey|"
              r"key[_-]data|signing[_-]?key|encryption[_-]?key|master[_-]?key|webhook[_-]?url|"
              r"dsn|connection[_-]?string|session[_-]?id|cookie|app[_-]?key|(?<![a-z])auth(?![a-z])|"
              r"(?<=[_.-])key(?![\w-])|salt|hmac|routing[_-]?key|integration[_-]?key|service[_-]?key|"
              r"license[_-]?key|x-amz-signature|x-amz-credential|x-amz-security-token|(?<![a-z])sig(?![a-z])|"
              r"bot[_-]?token|refresh[_-]?token|certificate[_-]?(?:authority[_-]?)?data")
        kv = re.compile(
            r"(?im)([\"']?\b[\w.-]*?(?:" + kw + r")[\w.-]*[\"']?\s*(?::=|=>|=|:)\s*)"
            r"(?:\"([^\"\n]*)\"|'([^'\n]*)'|(\$\{[^}\s]*\}|[^\s,;}{\"'#&]+))")

        def kv_fn(m: re.Match) -> str:
            # a key that is clearly a password: even "2003" is a secret
            strict = bool(re.search(r"(?i)pass|pwd|secret|(?<![a-z])pw(?![a-z])", m.group(1)))
            for g in (2, 3, 4):
                if m.group(g) is not None:
                    return group("SECRET", g, strict=strict)(m)
            return m.group(0)
        R.append((kv, kv_fn))

        # --- usernames: DB_USER=admin, "username": "admin", User Id=sa, ?user=admin, POSTGRES_USER: x
        user_kv = re.compile(
            r"(?im)([\"']?\b[\w.-]*?(?:user[ _-]?id|user[_-]?name|user|login|uid)[\"']?[ \t]*(?::=|=>|=|:)[ \t]*)"
            r"(?:\"([^\"\n]*)\"|'([^'\n]*)'|([^\s,;}{\"'#&]+))")

        def user_kv_fn(m: re.Match) -> str:
            for g in (2, 3, 4):
                val = m.group(g)
                if val is not None:
                    s, e = m.span(g)
                    b = m.start(0)
                    return m.group(0)[: s - b] + self.user(val) + m.group(0)[e - b:]
            return m.group(0)
        R.append((user_kv, user_kv_fn))

        # --- AWS account ids
        R.append((re.compile(r"\b(\d{12})\.dkr\.ecr\."), group("AWS_ACCOUNT", 1, check=False)))
        R.append((re.compile(r"(?i)[\"']?\b(?:aws[_-]?)?(?:account(?:[_-]?id)?|owner[_-]?id)[\"']?\s*[:=]\s*[\"']?(\d{12})\b"),
                  group("AWS_ACCOUNT", 1, check=False)))
        R.append((re.compile(r"(?<![\d-])(\d{4}-\d{4}-\d{4})(?![\d-])(?=.{0,40}(?i:account))|"
                             r"(?i:account)[^\n]{0,40}?(?<![\d-])(\d{4}-\d{4}-\d{4})(?![\d-])"),
                  lambda m: m.group(0).replace(m.group(1) or m.group(2), self.ph("AWS_ACCOUNT", m.group(1) or m.group(2)))))

        domains = [d.strip().lstrip(".").lower() for d in o.get("custom_domains") or [] if d and d.strip()]
        label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
        host_pat = r"(?:" + label + r"\.)+[a-z][a-z0-9-]{0,23}"

        def mask_path(path: str, limit: int | None = None) -> str:
            """Mask each non-generic /segment of a URL or repo path."""
            out, done = [], 0
            for seg in path.split("/"):
                if limit is not None and done >= limit or mk.keep_segment(seg) or PLACEHOLDER_RE.match(seg):
                    out.append(seg)
                    continue
                out.append(self.mask("PATH", seg, mk.mask_segment(seg)))
                done += 1
            return "/".join(out)

        def mask_host_str(host: str) -> str | None:
            """Masked host, or None when it is public / not really a hostname."""
            hl = host.lower()
            if not o["hosts"] or not mk.looks_like_host(hl, domains):
                return None
            if mk.is_public(hl) and not any(hl == d or hl.endswith("." + d) for d in domains):
                return None
            return self.mask("HOST", host, mk.mask_host(host))

        # --- custom terms (company / project / usernames)
        terms = [t.strip() for t in o.get("custom_terms") or [] if t and t.strip()]
        if terms:
            terms.sort(key=len, reverse=True)
            R.append((re.compile(r"(?i)(?<![\w])(?:" + "|".join(map(re.escape, terms)) + r")(?![\w])"),
                      lambda m: self.mask("NAME", m.group(0), mk.mask_middle(m.group(0)))))

        if o["projects"]:
            def name_mask(kind: str, val: str) -> str:
                if not val or self._skip_value(val) or mk.keep_segment(val) or val.lower() in GENERIC_NAMES:
                    return val
                masked = mk.mask_workload(val) if kind in ("RESOURCE", "NODE") else mk.mask_middle(val)
                return self.mask(kind, val, masked)

            # --- ARNs: arn:aws:eks:ap-southeast-1:123456789012:cluster/ac-prod
            def arn_fn(m: re.Match) -> str:
                acct, res = m.group(1), m.group(2)
                head = m.group(0)[: m.start(1) - m.start(0)] if acct else m.group(0)[: m.start(2) - m.start(0)]
                parts = re.split(r"([/:])", res)
                if len(parts) > 1 and parts[0].lower() in mk.ARN_RESOURCE_TYPES:
                    first, rest = parts[:2], parts[2:]
                else:
                    first, rest = [], parts
                rest = [p if p in "/:" or p == "*" else name_mask("CLOUD_RES", p) for p in rest]
                mid = m.group(0)[m.end(1) - m.start(0): m.start(2) - m.start(0)] if acct else ""
                return head + (self.ph("AWS_ACCOUNT", acct) if acct else "") + mid + "".join(first + rest)
            R.append((re.compile(r"\barn:aws[\w-]*:[\w-]*:[\w-]*:(\d{12})?:([^\s\"',;)\]}]+)"), arn_fn))

            # --- object storage: s3://bucket/path, gs://bucket, wasbs://container@account...
            def bucket_fn(m: re.Match) -> str:
                path = m.group(3) or ""
                segs = [s_ if mk.keep_segment(s_) else self.mask("PATH", s_, mk.mask_segment(s_)) for s_ in path.split("/")]
                return m.group(1) + name_mask("BUCKET", m.group(2)) + "/".join(segs)
            R.append((re.compile(r"\b((?:s3a?|gs|az|abfss?|wasbs?|oss|r2|minio)://)([a-z0-9][\w.-]{1,62})((?:/[\w.~%+=-]*)*)"),
                      bucket_fn))

            # --- Azure resource ids: /subscriptions/<guid>/resourceGroups/<rg>/providers/.../<name>
            def azure_fn(m: re.Match) -> str:
                parts = m.group(0).split("/")      # ['', 'subscriptions', guid, 'resourceGroups', rg, 'providers', ns, type, name, ...]
                out = parts[:]
                after_prov = None
                for i, p_ in enumerate(parts):
                    prev = parts[i - 1].lower() if i else ""
                    if prev in ("subscriptions", "tenants", "managementgroups"):
                        out[i] = self.ph("CLOUD_ID", p_) if re.fullmatch(r"[0-9a-fA-F-]{36}", p_) else name_mask("CLOUD_RES", p_)
                    elif prev == "resourcegroups":
                        out[i] = name_mask("CLOUD_RES", p_)
                    elif p_.lower() == "providers":
                        after_prov = i + 1          # namespace index; then type/name pairs
                    elif after_prov is not None and i > after_prov and (i - after_prov) % 2 == 0:
                        out[i] = name_mask("CLOUD_RES", p_)
                return "/".join(out)
            R.append((re.compile(r"(?i)/subscriptions/[0-9a-f-]{36}(?:/[\w.()-]+)*"), azure_fn))

            # --- GCP: projects/<id>/..., --project my-proj, gcloud config set project x
            R.append((re.compile(r"(?i)(?:\bprojects/|--project(?:=|\s+)|\bset\s+project\s+|\bproject[_-]?id[\"']?\s*[:=]\s*[\"']?)"
                                 r"([a-z][a-z0-9-]{4,28}[a-z0-9])"), lambda m: m.group(0)[: m.start(1) - m.start(0)] +
                      name_mask("CLOUD_PROJECT", m.group(1))))

            # --- cloud identifiers: tenant/subscription/client ids (GUIDs) and AWS resource ids
            R.append((re.compile(r"(?i)[\"']?\b[\w-]*(?:tenant|subscription|client|app(?:lication)?|object|principal|"
                                 r"directory|workspace|account|customer|org(?:anization)?)[_ -]?id[\"']?\s*[:=]\s*[\"']?"
                                 r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"),
                      group("CLOUD_ID", 1, check=False)))
            R.append((re.compile(r"\b(?:i|vpc|subnet|sg|ami|vol|eni|igw|nat|rtb|snap|eipalloc|eipassoc|acl|tgw|tgw-attach|"
                                 r"vpce|pcx|lt|cgw|vgw|dopt|elb|fs|fsmp|ocid1\.[a-z]+\.oc1\.[\w-]*)-[0-9a-f]{8}(?:[0-9a-f]{9})?\b"),
                      lambda m: self.mask("CLOUD_ID", m.group(0), mk.mask_cloud_id(m.group(0)))))

            # --- node names that embed an IP: ip-192-0-2-34(.ec2.internal)
            def ipnode_fn(m: re.Match) -> str:
                a, b, c, d = m.group(1), m.group(2), m.group(3), m.group(4)
                if o["ip_mode"] != "partial":
                    return self.ph("HOST", m.group(0))
                return self.ph("HOST", m.group(0), f"ip-{a}-{'x' * len(b)}-{'x' * len(c)}-{d}")
            if o["ips"]:
                R.append((re.compile(r"\bip-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})\b"), ipnode_fn))
            R.append((re.compile(r"\b(gke-[a-z0-9][a-z0-9-]{8,}[a-z0-9]|aks-[a-z0-9]+-\d{6,}-vmss\w*)\b"),
                      lambda m: self.mask("NODE", m.group(1), m.group(1)[:4] + mk.mask_workload(m.group(1)[4:]))))

            # --- observability / AIOps labels: {namespace="ac-prod", pod="ac-web-7d9f", cluster="..."}
            #     and JSON / logfmt fields: "pod_name": "...", service=checkout
            label_keys = (r"namespace|kubernetes_namespace|k8s_namespace|namespace_name|exported_namespace|"
                          r"cluster|cluster_name|k8s_cluster|cluster_id|pod|pod_name|kubernetes_pod_name|k8s_pod|"
                          r"container|container_name|deployment|deployment_name|statefulset|daemonset|replicaset|"
                          r"service|service_name|svc|app|app_name|application|release|helm_release|job_name|"
                          r"workload|owner_name|node|node_name|nodename|kubernetes_node|hostname|host_name|"
                          r"project|project_name|environment_name|repo|repository|image_name|db_name|dbname|"
                          r"database|database_name|bucket|bucket_name|resource_group|resource_group_name|"
                          r"queue|queue_name|topic|topic_name|stream|index_name|tenant|team|owner")
            label_kinds = {"namespace": "NAMESPACE", "cluster": "CLUSTER", "node": "NODE", "host": "HOST",
                           "bucket": "BUCKET", "db": "DB", "database": "DB"}

            def label_fn(m: re.Match) -> str:
                key = m.group(1).lower()
                val = m.group(2) or m.group(3) or m.group(4)
                if val is None or "://" in val or re.fullmatch(r"[\d.:]+", val) or len(val) < 3 or \
                        val.lower() in mk.GENERIC or val.lower() in COMMON_USERS or val.lower() in mk.WELL_KNOWN_IMAGE_ORGS:
                    return m.group(0)
                if mk.looks_like_host(val, domains) or "." in val:
                    return m.group(0)      # hostnames are left to the host rule
                kind = next((k for frag, k in label_kinds.items() if frag in key), "RESOURCE")
                g = 2 if m.group(2) is not None else 3 if m.group(3) is not None else 4
                s0, e0 = m.span(g)
                b = m.start(0)
                return m.group(0)[: s0 - b] + name_mask(kind, val) + m.group(0)[e0 - b:]
            R.append((re.compile(r"(?i)(?<![\w.-])[\"']?(" + label_keys + r")[\"']?[ \t]*(?:=~?|!=|:)[ \t]*"
                                 r"(?:\"([^\"\n]{1,120})\"|'([^'\n]{1,120})'|([A-Za-z0-9][\w.-]{1,120}))(?=[\s,;}\])]|$)"),
                      label_fn))

        # --- git over ssh: git@gitlab.company.com:group/repo.git
        def git_fn(m: re.Match) -> str:
            user, host, path = m.group(1), m.group(2), m.group(3)
            new_host = mask_host_str(host)
            if new_host is None and not mk.is_code_host(host):
                return m.group(0)
            return f"{user}@{new_host or host}:{mask_path(path) if o['projects'] else path}"
        R.append((re.compile(r"(?i)\b([\w.-]+)@(" + host_pat + r"):([\w.~-]+(?:/[\w.~-]+)*)"), git_fn))

        # --- emails: john.doe@company.com -> jxxxxxoe@comxxxny.com
        if o["emails"]:
            def email_fn(m: re.Match) -> str:
                local, domain = m.group(1), m.group(2)
                if m.string.startswith(":", m.end()):
                    return m.group(0)       # git@github.com:org/repo is ssh, not an email
                dom = domain if mk.is_public(domain) else mk.mask_host(domain)
                return self.mask("EMAIL", m.group(0), f"{mk.mask_middle(local)}@{dom}")
            R.append((re.compile(r"\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b"), email_fn))

        if o["projects"]:
            # --- Kubernetes clusters / contexts
            def cluster_fn(g: int, kind: str = "CLUSTER"):
                def fn(m: re.Match) -> str:
                    val = m.group(g)
                    if self._skip_value(val) or val.lower() in GENERIC_NAMES:
                        return m.group(0)
                    s0, e0 = m.span(g)
                    b = m.start(0)
                    return m.group(0)[: s0 - b] + self.mask(kind, val, mk.mask_middle(val)) + m.group(0)[e0 - b:]
                return fn
            # --- namespaces
            R.append((re.compile(r"(?im)^[ \t]*namespace[ \t]*:[ \t]*[\"']?([a-z0-9][a-z0-9-]*[a-z0-9])"),
                      cluster_fn(1, "NAMESPACE")))
            R.append((re.compile(r"\b(?:kubectl|helm|oc|k9s|kubens)\b[^\n]*?\s(?:-n|--namespace)(?:=|\s+)"
                                 r"([a-z0-9][a-z0-9-]*[a-z0-9])"), cluster_fn(1, "NAMESPACE")))

            # --- k8s resource refs: deploy/ac-website, svc/api, deployment.apps/ac-website
            R.append((re.compile(r"(?i)\b(?:deploy(?:ment)?s?|svc|services?|po|pods?|sts|statefulsets?|ds|daemonsets?|"
                                 r"ing|ingress(?:es)?|cm|configmaps?|secrets?|jobs?|cronjobs?|cj|rs|replicasets?|"
                                 r"hpa|pvc|ns|namespaces?|helmreleases?|applications?)(?:\.[a-z0-9.]+)?/"
                                 r"([a-z0-9][a-z0-9.-]*[a-z0-9])"), cluster_fn(1, "RESOURCE")))
            R.append((re.compile(r"\b(do-[a-z]{3}\d-[a-z0-9][a-z0-9-]*[a-z0-9])\b"), cluster_fn(1)))
            R.append((re.compile(r"\b(gke_[\w-]+_[\w-]+_[\w-]+)"), cluster_fn(1)))
            R.append((re.compile(r"(?i)(?:--(?:context|cluster|kube-context|cluster-name)|\buse-context|"
                                 r"\bkubeconfig\s+save|\bupdate-kubeconfig\b[^\n]*?--name)(?:=|\s+)[\"']?"
                                 r"([A-Za-z0-9][\w.@:/-]*[A-Za-z0-9])"), cluster_fn(1)))
            R.append((re.compile(r"(?im)^[ \t-]*(?:current-context|cluster|context|cluster[_-]name)[ \t]*:[ \t]*"
                                 r"[\"']?([A-Za-z0-9][\w.@:/-]*[A-Za-z0-9])[\"']?[ \t]*$"), cluster_fn(1)))
            # --- container images without a registry host: org/repo:tag
            def image_fn(m: re.Match) -> str:
                ref = m.group(1)
                segs = ref.split("/")
                first = segs[0].lower()
                if "." in first or ":" in first or first == "localhost" or first in mk.WELL_KNOWN_IMAGE_ORGS:
                    return m.group(0)           # registry hosts are handled by the host rule
                last, _, tag = segs[-1].partition(":")
                masked = mask_path("/".join(segs[:-1] + [last]))
                return m.group(0)[: m.start(1) - m.start(0)] + masked + (":" + tag if tag else "")
            R.append((re.compile(r"(?im)(?:\bimage:\s*[\"']?|^\s*FROM\s+(?:--platform=\S+\s+)?|"
                                 r"\bdocker\s+(?:pull|push)\s+|\bdocker\s+tag\s+(?:\S+\s+)?|\s(?:-t|--tag)\s+)"
                                 r"([a-z0-9][\w.-]*(?:/[\w.-]+)+(?::[\w.-]+)?)"), image_fn))

        # --- hostnames + URL paths: registry.company.com/group/repo -> registry.comxxxny.com/grxxxp/rexo
        if o["hosts"]:
            def host_fn(m: re.Match) -> str:
                host, port, path = m.group(1), m.group(2) or "", m.group(3) or ""
                new_host = mask_host_str(host)
                if new_host is None:
                    if path and o["projects"] and mk.is_code_host(host):
                        return host + port + mask_path(path, limit=2)   # github.com/ORG/REPO
                    return m.group(0)
                return new_host + port + (mask_path(path) if o["projects"] else path)
            R.append((re.compile(r"(?i)(?<![\w.-])(" + host_pat + r")(?![\w-]|\()(:\d{2,5}(?!\d))?"
                                 r"((?:/[\w.~%+-]+)*/?)"), host_fn))

        # --- MAC addresses (before IPv6)
        if o["macs"]:
            R.append((re.compile(r"\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b"), whole("MAC")))

        # --- IPv6
        if o["ips"]:
            h = r"[0-9a-fA-F]{1,4}"
            R.append((re.compile(r"(?<![\w:])(?:" + h + r":){7}" + h + r"(?![\w:])"
                                 r"|(?<![\w:])[0-9a-fA-F]{3,4}:(?:" + h + r":){0,5}:(?:" + h + r"(?::" + h +
                                 r"){0,5})?(?![\w:])"), whole("IPV6")))

            # --- IPv4
            octet = r"(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)"
            ipv4 = re.compile(r"(?<![\d.])(" + octet + r")\.(" + octet + r")\.(" + octet + r")\.(" + octet +
                              r")(?![\d]|\.\d)")

            def ip_fn(m: re.Match) -> str:
                ip = m.group(0)
                if o["keep_loopback"] and (ip in HARMLESS_IPS or ip.startswith("127.")):
                    return ip
                if o["ip_mode"] == "partial":
                    a, b, c, d = m.groups()
                    return self.ph("IP", ip, f"{a}.{'x' * len(b)}.{'x' * len(c)}.{d}")
                return self.ph("IP", ip)
            R.append((ipv4, ip_fn))

        # --- payment card numbers (Luhn-checked) that leak into application logs
        def card_fn(m: re.Match) -> str:
            digits = re.sub(r"\D", "", m.group(0))
            if not 13 <= len(digits) <= 19 or not _luhn(digits):
                return m.group(0)
            return self.ph("CARD", m.group(0), f"{digits[:4]} xxxx xxxx {digits[-4:]}" if o["mask_style"] == "partial" else None)
        R.append((re.compile(r"(?<![\w-])(?:4\d{3}|5[1-5]\d{2}|3[47]\d{2}|6(?:011|5\d\d))(?:[ -]?\d{4}){2}[ -]?\d{1,7}(?![\w-])"),
                  card_fn))

        # --- generic high-entropy strings
        if o["entropy"]:
            def ent_fn(m: re.Match) -> str:
                s = m.group(0)
                if PLACEHOLDER_RE.match(s) or not _looks_secret(s):
                    return s
                return self.ph("SECRET", s)
            R.append((re.compile(r"(?<![\w/+=.-])[A-Za-z0-9+/=_-]{32,}(?![\w/+=.-])"), ent_fn))

        return R

    # ------------------------------------------------------------------ public
    def _protect_re(self) -> re.Pattern:
        """Placeholders AND partial masks already produced must never be re-processed."""
        partial = [p for p in self.reverse if not PLACEHOLDER_RE.match(p)]
        if not partial:
            return _PH_SPAN
        alt = "|".join(re.escape(p) for p in sorted(partial, key=len, reverse=True))
        return re.compile(r"\[[A-Z0-9_]+_\d+\]|(?<![\w.-])(?:" + alt + r")(?![\w-])")

    def scrub(self, text: str) -> str:
        if self.opt.get("projects"):
            text = self._cli_tables(text)
        for pattern, fn in self._rules():
            text = _sub_outside_placeholders(pattern, fn, text, self._protect_re())
        return self._consistency_pass(text)

    # ------------------------------------------------------------------ CLI tables
    def _cli_tables(self, text: str) -> str:
        """kubectl / helm / k9s table output: mask the NAMESPACE / NAME / NODE columns.

        Works with a header line (NAMESPACE NAME READY ...) or without one (`| grep Running`
        drops it): then a row is recognised by its shape (READY 1/1, a STATUS word, an AGE
        like 62d / 16h) and its leading name cells are masked. Generated hash suffixes are kept:
            cert-manager   cert-manager-866b79d8dd-cm4zp   1/1   Running   62d
         -> cerx-xxxxger   cerx-xxxxger-866b79d8dd-cm4zp   1/1   Running   62d
        Masks keep the original length, so columns stay aligned."""
        header: list[str] | None = None
        out = []
        for line in text.split("\n"):
            cells = [(m.start(), m.end(), m.group(0)) for m in _CELL.finditer(line)]
            if len(cells) >= 3 and _HEADER.match(line.strip()) and any(c[2] in _NAME_COLS for c in cells):
                header = [c[2] for c in cells]
                out.append(line)
                continue
            known = header is not None and len(header) == len(cells)
            if len(cells) < 3 or not (known or _is_table_row([c[2] for c in cells])):
                if not line.strip():
                    header = None
                out.append(line)
                continue
            targets: list[tuple[int, str]] = []          # (cell index, kind)
            if header and len(header) == len(cells):
                targets = [(i, _NAME_COLS[h]) for i, h in enumerate(header) if h in _NAME_COLS]
            else:
                lead = 0
                while lead < min(2, len(cells)) and _K8S_NAME.match(cells[lead][2]) and not _AGE.match(cells[lead][2]):
                    lead += 1
                kinds = ["NAMESPACE", "RESOURCE"] if lead == 2 else ["RESOURCE"]
                targets = list(enumerate(kinds[:lead]))
            for i, kind in sorted(targets, reverse=True):
                st, en, val = cells[i]
                new = self._mask_table_name(kind, val)
                line = line[:st] + new + line[en:]
            out.append(line)
        return "\n".join(out)

    def _mask_table_name(self, kind: str, val: str) -> str:
        lo = val.lower()
        if (not _K8S_NAME.match(val) or lo in GENERIC_NAMES or lo.startswith(_CORE_PREFIXES)
                or "." in val or PLACEHOLDER_RE.match(val)):
            return val                     # hosts/IPs (with dots) are left to the host / IP rules
        masked = mk.mask_middle(val) if kind == "NAMESPACE" else mk.mask_workload(val)
        base, suffix = mk.split_workload(val)
        if suffix and len(base) >= 4 and base not in self.forward and self.opt.get("mask_style") != "token":
            # remember the workload name too, so "the ac-website pod" in prose is masked the same way
            mb = mk.mask_middle(base)
            if mb != base and mb not in self.reverse:
                self.forward[base], self.reverse[mb], self.kind_of[base] = mb, base, kind
        return self.mask(kind, val, masked)

    def _consistency_pass(self, text: str) -> str:
        """Anything hidden once is hidden everywhere: e.g. a repo name that also appears in prose,
        or a password that is repeated later without a key."""
        originals = [o for o in self.forward if len(o) >= 4 and o in text]
        if not originals:
            return text
        alt = "|".join(re.escape(o) for o in sorted(originals, key=len, reverse=True))
        # names may continue with "-suffix" (pod hashes, "-config"); secrets must match exactly
        pat = re.compile(r"(?<![\w.-])(?:" + alt + r")(?![\w])")
        name_kinds = {"PATH", "NAMESPACE", "CLUSTER", "RESOURCE", "NAME", "HOST", "CLOUD_RES", "CLOUD_PROJECT",
                      "BUCKET", "NODE", "DB"}

        def fn(m: re.Match) -> str:
            orig = m.group(0)
            nxt = m.string[m.end():m.end() + 1]
            kind = self.kind_of.get(orig)
            if nxt == "-" and kind not in name_kinds:
                return orig
            if kind == "USER" and (orig.lower() in COMMON_USERS or m.string.startswith("://", m.end())):
                return orig     # "admin"/"postgres" as plain words or URL schemes are not leaks
            self.findings[self.kind_of.get(orig, "SECRET")] += 1
            return self.forward[orig]
        return _sub_outside_placeholders(pat, fn, text, self._protect_re())

    def report(self) -> dict:
        return {
            "findings": [{"type": k, "count": v} for k, v in self.findings.most_common()],
            "mapping": [{"placeholder": p, "original": o, "kind": self.kind_of.get(o, "SECRET")}
                        for p, o in self.reverse.items()],
            "total": sum(self.findings.values()),
        }




_CELL = re.compile(r"\S+(?: \S+)*")                       # cells are separated by 2+ spaces
_HEADER = re.compile(r"^[A-Z][A-Z0-9()_/.-]*(?:\s+[A-Z][A-Z0-9()_/.-]*)+$")
_NAME_COLS = {"NAMESPACE": "NAMESPACE", "NAME": "RESOURCE", "NODE": "NODE", "NOMINATED NODE": "NODE",
              "CLUSTER": "CLUSTER", "AUTHINFO": "USER", "NAMES": "RESOURCE", "RELEASE": "RESOURCE"}
_K8S_NAME = re.compile(r"^(?=.*[a-z])[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$")
_AGE = re.compile(r"^(?:\d+[smhdy]){1,2}$|^<(?:invalid|unknown)>$")
_READY = re.compile(r"^\d+/\d+$")
_STATUS = {"Running", "Pending", "Completed", "Succeeded", "Failed", "Error", "CrashLoopBackOff", "ImagePullBackOff",
           "ErrImagePull", "Terminating", "ContainerCreating", "PodInitializing", "Init:0/1", "OOMKilled", "Evicted",
           "Unknown", "Ready", "NotReady", "SchedulingDisabled", "Bound", "Available", "Released", "Active",
           "ClusterIP", "NodePort", "LoadBalancer", "ExternalName", "deployed", "failed", "pending-install",
           "superseded", "uninstalling", "Healthy", "Synced", "OutOfSync", "Degraded", "Progressing", "Opaque",
           "True", "False"}
_CORE_PREFIXES = ("kube-", "coredns", "etcd-", "<")


def _is_table_row(cells: list[str]) -> bool:
    return (any(_READY.match(c) or c in _STATUS or c.startswith(("Init:", "Exited")) for c in cells[1:])
            or bool(_AGE.match(cells[-1])))


def _sub_outside_placeholders(pattern: re.Pattern, fn, text: str, protect: re.Pattern = _PH_SPAN) -> str:
    """Apply a rule only to text that is not already a placeholder / mask."""
    out, last = [], 0
    for m in protect.finditer(text):
        out.append(pattern.sub(fn, text[last:m.start()]))
        out.append(m.group(0))
        last = m.end()
    out.append(pattern.sub(fn, text[last:]))
    return "".join(out)


def _luhn(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        d = int(ch)
        if i % 2:
            d = d * 2 - 9 if d > 4 else d * 2
        total += d
    return total % 10 == 0


def _entropy(s: str) -> float:
    c = Counter(s)
    return -sum(n / len(s) * math.log2(n / len(s)) for n in c.values())


def _looks_secret(s: str) -> bool:
    classes = sum(bool(re.search(p, s)) for p in (r"[a-z]", r"[A-Z]", r"\d"))
    if classes < 3:
        return False                  # hex hashes, words, plain paths
    if re.fullmatch(r"[A-Za-z_-]+", s):
        return False
    return _entropy(s) >= 4.2


# ---------------------------------------------------------------------- prompts
PROMPT_NOTE = ("Note: sensitive values in this message were replaced by placeholders "
               "(e.g. [PASSWORD_1], [HOST_1], or masked IPs like 198.xx.xxx.5). Treat each placeholder "
               "as the real value, keep the placeholders exactly as written in your answer, and do not "
               "ask me for the real values.")

TEMPLATES = {
    "troubleshoot": ("You are a senior DevOps / SRE engineer. Help me troubleshoot the problem below.",
                     ["The most likely root cause, and why",
                      "A step-by-step fix with exact commands or config changes",
                      "How to verify the fix worked",
                      "How to prevent it from happening again"]),
    "explain": ("You are a senior DevOps engineer and a patient teacher. Explain the following clearly.",
                ["What it does, section by section",
                 "Anything risky, deprecated or unusual",
                 "A short summary I can share with my team"]),
    "review": ("You are a senior DevOps / security engineer doing a code and config review.",
               ["Bugs and misconfigurations, ordered by severity",
                "Security issues and hardening suggestions",
                "A corrected version of the config/script",
                "Short reasoning for each change"]),
    "generate": ("You are a senior DevOps engineer. Write production-ready configuration/code for the request below.",
                 ["The complete file(s), ready to use",
                  "Brief explanation of key decisions",
                  "Commands to apply and verify it"]),
}


def build_prompt(sanitized: str, template: str, total_redacted: int) -> str:
    if template not in TEMPLATES:
        return sanitized
    role, asks = TEMPLATES[template]
    parts = [role, "", "## Context", "", sanitized.strip(), "", "## What I need", ""]
    parts += [f"{i}. {a}" for i, a in enumerate(asks, 1)]
    parts += ["", "Be concise and practical. Use code blocks for commands and config."]
    if total_redacted:
        parts += ["", PROMPT_NOTE]
    return "\n".join(parts)


def sanitize(text: str, options: dict | None = None, template: str = "troubleshoot") -> dict:
    s = Scrubber(options)
    clean = s.scrub(text)
    rep = s.report()
    return {"sanitized": clean, "prompt": build_prompt(clean, template, rep["total"]), **rep}


def main() -> None:
    ap = argparse.ArgumentParser(description="Scrub secrets/IPs from text (stdin -> stdout).")
    ap.add_argument("--template", default="raw", choices=["raw", *TEMPLATES])
    ap.add_argument("--style", default="partial", choices=["partial", "token"],
                    help="partial: 198.xx.xxx.24 / acmxxxxxdhq.com, token: [IP_1] / [HOST_1]")
    ap.add_argument("--domain", action="append", default=[], help="extra private domain (repeatable)")
    ap.add_argument("--term", action="append", default=[], help="extra word to hide (repeatable)")
    ap.add_argument("--json", action="store_true", help="print full JSON report incl. mapping")
    a = ap.parse_args()
    res = sanitize(sys.stdin.read(), {"ip_mode": a.style, "mask_style": a.style, "custom_domains": a.domain,
                                      "custom_terms": a.term}, a.template)
    if a.json:
        print(json.dumps(res, indent=2))
    else:
        sys.stdout.write(res["prompt"])
        print(f"\n[sanitizer] {res['total']} value(s) hidden", file=sys.stderr)


if __name__ == "__main__":
    main()
