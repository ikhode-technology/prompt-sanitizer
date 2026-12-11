"""Server-side auth helpers. The server never sees passwords: the browser runs
Argon2id(password) and sends only the derived *auth key*, which we hash again
with scrypt before storing (so a stolen DB can't be replayed as a login)."""
import base64
import hashlib
import hmac
import secrets
import threading
import time
from collections import defaultdict, deque

from app.core.config import settings


def _server_secret() -> bytes:
    path = settings.data_dir / "server.secret"
    if not path.exists():
        path.write_bytes(secrets.token_bytes(32))
        path.chmod(0o600)
    return path.read_bytes()


SERVER_SECRET = _server_secret()


def b64d(s: str) -> bytes:
    return base64.b64decode(s, validate=True)


def hash_auth_key(auth_key_b64: str, salt_b64: str | None = None) -> tuple[str, str]:
    salt = b64d(salt_b64) if salt_b64 else secrets.token_bytes(16)
    digest = hashlib.scrypt(b64d(auth_key_b64), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return base64.b64encode(digest).decode(), base64.b64encode(salt).decode()


def verify_auth_key(auth_key_b64: str, stored_hash: str, salt_b64: str) -> bool:
    try:
        candidate, _ = hash_auth_key(auth_key_b64, salt_b64)
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(candidate, stored_hash)


def fake_kdf_salt(username: str) -> str:
    """Deterministic salt for unknown users, so /prelogin doesn't reveal who has an account."""
    return base64.b64encode(hmac.new(SERVER_SECRET, b"salt:" + username.encode(), "sha256").digest()[:16]).decode()


def new_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, token_hash(token)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class RateLimiter:
    """Failed-login throttle: N failures per key inside a sliding window."""

    def __init__(self, limit: int = 8, window: float = 900):
        self.limit, self.window = limit, window
        self.hits: dict[str, deque] = defaultdict(deque)
        self.lock = threading.Lock()

    def blocked(self, key: str) -> bool:
        with self.lock:
            q = self.hits[key]
            now = time.monotonic()
            while q and now - q[0] > self.window:
                q.popleft()
            return len(q) >= self.limit

    def fail(self, key: str) -> None:
        with self.lock:
            self.hits[key].append(time.monotonic())

    def reset(self, key: str) -> None:
        with self.lock:
            self.hits.pop(key, None)


login_limiter = RateLimiter()
