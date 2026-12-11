from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import current_session, current_user
from app.core.security import fake_kdf_salt, hash_auth_key, login_limiter, new_token, verify_auth_key
from app.db.session import get_db
from app.models import AuthSession, Conversation, Rule, User
from app.schemas.vault import (KdfParams, LoginIn, PasswordChangeIn, PreloginIn, PreloginOut, PublicUser,
                               RegisterIn, SessionOut, UserOut)

router = APIRouter(prefix="/api/auth", tags=["auth"])
users_router = APIRouter(prefix="/api/users", tags=["auth"])


def _start_session(db: Session, user: User) -> SessionOut:
    token, th = new_token()
    now = datetime.now(timezone.utc)
    db.execute(delete(AuthSession).where(AuthSession.expires_at < now))
    db.add(AuthSession(token_hash=th, user_id=user.id, expires_at=now + timedelta(hours=settings.session_hours)))
    db.commit()
    return SessionOut(token=token, user=UserOut.model_validate(user))


@router.get("/config")
def auth_config(db: Session = Depends(get_db)):
    has_users = bool(db.scalar(select(func.count(User.id))))
    return {"signup": settings.allow_signup or not has_users, "has_users": has_users}


@router.post("/prelogin", response_model=PreloginOut)
def prelogin(data: PreloginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.username == data.username))
    if user:
        return PreloginOut(kdf_salt=user.kdf_salt, kdf_params=KdfParams(**user.kdf_params))
    return PreloginOut(kdf_salt=fake_kdf_salt(data.username), kdf_params=KdfParams())


@router.post("/register", response_model=SessionOut, status_code=status.HTTP_201_CREATED)
def register(data: RegisterIn, db: Session = Depends(get_db)):
    first = not db.scalar(select(func.count(User.id)))
    if not first and not settings.allow_signup:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Sign-up is disabled on this vault")
    if db.scalar(select(User).where(User.username == data.username)):
        raise HTTPException(status.HTTP_409_CONFLICT, "That username is taken")
    h, salt = hash_auth_key(data.auth_key)
    user = User(username=data.username, auth_hash=h, auth_salt=salt, kdf_salt=data.kdf_salt,
                kdf_params=data.kdf_params.model_dump(), public_key=data.public_key,
                enc_private_key=data.enc_private_key)
    db.add(user)
    db.flush()
    if first:  # inherit chats/rules from the old single-user Prompt Sanitizer
        for model in (Conversation, Rule):
            db.execute(update(model).where(model.owner_id.is_(None)).values(owner_id=user.id))
    return _start_session(db, user)


@router.post("/login", response_model=SessionOut)
def login(data: LoginIn, request: Request, db: Session = Depends(get_db)):
    key = f"{request.client.host if request.client else '?'}|{data.username}"
    if login_limiter.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Wait 15 minutes and try again.")
    user = db.scalar(select(User).where(User.username == data.username))
    if not user or not verify_auth_key(data.auth_key, user.auth_hash, user.auth_salt):
        login_limiter.fail(key)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong username or password")
    login_limiter.reset(key)
    return _start_session(db, user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(sess: AuthSession = Depends(current_session), db: Session = Depends(get_db)):
    db.delete(sess)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@router.post("/password", response_model=SessionOut)
def change_password(data: PasswordChangeIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Re-wraps only the private key; project keys stay valid, so shares keep working."""
    if not verify_auth_key(data.auth_key, user.auth_hash, user.auth_salt):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Current password is wrong")
    user.auth_hash, user.auth_salt = hash_auth_key(data.new_auth_key)
    user.kdf_salt, user.kdf_params = data.new_kdf_salt, data.new_kdf_params.model_dump()
    user.enc_private_key = data.new_enc_private_key
    db.execute(delete(AuthSession).where(AuthSession.user_id == user.id))  # sign out everywhere
    return _start_session(db, user)


@users_router.get("/{username}", response_model=PublicUser)
def public_key(username: str, _: User = Depends(current_user), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.username == username.strip().lower()))
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No user with that name")
    return PublicUser(id=user.id, username=user.username, public_key=user.public_key)
