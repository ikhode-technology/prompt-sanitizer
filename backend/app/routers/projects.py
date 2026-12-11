"""Projects, members and resources. Everything stored here is ciphertext; the
server only enforces *who* may read or write it (owner / editor / viewer)."""
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import current_user
from app.db.session import get_db
from app.models import Member, Project, Resource, User
from app.models.conversation import utcnow
from app.schemas.vault import (MemberAdd, MemberOut, MemberUpdate, ProjectCreate, ProjectOut, ProjectUpdate,
                               ResourceCreate, ResourceOut, ResourceUpdate)

router = APIRouter(prefix="/api", tags=["vault"])

RANK = {"viewer": 0, "editor": 1, "owner": 2}


def _membership(db: Session, project_id: int, user: User, need: str = "viewer") -> Member:
    m = db.scalar(select(Member).where(Member.project_id == project_id, Member.user_id == user.id))
    if not m:  # same answer whether it doesn't exist or isn't yours
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    if RANK[m.role] < RANK[need]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"You need {need} access for this")
    return m


def _project_out(db: Session, m: Member) -> ProjectOut:
    p = m.project
    owner = db.get(User, p.owner_id)
    return ProjectOut(
        id=p.id, enc_name=p.enc_name, role=m.role, wrapped_key=m.wrapped_key, owner=owner.username if owner else "?",
        members=db.scalar(select(func.count(Member.id)).where(Member.project_id == p.id)) or 0,
        resources=db.scalar(select(func.count(Resource.id)).where(Resource.project_id == p.id)) or 0,
        created_at=p.created_at, updated_at=p.updated_at)


def _resource_out(r: Resource) -> ResourceOut:
    return ResourceOut(id=r.id, project_id=r.project_id, kind=r.kind, enc_meta=r.enc_meta, content_size=r.content_size,
                       version=r.version, updated_by=r.editor.username if r.editor else None,
                       created_at=r.created_at, updated_at=r.updated_at)


def _touch(p: Project) -> None:
    p.updated_at = utcnow()


# ---------------- projects ----------------
@router.get("/projects", response_model=list[ProjectOut])
def list_projects(user: User = Depends(current_user), db: Session = Depends(get_db)):
    ms = db.scalars(select(Member).join(Project).where(Member.user_id == user.id)
                    .order_by(Project.updated_at.desc())).all()
    return [_project_out(db, m) for m in ms]


