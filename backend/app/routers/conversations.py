from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.crud import conversation as crud
from app.db.session import get_db
from app.schemas.conversation import (ConversationCreate, ConversationDetail, ConversationRead,
                                      ConversationUpdate, MessageCreate, MessageCreated,
                                      MessageRead)
from app.services.sanitize_service import run_sanitize

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


def _get_or_404(db: Session, conv_id: int):
    conv = crud.get_conversation(db, conv_id)
    if not conv:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")
    return conv


@router.get("", response_model=list[ConversationRead])
def list_conversations(skip: int = 0, limit: int = 100, db: Session = Depends(get_db)):
    return [ConversationRead.model_validate(c).model_copy(update={"message_count": n})
            for c, n in crud.list_conversations(db, skip, limit)]


@router.post("", response_model=ConversationRead, status_code=status.HTTP_201_CREATED)
def create_conversation(data: ConversationCreate, db: Session = Depends(get_db)):
    return crud.create_conversation(db, data)


@router.get("/{conv_id}", response_model=ConversationDetail)
def get_conversation(conv_id: int, db: Session = Depends(get_db)):
    conv = _get_or_404(db, conv_id)
    return ConversationDetail.model_validate(conv).model_copy(update={"message_count": len(conv.messages)})


@router.patch("/{conv_id}", response_model=ConversationRead)
def rename_conversation(conv_id: int, data: ConversationUpdate, db: Session = Depends(get_db)):
    return crud.update_conversation(db, _get_or_404(db, conv_id), data)


@router.delete("/{conv_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(conv_id: int, db: Session = Depends(get_db)):
    crud.delete_conversation(db, _get_or_404(db, conv_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("", status_code=status.HTTP_200_OK)
def delete_all(db: Session = Depends(get_db)):
    return {"deleted": crud.delete_all_conversations(db)}


@router.post("/{conv_id}/messages", response_model=MessageCreated, status_code=status.HTTP_201_CREATED)
def send_message(conv_id: int, req: MessageCreate, db: Session = Depends(get_db)):
    """Sanitize a chat message. Stores only the safe output; returns the mapping once."""
    conv = _get_or_404(db, conv_id)
    if len(req.text) > settings.max_input_chars:
        raise HTTPException(413, "Input too large")
    res = run_sanitize(db, req)
    msg = crud.add_message(db, conv, template=req.template, sanitized=res["sanitized"],
                           prompt=res["prompt"], findings=res["findings"], total=res["total"])
    return MessageCreated(**MessageRead.model_validate(msg).model_dump(), mapping=res["mapping"])


@router.delete("/{conv_id}/messages/{msg_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_message(conv_id: int, msg_id: int, db: Session = Depends(get_db)):
    msg = crud.get_message(db, conv_id, msg_id)
    if not msg:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Message not found")
    crud.delete_message(db, msg)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
