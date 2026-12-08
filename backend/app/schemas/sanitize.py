from typing import Literal

from pydantic import BaseModel, Field

Template = Literal["raw", "troubleshoot", "explain", "review", "generate"]


class MappingItem(BaseModel):
    placeholder: str
    original: str
    kind: str | None = None


class Finding(BaseModel):
    type: str
    count: int


class SanitizeOptions(BaseModel):
    ip_mode: Literal["partial", "token"] = "partial"
    mask_style: Literal["partial", "token"] = "partial"
    projects: bool = True
    keep_loopback: bool = True
    ips: bool = True
    macs: bool = True
    emails: bool = True
    hosts: bool = True
    entropy: bool = True
    use_saved_rules: bool = True
    custom_terms: list[str] = Field(default_factory=list)
    custom_domains: list[str] = Field(default_factory=list)


class SanitizeRequest(BaseModel):
    text: str = Field(min_length=1)
    template: Template = "troubleshoot"
    options: SanitizeOptions = Field(default_factory=SanitizeOptions)
    known_mapping: list[MappingItem] = Field(default_factory=list,
                                             description="Mapping from earlier turns, for stable placeholders")


class SanitizeResult(BaseModel):
    sanitized: str
    prompt: str
    findings: list[Finding]
    mapping: list[MappingItem]
    total: int


class RestoreRequest(BaseModel):
    text: str
    mapping: list[MappingItem]


class RestoreResult(BaseModel):
    text: str
    replaced: int
