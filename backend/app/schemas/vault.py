import base64
import binascii
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator


def _b64(v: str) -> str:
    try:
        base64.b64decode(v, validate=True)
    except (binascii.Error, ValueError) as e:
        raise ValueError("must be base64") from e
    return v


B64 = Annotated[str, Field(min_length=4, max_length=8192), AfterValidator(_b64)]
Cipher = Annotated[str, Field(min_length=4, max_length=65536)]    # opaque ciphertext / JSON envelope
Username = Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9._-]{2,31}$")]
Role = Literal["owner", "editor", "viewer"]
ShareRole = Literal["editor", "viewer"]
Kind = Literal["note", "credential", "file"]


class KdfParams(BaseModel):
    alg: Literal["argon2id"] = "argon2id"
    m: int = Field(65536, ge=19456, le=1048576)   # KiB
    t: int = Field(3, ge=2, le=12)
    p: int = Field(1, ge=1, le=8)


class _UsernameIn(BaseModel):
    @field_validator("username", mode="before", check_fields=False)
    @classmethod
    def lower(cls, v):
        return v.strip().lower() if isinstance(v, str) else v


class PreloginIn(_UsernameIn):
    username: str = Field(max_length=64)


class PreloginOut(BaseModel):
    kdf_salt: str
    kdf_params: KdfParams


class RegisterIn(_UsernameIn):
    username: Username
    auth_key: B64
    kdf_salt: B64
    kdf_params: KdfParams
    public_key: B64
    enc_private_key: B64


class LoginIn(_UsernameIn):
    username: str = Field(max_length=64)
    auth_key: B64


class PasswordChangeIn(BaseModel):
    auth_key: B64
    new_auth_key: B64
    new_kdf_salt: B64
    new_kdf_params: KdfParams
    new_enc_private_key: B64


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    kdf_salt: str
    kdf_params: KdfParams
    public_key: str
    enc_private_key: str
    created_at: datetime


class SessionOut(BaseModel):
    token: str
    user: UserOut


class PublicUser(BaseModel):
    id: int
    username: str
    public_key: str


class ProjectCreate(BaseModel):
    enc_name: Cipher
    wrapped_key: Cipher


class ProjectUpdate(BaseModel):
    enc_name: Cipher


class ProjectOut(BaseModel):
    id: int
    enc_name: str
    role: Role
    wrapped_key: str
    owner: str
    members: int
    resources: int
    created_at: datetime
    updated_at: datetime


class MemberAdd(_UsernameIn):
    username: str = Field(max_length=64)
    role: ShareRole
    wrapped_key: Cipher


class MemberUpdate(BaseModel):
    role: ShareRole


class MemberOut(BaseModel):
    user_id: int
    username: str
    role: Role
    public_key: str
    created_at: datetime


class ResourceCreate(BaseModel):
    kind: Kind
    enc_meta: Cipher


class ResourceUpdate(BaseModel):
    enc_meta: Cipher
    version: int


class ResourceOut(BaseModel):
    id: int
    project_id: int
    kind: Kind
    enc_meta: str
    content_size: int
    version: int
    updated_by: str | None
    created_at: datetime
    updated_at: datetime
