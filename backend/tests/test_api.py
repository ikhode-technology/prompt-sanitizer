import os
import tempfile

os.environ["DATA_DIR"] = tempfile.mkdtemp()
os.environ["STATIC_DIR"] = "/nonexistent"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

SAMPLE = """nginx on 198.51.100.24 can't reach 192.0.2.17
DATABASE_URL=postgres://admin:S3cr3tP@ss!@db01.prod.internal:5432/app
export AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE
password: hunter2
docker run -p 8080:80 nginx:1.25.3
token: ${GITHUB_TOKEN}
"""


def test_sanitize_flow():
    with TestClient(app) as c:
        r = c.post("/api/sanitize", json={"text": SAMPLE, "template": "raw"})
        assert r.status_code == 200, r.text
        out = r.json()["sanitized"]
        for leaked in ("198.51.100.24", "S3cr3tP@ss!", "AKIAIOSFODNN7EXAMPLE", "hunter2", "db01.prod.internal"):
            assert leaked not in out
        assert "198.xx.xxx.24" in out and "dxx1.prod.internal" in out
        assert "8080:80" in out and "${GITHUB_TOKEN}" in out


def test_conversation_crud_and_stable_placeholders():
    with TestClient(app) as c:
        conv = c.post("/api/conversations", json={}).json()
        m1 = c.post(f"/api/conversations/{conv['id']}/messages",
                    json={"text": "password: hunter2", "template": "raw"}).json()
        assert m1["sanitized"] == "password: [SECRET_1]"
        m2 = c.post(f"/api/conversations/{conv['id']}/messages",
                    json={"text": "pwd=hunter2 and secret=other1",
                          "template": "raw", "known_mapping": m1["mapping"]}).json()
        assert m2["sanitized"] == "pwd=[SECRET_1] and secret=[SECRET_2]"
        detail = c.get(f"/api/conversations/{conv['id']}").json()
        assert len(detail["messages"]) == 2 and "hunter2" not in str(detail)
        assert c.patch(f"/api/conversations/{conv['id']}", json={"title": "x"}).json()["title"] == "x"
        assert c.delete(f"/api/conversations/{conv['id']}").status_code == 204
        assert c.get(f"/api/conversations/{conv['id']}").status_code == 404


def test_rules_crud_applied():
    with TestClient(app) as c:
        assert c.post("/api/rules", json={"kind": "regex", "value": "("}).status_code == 422
        t = c.post("/api/rules", json={"kind": "term", "value": "AcmeCorp"}).json()
        d = c.post("/api/rules", json={"kind": "domain", "value": "acme.io"}).json()
        x = c.post("/api/rules", json={"kind": "regex", "value": r"TICKET-\d+", "label": "ticket"}).json()
        out = c.post("/api/sanitize", json={"text": "AcmeCorp api.acme.io TICKET-42", "template": "raw",
                                            "options": {"mask_style": "token"}}).json()["sanitized"]
        assert out == "[NAME_1] [HOST_1] [TICKET_1]"
        out = c.post("/api/sanitize", json={"text": "AcmeCorp api.acme.io", "template": "raw"}).json()["sanitized"]
        assert out == "Acxxxxrp api.axxe.io"
        c.patch(f"/api/rules/{t['id']}", json={"enabled": False})
        out = c.post("/api/sanitize", json={"text": "AcmeCorp", "template": "raw"}).json()["sanitized"]
        assert out == "AcmeCorp"
        for r in (t, d, x):
            assert c.delete(f"/api/rules/{r['id']}").status_code == 204


def test_restore():
    with TestClient(app) as c:
        r = c.post("/api/restore", json={"text": "use [SECRET_1] on 198.xx.xxx.24",
                                         "mapping": [{"placeholder": "[SECRET_1]", "original": "hunter2"},
                                                     {"placeholder": "198.xx.xxx.24", "original": "198.51.100.24"}]})
        assert r.json() == {"text": "use hunter2 on 198.51.100.24", "replaced": 2}


SMART = """docker push registry.acmecloudhq.com/acmeplatformteam/ac-website:1.4.2
git clone git@gitlab.acmecloudhq.com:acmeplatformteam/ac-website.git
kubectl --context do-sgp1-ac-k8s-01 -n ac-prod get pods
see https://kubernetes.io/docs and github.com/acmeplatformteam/ac-backend
files values.yaml deploy.sh app.py user.id
the ac-website pods crash"""


def test_smart_partial_masking():
    with TestClient(app) as c:
        out = c.post("/api/sanitize", json={"text": SMART, "template": "raw"}).json()["sanitized"]
        assert "registry.acmxxxxxdhq.com/acmexxxxxxxxteam/ac-xxxxxte:1.4.2" in out
        assert "git@gitlab.acmxxxxxdhq.com:acmexxxxxxxxteam/ac-xxxxxte.git" in out
        assert "--context do-sxxx-xx-xxs-01 -n ac-xxod" in out
        assert "https://kubernetes.io/docs" in out                   # public docs kept
        assert "github.com/acmexxxxxxxxteam/ac-xxxxxnd" in out       # org/repo masked
        assert "values.yaml deploy.sh app.py user.id" in out         # not hostnames
        assert "the ac-xxxxxte pods crash" in out                    # consistency pass
        for leaked in ("acmecloudhq", "acmeplatformteam", "ac-website", "sgp1-ae"):
            assert leaked not in out


