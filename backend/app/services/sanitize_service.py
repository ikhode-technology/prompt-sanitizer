"""Glue between the API schemas, saved rules, and the scrubbing engine."""
import re

from sqlalchemy.orm import Session

from app.crud import rule as rule_crud
from app.schemas.sanitize import SanitizeRequest
from app.services.sanitizer import sanitize


def run_sanitize(db: Session, req: SanitizeRequest, owner_id: int) -> dict:
    opts = req.options.model_dump()
    terms, domains, regexes = list(opts.pop("custom_terms")), list(opts.pop("custom_domains")), []
    if opts.pop("use_saved_rules"):
        for r in rule_crud.list_rules(db, owner_id, enabled_only=True):
            if r.kind == "term":
                terms.append(r.value)
            elif r.kind == "domain":
                domains.append(r.value)
            elif r.kind == "regex":
                regexes.append({"label": r.label or "CUSTOM", "pattern": r.value})
    opts.update(custom_terms=terms, custom_domains=domains, custom_regex=regexes,
                known_mapping=[m.model_dump() for m in req.known_mapping])
    return sanitize(req.text, opts, req.template)


def restore(text: str, mapping: list[dict]) -> tuple[str, int]:
    """Put the real values back into an AI answer (runs locally, longest placeholder first)."""
    table = {m["placeholder"]: m["original"] for m in mapping if m.get("placeholder")}
    if not table:
        return text, 0
    pat = re.compile("|".join(re.escape(p) for p in sorted(table, key=len, reverse=True)))
    count = 0

    def fn(m: re.Match) -> str:
        nonlocal count
        count += 1
        return table[m.group(0)]
    return pat.sub(fn, text), count
