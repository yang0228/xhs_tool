from __future__ import annotations
from datetime import datetime
from uuid import UUID
from typing import Annotated, Optional, Literal
from pydantic import AfterValidator, BaseModel, Field

MAX_IMAGE_BYTES = 20 * 1024 * 1024
ImageMime = Literal['image/jpeg', 'image/png', 'image/webp', 'image/gif']


def plain_filename(value: str) -> str:
    if '/' in value or '\\' in value or value in ('.', '..') or any(ord(c) < 32 for c in value):
        raise ValueError('Use a plain filename')
    return value


ImageFilename = Annotated[str, Field(min_length=1, max_length=256), AfterValidator(plain_filename)]


class ImageUploadUrlRequest(BaseModel):
    filename: ImageFilename
    mime_type: ImageMime
    file_size: int = Field(gt=0, le=MAX_IMAGE_BYTES)

class ImageUploadUrlResponse(BaseModel):
    upload_url: str
    r2_key: str
    expires_in: int


class LocalImageTransfer(BaseModel):
    storage_backend: Literal['local'] = 'local'


class ImageConfirmRequest(BaseModel):
    r2_key: str = Field(min_length=1, max_length=512)
    width: Optional[int] = Field(None, gt=0, le=100000)
    height: Optional[int] = Field(None, gt=0, le=100000)


class ImageResponse(BaseModel):
    id: UUID
    user_id: UUID
    storage_backend: Literal['r2', 'local']
    r2_key: Optional[str]
    r2_url: Optional[str]
    original_filename: Optional[str]
    mime_type: str
    file_size_bytes: Optional[int]
    width: Optional[int]
    height: Optional[int]
    created_at: datetime
    model_config = {'from_attributes': True}


class ImageListResponse(BaseModel):
    items: list[ImageResponse]
    total: int
    page: int
