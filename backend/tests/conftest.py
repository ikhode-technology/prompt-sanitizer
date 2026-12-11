import base64
import os
import secrets
import tempfile
from contextlib import contextmanager

os.environ["DATA_DIR"] = tempfile.mkdtemp()
os.environ["STATIC_DIR"] = "/nonexistent"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

ACCOUNTS: dict[str, dict] = {}


def b64(n: int = 32) -> str:
    return base64.b64encode(secrets.token_bytes(n)).decode()


def register(c: TestClient, username: str) -> dict:
    """Fake client-side crypto material: the server only checks shapes, never decrypts."""
    acct = {"username": username, "auth_key": b64(), "kdf_salt": b64(16), "public_key": b64(91),
            "enc_private_key": b64(180), "kdf_params": {"alg": "argon2id", "m": 65536, "t": 3, "p": 1}}
    r = c.post("/api/auth/register", json=acct)
    assert r.status_code == 201, r.text
    acct.update(token=r.json()["token"], id=r.json()["user"]["id"])
    ACCOUNTS[username] = acct
    return acct


@contextmanager
def client(user: str | None = "tester"):
    with TestClient(app) as c:
        if user:
            acct = ACCOUNTS.get(user) or register(c, user)
            c.headers["Authorization"] = f"Bearer {acct['token']}"
        yield c
