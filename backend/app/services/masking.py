"""
"Owner-readable" partial masking.

The idea: keep the first and last few characters so the owner can still tell
which thing it is, but hide the middle so an AI (or anyone) can't guess it.

    acmecloudhq            -> acmxxxxxdhq
    do-sgp1-ac-k8s-01      -> do-sxxx-xx-xxs-01
    registry.acmecloudhq.com/acmeplatformteam/ac-website
                           -> registry.acmxxxxxdhq.com/acmexxxxxxxxteam/ac-xxxxxte
"""
from __future__ import annotations

import re

# Words that identify a *role*, not an organisation; kept as-is in host labels / URL paths.
GENERIC = set("""
www www2 api apis app apps web site registry docker git gitlab github bitbucket gitea jenkins ci cd argocd argo
grafana prometheus alertmanager kibana elastic elasticsearch harbor nexus sonar sonarqube vault consul keycloak
mail smtp imap pop mx ns ns1 ns2 dns vpn auth sso login id cdn static assets img images media files file upload
uploads s3 db database mysql postgres postgresql redis mongo mongodb cache queue mq rabbitmq kafka k8s kube
kubernetes cluster node nodes master worker prod production stg staging stage dev develop development test
testing qa uat demo sandbox preview internal local admin dashboard portal console monitor monitoring metrics
logs logging status health healthz ready readyz live livez graphql webhook webhooks hooks callback oauth
oauth2 token docs doc swagger openapi blog shop store help support download downloads releases release
library repo repos project projects user users org orgs group groups raw blob tree main branches tags commits
issues pulls merge_requests pipelines jobs public private shared common backend frontend server client
service services gateway proxy ingress lb edge origin m mobile beta alpha new old legacy v1 v2 v3 v4 latest
stable index home search settings config configs api-docs rest rpc ws wss socket events event health-check
manifests blobs tag tags rds s3 ec2 elb dkr ecr eks lambda execute-api cache compute
svc cluster-local core windows blob dfs queue table file env envs environments terraform tf state
runtime build builds dist artifacts backup backups data tmp var etc opt bin lib usr
""".split())

# Public / well-known domains: never masked (but code hosts get their org/repo path masked).
PUBLIC_DOMAINS = set("""
github.com gitlab.com bitbucket.org githubusercontent.com github.io docker.io docker.com hub.docker.com ghcr.io
quay.io gcr.io pkg.dev registry.k8s.io k8s.io kubernetes.io helm.sh artifacthub.io mcr.microsoft.com
microsoft.com azure.com windows.net google.com googleapis.com gstatic.com cloud.google.com amazon.com
aws.amazon.com cloudflare.com digitalocean.com npmjs.org npmjs.com yarnpkg.com pypi.org python.org
pythonhosted.org nodejs.org golang.org go.dev rust-lang.org crates.io rubygems.org maven.org apache.org
ubuntu.com debian.org alpinelinux.org centos.org fedoraproject.org redhat.com archlinux.org kernel.org
nginx.org nginx.com letsencrypt.org grafana.com prometheus.io hashicorp.com terraform.io elastic.co
mongodb.com postgresql.org mysql.com redis.io slack.com openai.com anthropic.com claude.ai stackoverflow.com
w3.org mozilla.org example.com example.org example.net localhost.localdomain gmail.com googlemail.com
outlook.com hotmail.com yahoo.com icloud.com proton.me protonmail.com socket.io traefik.io min.io
cert-manager.io argoproj.io fluxcd.io istio.io jenkins.io sonarqube.org gitea.io jetbrains.com
visualstudio.com vercel.com netlify.com heroku.com sentry.io datadoghq.com newrelic.com atlassian.com
atlassian.net jfrog.io cloudsmith.io bitnami.com opensource.org wikipedia.org youtube.com medium.com
""".split())

CODE_HOSTS = {"github.com", "gitlab.com", "bitbucket.org", "hub.docker.com", "docker.io", "ghcr.io", "quay.io",
              "registry.gitlab.com", "dev.azure.com", "gitea.com", "codeberg.org"}