@router.post("/projects", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(data: ProjectCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = Project(owner_id=user.id, enc_name=data.enc_name)
    db.add(p)
    db.flush()
    m = Member(project_id=p.id, user_id=user.id, role="owner", wrapped_key=data.wrapped_key)
    db.add(m)
    db.commit()
    db.refresh(m)
    return _project_out(db, m)


@router.get("/projects/{pid}", response_model=ProjectOut)
def get_project(pid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return _project_out(db, _membership(db, pid, user))


@router.patch("/projects/{pid}", response_model=ProjectOut)
def rename_project(pid: int, data: ProjectUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    m = _membership(db, pid, user, "owner")
    m.project.enc_name = data.enc_name
    _touch(m.project)
    db.commit()
    return _project_out(db, m)


@router.delete("/projects/{pid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(pid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    m = _membership(db, pid, user, "owner")
    db.delete(m.project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------- members ----------------
@router.get("/projects/{pid}/members", response_model=list[MemberOut])
def list_members(pid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _membership(db, pid, user)
    ms = db.scalars(select(Member).where(Member.project_id == pid).order_by(Member.id)).all()
    return [MemberOut(user_id=m.user_id, username=m.user.username, role=m.role, public_key=m.user.public_key,
                      created_at=m.created_at) for m in ms]


@router.post("/projects/{pid}/members", response_model=MemberOut, status_code=status.HTTP_201_CREATED)
def add_member(pid: int, data: MemberAdd, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _membership(db, pid, user, "owner")
    target = db.scalar(select(User).where(User.username == data.username))
    if not target:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No user with that name")
    if db.scalar(select(Member).where(Member.project_id == pid, Member.user_id == target.id)):
        raise HTTPException(status.HTTP_409_CONFLICT, f"{target.username} already has access")
    m = Member(project_id=pid, user_id=target.id, role=data.role, wrapped_key=data.wrapped_key)
    db.add(m)
    db.commit()
    return MemberOut(user_id=target.id, username=target.username, role=m.role, public_key=target.public_key,
                     created_at=m.created_at)


@router.patch("/projects/{pid}/members/{uid}", response_model=MemberOut)
def change_role(pid: int, uid: int, data: MemberUpdate, user: User = Depends(current_user),
                db: Session = Depends(get_db)):
    _membership(db, pid, user, "owner")
    m = db.scalar(select(Member).where(Member.project_id == pid, Member.user_id == uid))
    if not m or m.role == "owner":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Can't change that member")
    m.role = data.role
    db.commit()
    return MemberOut(user_id=m.user_id, username=m.user.username, role=m.role, public_key=m.user.public_key,
                     created_at=m.created_at)


@router.delete("/projects/{pid}/members/{uid}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(pid: int, uid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    me = _membership(db, pid, user)
    if uid != user.id and me.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the owner can remove people")
    m = db.scalar(select(Member).where(Member.project_id == pid, Member.user_id == uid))
    if not m:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not a member")
    if m.role == "owner":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The owner can't leave; delete the project instead")
    db.delete(m)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------- resources ----------------
def _resource(db: Session, rid: int, user: User, need: str = "viewer") -> Resource:
    r = db.get(Resource, rid)
    if not r:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    _membership(db, r.project_id, user, need)
    return r


@router.get("/projects/{pid}/resources", response_model=list[ResourceOut])
def list_resources(pid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _membership(db, pid, user)
    rs = db.scalars(select(Resource).where(Resource.project_id == pid).order_by(Resource.updated_at.desc())).all()
    return [_resource_out(r) for r in rs]


@router.post("/projects/{pid}/resources", response_model=ResourceOut, status_code=status.HTTP_201_CREATED)
def create_resource(pid: int, data: ResourceCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    m = _membership(db, pid, user, "editor")
    r = Resource(project_id=pid, kind=data.kind, enc_meta=data.enc_meta, created_by=user.id, updated_by=user.id)
    db.add(r)
    _touch(m.project)
    db.commit()
    db.refresh(r)
    return _resource_out(r)


@router.get("/resources/{rid}", response_model=ResourceOut)
def get_resource(rid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return _resource_out(_resource(db, rid, user))


def _check_version(r: Resource, version: int | None) -> None:
    if version is not None and version != r.version:
        raise HTTPException(status.HTTP_409_CONFLICT, "Someone else saved a newer version. Reload to see it.")


@router.patch("/resources/{rid}", response_model=ResourceOut)
def update_resource(rid: int, data: ResourceUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    r = _resource(db, rid, user, "editor")
    _check_version(r, data.version)
    r.enc_meta, r.version, r.updated_by, r.updated_at = data.enc_meta, r.version + 1, user.id, utcnow()
    _touch(r.project)
    db.commit()
    db.refresh(r)
    return _resource_out(r)


@router.get("/resources/{rid}/content")
def get_content(rid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    r = _resource(db, rid, user)
    data = db.scalar(select(Resource.content).where(Resource.id == rid))
    return Response(content=data or b"", media_type="application/octet-stream",
                    headers={"X-Version": str(r.version)})


@router.put("/resources/{rid}/content", response_model=ResourceOut)
async def put_content(rid: int, request: Request, x_version: int | None = Header(default=None),
                      user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Body = raw AES-GCM ciphertext. The optional enc meta (new title/size) rides in X-Meta."""
    r = _resource(db, rid, user, "editor")
    _check_version(r, x_version)
    declared = int(request.headers.get("content-length") or 0)
    if declared > settings.max_file_bytes + 4096:
        raise HTTPException(413, f"File too large (max {settings.max_file_bytes // 1048576} MB)")
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > settings.max_file_bytes + 4096:
            raise HTTPException(413, f"File too large (max {settings.max_file_bytes // 1048576} MB)")
    meta = request.headers.get("x-meta")
    if meta:
        if len(meta) > 65536:
            raise HTTPException(400, "Meta too large")
        r.enc_meta = meta
    r.content, r.content_size = bytes(body), len(body)
    r.version, r.updated_by, r.updated_at = r.version + 1, user.id, utcnow()
    _touch(r.project)
    db.commit()
    db.refresh(r)
    return _resource_out(r)


@router.delete("/resources/{rid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_resource(rid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    r = _resource(db, rid, user, "editor")
    _touch(r.project)
    db.delete(r)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
