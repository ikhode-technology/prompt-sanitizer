from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.sanitize import Finding, MappingItem, SanitizeRequest


class MessageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    conversation_id: int
    template: str
    sanitized: str
    prompt: str
    findings: list[Finding]
    total: int
    created_at: datetime


class MessageCreate(SanitizeRequest):
    pass


class MessageCreated(MessageRead):
    """Returned once, right after sanitizing: includes the mapping (never stored)."""
    mapping: list[MappingItem]


class ConversationCreate(BaseModel):
    title: str = Field(default="New chat", max_length=200)


class ConversationUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class ConversationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    created_at: datetime
    updated_at: datetime
    message_count: int = 0


class ConversationDetail(ConversationRead):
    messages: list[MessageRead]
