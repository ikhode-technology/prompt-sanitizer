from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Rule
from app.schemas.rule import RuleCreate, RuleUpdate


def list_rules(db: Session, owner_id: int, enabled_only: bool = False) -> list[Rule]:
    stmt = select(Rule).where(Rule.owner_id == owner_id).order_by(Rule.id)
    if enabled_only:
        stmt = stmt.where(Rule.enabled.is_(True))
    return list(db.scalars(stmt))


def get_rule(db: Session, rule_id: int, owner_id: int) -> Rule | None:
    return db.scalar(select(Rule).where(Rule.id == rule_id, Rule.owner_id == owner_id))


def create_rule(db: Session, data: RuleCreate, owner_id: int) -> Rule:
    rule = Rule(**data.model_dump(), owner_id=owner_id)
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return rule


def update_rule(db: Session, rule: Rule, data: RuleUpdate) -> Rule:
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(rule, k, v)
    db.commit()
    db.refresh(rule)
    return rule


def delete_rule(db: Session, rule: Rule) -> None:
    db.delete(rule)
    db.commit()