# Platform suffixes whose sub-labels identify *your* resource: keep the suffix, mask the rest.
PROVIDER_SUFFIXES = sorted("""
amazonaws.com cloudfront.net elb.amazonaws.com azurewebsites.net azurecr.io blob.core.windows.net
database.windows.net database.azure.com herokuapp.com vercel.app netlify.app ondigitalocean.app
digitaloceanspaces.com db.ondigitalocean.com k8s.ondigitalocean.com firebaseapp.com web.app appspot.com
run.app pages.dev workers.dev supabase.co onrender.com fly.dev railway.app iam.gserviceaccount.com
openai.azure.com cognitiveservices.azure.com azure-api.net vault.azure.net documents.azure.com
servicebus.windows.net redis.cache.windows.net cloudapp.azure.com azurefd.net trafficmanager.net
azurestaticapps.net azmk8s.io elasticbeanstalk.com awsapps.com cloudfunctions.net firebaseio.com
neon.tech upstash.io mongodb.net aivencloud.com redislabs.com cloud.redislabs.com grafana.net
datadoghq.eu sentry.io ingest.sentry.io atlassian.net slack.com
""".split(), key=len, reverse=True)

INTERNAL_TLDS = {"local", "internal", "corp", "lan", "intra", "intranet", "private", "localdomain", "arpa", "home"}

TLDS = set("""
com net org io dev app co ai cloud tech xyz me info biz online site store shop page link live pro club asia
gov edu mil int us uk de fr jp cn in id th vn my ph au ca nl se no fi dk ch at be es it pl ru br mx kr tw hk
nz ie za kh sg la mm bd pk lk np ae sa tr eu cz sk hu ro bg gr pt il ar cl pe ve ua by kz uz host network
systems solutions services digital agency company group studio software tools email cc tv gg
""".split()) | INTERNAL_TLDS

# TLDs that collide with code (obj.id, user.me, x.app, …): only trusted when the host has 3+ labels.
WEAK_TLDS = {"id", "me", "my", "in", "it", "at", "no", "to", "is", "us", "ai", "app", "so", "cc", "tv", "gg",
             "host", "email", "tools", "group", "page", "link", "live", "store", "site", "online", "home",
             "network", "services", "local", "private"}

SECOND_LEVEL = {"com", "co", "net", "org", "gov", "edu", "ac", "or", "ne", "go"}

REGION = re.compile(r"^(?:[a-z]{2}(?:-[a-z]+)+-\d|[a-z]{3}\d|[a-z]{2}-[a-z]+\d?)$", re.I)  # ap-southeast-1, sgp1
VERSION = re.compile(r"^(?:v?\d+(?:\.\d+)*(?:[-+][\w.]+)?|\d+)$", re.I)
FILE_EXT = re.compile(r"(\.(?:git|ya?ml|json|tar\.gz|tgz|zip|html?|php|txt|md|conf|env|sh|py|js|ts|sql|log|"
                      r"tfstate|tfvars|tf|hcl|toml|ini|xml|csv|pem|crt|key|jar|war|gz|bak|dump|cfg|properties))$", re.I)

WELL_KNOWN_IMAGE_ORGS = set("""
library bitnami grafana prom hashicorp nvidia rancher jetbrains portainer traefik minio elastic confluentinc
apache amazon amazonlinux microsoft google kubernetes istio jaegertracing openzipkin linuxserver mysql mariadb
postgres redis nginx nginxinc node python golang alpine ubuntu debian docker cimg circleci gitlab jenkins
sonarsource argoproj fluxcd coredns calico cilium jetstack curlimages busybox mongo grafana otel
opentelemetry fluent fluentd timberio vectordotdev kong envoyproxy hashicorp localstack testcontainers
""".split())


def mask_middle(s: str) -> str:
    """Keep first/last k alphanumerics, replace the middle with x, keep separators."""
    idx = [i for i, c in enumerate(s) if c.isalnum()]
    n = len(idx)
    if n <= 2:
        return s
    k = 1 if n <= 5 else 2 if n <= 9 else 3 if n <= 14 else 4
    keep = set(idx[:k] + idx[-k:])
    return "".join(c if (not c.isalnum() or i in keep) else "x" for i, c in enumerate(s))


def keep_label(label: str) -> bool:
    lo = label.lower()
    return lo in GENERIC or bool(REGION.match(lo)) or bool(VERSION.match(lo)) or len(lo) <= 2


def _matches(host: str, domains) -> bool:
    return any(host == d or host.endswith("." + d) for d in domains)


def provider_suffix(host: str) -> str | None:
    hl = host.lower()
    return next((s for s in PROVIDER_SUFFIXES if hl.endswith("." + s)), None)


