from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Rule
from app.schemas.rule import RuleCreate, RuleUpdate


def list_rules(db: Session, enabled_only: bool = False) -> list[Rule]:
    stmt = select(Rule).order_by(Rule.id)
    if enabled_only:
        stmt = stmt.where(Rule.enabled.is_(True))
    return list(db.scalars(stmt))


def get_rule(db: Session, rule_id: int) -> Rule | None:
    return db.get(Rule, rule_id)


def create_rule(db: Session, data: RuleCreate) -> Rule:
    rule = Rule(**data.model_dump())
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
