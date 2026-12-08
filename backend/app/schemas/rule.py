import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

RuleKind = Literal["term", "domain", "regex"]


def _check(kind: str | None, value: str | None) -> None:
    if kind == "regex" and value is not None:
        try:
            re.compile(value)
        except re.error as e:
            raise ValueError(f"invalid regex: {e}") from e


class RuleBase(BaseModel):
    kind: RuleKind
    value: str = Field(min_length=1, max_length=500)
    label: str = Field(default="", max_length=40)
    enabled: bool = True


class RuleCreate(RuleBase):
    @model_validator(mode="after")
    def validate_regex(self):
        _check(self.kind, self.value)
        return self


class RuleUpdate(BaseModel):
    kind: RuleKind | None = None
    value: str | None = Field(default=None, min_length=1, max_length=500)
    label: str | None = Field(default=None, max_length=40)
    enabled: bool | None = None

    @model_validator(mode="after")
    def validate_regex(self):
        _check(self.kind, self.value)
        return self


class RuleRead(RuleBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    created_at: datetime