def is_public(host: str) -> bool:
    """Public site, unless it is *your* resource on a provider (myres.openai.azure.com)."""
    hl = host.lower()
    if provider_suffix(hl):
        return False
    return _matches(hl, PUBLIC_DOMAINS)


def is_code_host(host: str) -> bool:
    return _matches(host.lower(), CODE_HOSTS)


def looks_like_host(host: str, custom_domains=()) -> bool:
    hl = host.lower()
    if _matches(hl, custom_domains):
        return True
    labels = hl.split(".")
    if len(labels) < 2 or labels[-1] not in TLDS:
        return False
    if labels[-1] == "arpa" and not hl.endswith("home.arpa"):
        return False
    if len(labels) == 2 and labels[-1] in WEAK_TLDS:
        return False
    return len(labels[-2]) >= 2


def mask_host(host: str) -> str:
    """registry.acmecloudhq.com -> registry.acmxxxxxdhq.com (labels masked one by one)."""
    labels = host.split(".")
    hl = host.lower()
    for suf in PROVIDER_SUFFIXES:
        if hl.endswith("." + suf):
            n = len(suf.split("."))
            head = [lab if keep_label(lab) else mask_middle(lab) for lab in labels[:-n]]
            return ".".join(head + labels[-n:])
    tail = 1
    if len(labels) >= 3 and labels[-2].lower() in SECOND_LEVEL and len(labels[-1]) == 2:
        tail = 2                                   # example.com.kh, example.co.uk
    if hl.endswith("home.arpa"):
        tail = 2
    head = labels[:-tail]
    out = []
    for i, lab in enumerate(head):
        registrable = i == len(head) - 1 and labels[-1].lower() not in INTERNAL_TLDS
        out.append(mask_middle(lab) if registrable or not keep_label(lab) else lab)
    return ".".join(out + labels[-tail:])


# ARN resource-type prefixes kept as-is: arn:...:cluster/<name>, role/<name>, function:<name>
ARN_RESOURCE_TYPES = set("""
cluster role user group policy instance-profile function layer table stream db cluster-pg secret key alias
topic queue bucket repository service task task-definition loadbalancer targetgroup listener nodegroup
instance volume snapshot vpc subnet security-group natgateway certificate distribution hostedzone
parameter log-group stateMachine execution rule event-bus api restapis domain index
""".split())

AZURE_RESOURCE_TYPES = {"resourcegroups"}


def mask_cloud_id(cid: str) -> str:
    """vpc-0a1b2c3d4e5f67890 -> vpc-0a1xxxxxxxxxx7890 (type prefix kept)."""
    head, _, tail = cid.rpartition("-")
    return f"{head}-{mask_middle(tail)}"


def keep_segment(seg: str) -> bool:
    lo = seg.lower()
    m = FILE_EXT.search(lo)
    stem = lo[: m.start()] if m and m.start() > 0 else lo
    return (not seg or lo in GENERIC or stem in GENERIC or bool(VERSION.match(lo)) or bool(VERSION.match(stem))
            or len(lo) <= 2 or lo.startswith("$"))


# pod / replica / node hash suffixes: -7d9f8c-x2b4, -1a2b3c4d-x9yz, -0, -5f7c9
# every hash segment must contain a digit, so words like "-prod" / "-web" are never taken for a hash
_HASH_SUFFIX = re.compile(r"((?:-(?=[a-z]*\d)[a-z0-9]{6,10})?-(?=[a-z]*\d)[a-z0-9]{4,5}|-\d{1,3})$")


def split_workload(name: str) -> tuple[str, str]:
    """ac-website-7d9f8c-x2b4 -> ("ac-website", "-7d9f8c-x2b4")."""
    m = _HASH_SUFFIX.search(name)
    if m and m.start() > 0:
        return name[: m.start()], m.group(1)
    return name, ""


def mask_workload(name: str) -> str:
    """ac-website-7d9f8c-x2b4 -> ac-xxxxxte-7d9f8c-x2b4: mask the name, keep the generated hash."""
    base, suffix = split_workload(name)
    return mask_middle(base) + suffix


def mask_segment(seg: str) -> str:
    """ac-website.git -> ac-xxxxxte.git (extension kept)."""
    m = FILE_EXT.search(seg)
    if m and m.start() > 0:
        return mask_middle(seg[: m.start()]) + m.group(1)
    return mask_middle(seg)
