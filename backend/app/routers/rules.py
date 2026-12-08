from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.crud import rule as crud
from app.db.session import get_db
from app.schemas.rule import RuleCreate, RuleRead, RuleUpdate

router = APIRouter(prefix="/api/rules", tags=["rules"])


def _get_or_404(db: Session, rule_id: int):
    rule = crud.get_rule(db, rule_id)
    if not rule:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rule not found")
    return rule


@router.get("", response_model=list[RuleRead])
def list_rules(db: Session = Depends(get_db)):
    return crud.list_rules(db)


@router.post("", response_model=RuleRead, status_code=status.HTTP_201_CREATED)
def create_rule(data: RuleCreate, db: Session = Depends(get_db)):
    return crud.create_rule(db, data)


@router.get("/{rule_id}", response_model=RuleRead)
def get_rule(rule_id: int, db: Session = Depends(get_db)):
    return _get_or_404(db, rule_id)


@router.patch("/{rule_id}", response_model=RuleRead)
def update_rule(rule_id: int, data: RuleUpdate, db: Session = Depends(get_db)):
    rule = _get_or_404(db, rule_id)
    if data.kind is None and data.value is not None and rule.kind == "regex":
        RuleCreate(kind="regex", value=data.value)  # validates the new pattern
    return crud.update_rule(db, rule, data)


@router.delete("/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_rule(rule_id: int, db: Session = Depends(get_db)):
    crud.delete_rule(db, _get_or_404(db, rule_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
