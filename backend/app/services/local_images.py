"""Store images beneath a private, administrator-controlled directory."""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile
from uuid import UUID
import os
import stat

from fastapi import HTTPException, Request
from starlette.concurrency import run_in_threadpool

from ..config import settings
from ..schemas.image import MAX_IMAGE_BYTES


def image_path(owner_id: UUID, image_id: UUID) -> Path:
    return settings.image_local_dir / f'{owner_id}-{image_id}.image'


def local_file(path: Path) -> bool:
    try:
        return stat.S_ISREG(path.lstat().st_mode)
    except FileNotFoundError:
        return False


def image_mime(header: bytes) -> str | None:
    if header.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png'
    if header.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg'
    if header.startswith((b'GIF87a', b'GIF89a')):
        return 'image/gif'
    if header.startswith(b'RIFF') and header[8:12] == b'WEBP':
        return 'image/webp'
    return None


@asynccontextmanager
async def stage_image(request: Request, mime: str):
    root = settings.image_local_dir
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Write on the same filesystem so the completed file can be linked atomically.
    with NamedTemporaryFile(dir=root, prefix='.upload-') as staged:
        size = 0
        header = b''
        async for chunk in request.stream():
            size += len(chunk)
            if size > MAX_IMAGE_BYTES:
                raise HTTPException(413, '图片不能超过 20 MiB')
            if len(header) < 12:
                header += chunk[:12 - len(header)]
            await run_in_threadpool(staged.write, chunk)
        if not size or image_mime(header) != mime:
            raise HTTPException(422, '图片内容与文件类型不匹配或文件为空')
        await run_in_threadpool(staged.flush)
        await run_in_threadpool(os.fsync, staged.fileno())
        yield Path(staged.name), size
