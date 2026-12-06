from __future__ import annotations
from typing import Optional
import uuid
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.dialects.postgresql import UUID, ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base


class Image(Base):
    __tablename__ = "images"
    __table_args__ = (CheckConstraint(
        "(storage_backend = 'r2' AND r2_key IS NOT NULL AND r2_url IS NOT NULL) OR "
        "(storage_backend = 'local' AND r2_key IS NULL AND r2_url IS NULL)",
        name='ck_images_storage_backend',
    ),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    storage_backend: Mapped[str] = mapped_column(String(8), default='r2', server_default='r2', nullable=False)
    r2_key: Mapped[Optional[str]] = mapped_column(String(512), unique=True)
    r2_url: Mapped[Optional[str]] = mapped_column(String(2048))
    original_filename: Mapped[Optional[str]] = mapped_column(String(256), nullable=True)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    file_size_bytes: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    width: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    height: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
