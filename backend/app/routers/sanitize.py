from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import current_user
from app.db.session import get_db
from app.models import User
from app.schemas.sanitize import RestoreRequest, RestoreResult, SanitizeRequest, SanitizeResult
from app.services.sanitize_service import restore, run_sanitize
from app.services.sanitizer import TEMPLATES

router = APIRouter(prefix="/api", tags=["sanitize"])


@router.get("/templates")
def templates() -> list[dict]:
    out = [{"id": "raw", "label": "Raw", "description": "Only the sanitized text, no prompt wrapper"}]
    for key, (role, _) in TEMPLATES.items():
        out.append({"id": key, "label": key.capitalize(), "description": role})
    return out


@router.post("/sanitize", response_model=SanitizeResult)
def sanitize_text(req: SanitizeRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Stateless: sanitize and return, nothing stored."""
    if len(req.text) > settings.max_input_chars:
        raise HTTPException(413, "Input too large")
    return run_sanitize(db, req, user.id)


@router.post("/restore", response_model=RestoreResult)
def restore_text(req: RestoreRequest, user: User = Depends(current_user)):
    text, n = restore(req.text, [m.model_dump() for m in req.mapping])
    return {"text": text, "replaced": n}
