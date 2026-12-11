from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models import Conversation, Message
from app.models.conversation import utcnow
from app.schemas.conversation import ConversationCreate, ConversationUpdate


def list_conversations(db: Session, owner_id: int, skip: int = 0, limit: int = 100) -> list[tuple[Conversation, int]]:
    count = (select(Message.conversation_id, func.count(Message.id).label("n"))
             .group_by(Message.conversation_id).subquery())
    stmt = (select(Conversation, func.coalesce(count.c.n, 0))
            .outerjoin(count, count.c.conversation_id == Conversation.id)
            .where(Conversation.owner_id == owner_id)
            .order_by(Conversation.updated_at.desc()).offset(skip).limit(limit))
    return [(c, n) for c, n in db.execute(stmt).all()]


def get_conversation(db: Session, conv_id: int, owner_id: int) -> Conversation | None:
    return db.scalar(select(Conversation).options(selectinload(Conversation.messages))
                     .where(Conversation.id == conv_id, Conversation.owner_id == owner_id))


def create_conversation(db: Session, data: ConversationCreate, owner_id: int) -> Conversation:
    conv = Conversation(title=data.title, owner_id=owner_id)
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


def update_conversation(db: Session, conv: Conversation, data: ConversationUpdate) -> Conversation:
    conv.title = data.title
    db.commit()
    db.refresh(conv)
    return conv


def delete_conversation(db: Session, conv: Conversation) -> None:
    db.delete(conv)
    db.commit()


def delete_all_conversations(db: Session, owner_id: int) -> int:
    convs = db.scalars(select(Conversation).where(Conversation.owner_id == owner_id)).all()
    for c in convs:
        db.delete(c)
    db.commit()
    return len(convs)


def add_message(db: Session, conv: Conversation, *, template: str, sanitized: str, prompt: str,
                findings: list, total: int) -> Message:
    msg = Message(conversation_id=conv.id, template=template, sanitized=sanitized,
                  prompt=prompt, findings=findings, total=total)
    db.add(msg)
    if conv.title == "New chat":
        first_line = sanitized.strip().splitlines()[0] if sanitized.strip() else "New chat"
        conv.title = first_line[:60] + ("…" if len(first_line) > 60 else "")
    conv.updated_at = msg.created_at = utcnow()
    db.commit()
    db.refresh(msg)
    return msg


def get_message(db: Session, conv_id: int, msg_id: int) -> Message | None:
    return db.scalar(select(Message).where(Message.id == msg_id, Message.conversation_id == conv_id))


def delete_message(db: Session, msg: Message) -> None:
    db.delete(msg)
    db.commit()
