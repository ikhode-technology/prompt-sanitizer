from datetime import datetime, timezone

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import token_hash
from app.db.session import get_db
from app.models import AuthSession, User


def current_session(authorization: str = Header(default=""), db: Session = Depends(get_db)) -> AuthSession:
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in required")
    sess = db.scalar(select(AuthSession).where(AuthSession.token_hash == token_hash(token)))
    if not sess:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired, sign in again")
    exp = sess.expires_at if sess.expires_at.tzinfo else sess.expires_at.replace(tzinfo=timezone.utc)
    if exp < datetime.now(timezone.utc):
        db.delete(sess)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired, sign in again")
    return sess


def current_user(sess: AuthSession = Depends(current_session)) -> User:
    return sess.user