def test_repeated_secret_hidden_everywhere():
    with TestClient(app) as c:
        out = c.post("/api/sanitize", json={"text": "password: Sup3rS3cret!\nlater: Sup3rS3cret! again",
                                            "template": "raw"}).json()["sanitized"]
        assert "Sup3rS3cret" not in out and out.count("[SECRET_1]") == 2


def test_k8s_resource_and_pod_names():
    with TestClient(app) as c:
        out = c.post("/api/sanitize", json={"text": "kubectl rollout restart deploy/ac-website\n"
                                                    "pod ac-website-7d9f8c-x2b4 is CrashLoopBackOff",
                                            "template": "raw"}).json()["sanitized"]
        assert out == "kubectl rollout restart deploy/ac-xxxxxte\npod ac-xxxxxte-7d9f8c-x2b4 is CrashLoopBackOff"


def test_db_credentials_users_and_numeric_passwords():
    text = ("mongodb://admin:2003@mongodb:27017/mydb\n"
            "admin:2003@mongodb\n"
            "jdbc:postgresql://db:5432/app?user=janedoe&password=1234\n"
            "Server=sql01;User Id=sa_app;Password=2003;\n"
            "mongosh -u admin -p 2003\n"
            "DB_USER=janedoe\nDB_PASS=2003\n")
    with TestClient(app) as c:
        out = c.post("/api/sanitize", json={"text": text, "template": "raw"}).json()["sanitized"]
        for leaked in ("admin:", "2003", "1234", "janedoe", "sa_app", "-u admin"):
            assert leaked not in out, leaked
        assert "mongodb://[USER_1]:[PASSWORD_1]@mongodb:27017/mydb" in out


def test_credentials_no_false_positives():
    text = ("max_tokens: 4096\ngit push -u origin main\ndocker run -u 1000 -p 8080:80 nginx\n"
            "image: nginx:1.25@sha256:abcdef0123\nrunAsUser: 1000\npassword: ${DB_PASSWORD}\n"
            "git@github.com:org/x.git")
    with TestClient(app) as c:
        out = c.post("/api/sanitize", json={"text": text, "template": "raw"}).json()["sanitized"]
        assert out == text


def test_devops_cloud_aiops_rules():
    text = ('{namespace="ac-prod", pod="ac-website-7d9f8c-x2b4"}\n'
            "arn:aws:eks:ap-southeast-1:123456789012:cluster/ac-prod-eks\n"
            "aws s3 cp app.zip s3://ac-artifacts-prod/releases/v1.2.zip\n"
            "vpc-0abc1234def567890\n"
            "/subscriptions/1b2c3d4e-1111-2222-3333-444455556666/resourceGroups/rg-ac-prod/providers/x/y/z\n"
            "AZURE_OPENAI_ENDPOINT=https://ac-openai-prod.openai.azure.com/\n"
            "SENTRY_DSN=https://0123456789abcdef0123456789abcdef@o123456.ingest.sentry.io/789\n"
            "HF_TOKEN=hf_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789\n"
            "kubectl create secret generic env --from-literal=TOKEN=abc123xyz\n"
            "ssh deploy@192.0.2.21\ncard 4111 1111 1111 1111\n"
            "kind: Secret\ndata:\n  API_URL: aHR0cHM6Ly9hcGk=\n")
    with TestClient(app) as c:
        out = c.post("/api/sanitize", json={"text": text, "template": "raw"}).json()["sanitized"]
    for leaked in ("ac-prod", "123456789012", "ac-artifacts", "0abc1234def5", "1b2c3d4e", "rg-ac-prod",
                   "ac-openai", "0123456789abcdef", "hf_", "abc123xyz", "deploy@", "4111 1111", "aHR0c"):
        assert leaked not in out, leaked
    assert 'pod="ac-xxxxxte-7d9f8c-x2b4"' in out
    assert "releases/v1.2.zip" in out and "https://" in out


def test_kubectl_table_output_masked():
    text = ("kubectl get pod -A | grep Running\n"
            "cert-manager   cert-manager-866b79d8dd-cm4zp   1/1   Running   8 (16h ago)   62d\n"
            "kube-system    coredns-5d78c9869d-8xk2p        1/1   Running   2 (16h ago)   62d\n"
            "ac-prod        ac-website-7d9f8c6b5d-x2b4q     0/1   CrashLoopBackOff   41 (2m ago)   3d\n"
            "Why is the ac-website pod crashing? Deploy it in 2d.")
    with TestClient(app) as c:
        out = c.post("/api/sanitize", json={"text": text, "template": "raw"}).json()["sanitized"]
    assert "cerx-xxxxger   cerx-xxxxger-866b79d8dd-cm4zp   1/1   Running" in out
    assert "kube-system    coredns-5d78c9869d-8xk2p" in out           # built-in, kept
    assert "ac-xxod        ac-xxxxxte-7d9f8c6b5d-x2b4q" in out
    assert "the ac-xxxxxte pod" in out and "Deploy it in 2d." in out
    assert "cert-manager" not in out and "ac-website" not in out
