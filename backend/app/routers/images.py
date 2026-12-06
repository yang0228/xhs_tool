from __future__ import annotations
from typing import Annotated, Optional, Union
from uuid import UUID, uuid4
from botocore.exceptions import ClientError, BotoCoreError
import asyncio
import filecmp
import logging
import os

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from sqlalchemy import func, select, text
from starlette.concurrency import run_in_threadpool

from ..config import settings
from ..database import get_db
from ..dependencies import get_current_user
from ..models.image import Image
from ..models.draft import Draft
from ..models.published_post import PublishedPost
from ..models.user import User
from ..schemas.image import (
    ImageConfirmRequest, ImageFilename, LocalImageTransfer, MAX_IMAGE_BYTES,
    ImageListResponse,
    ImageResponse,
    ImageUploadUrlRequest,
    ImageUploadUrlResponse,
)
from ..services.local_images import image_path, local_file, stage_image
from ..services.r2_service import R2Service

router = APIRouter(prefix="/images", tags=["images"])
logger = logging.getLogger(__name__)


@router.post("/upload-url", response_model=Union[ImageUploadUrlResponse, LocalImageTransfer])
async def get_upload_url(body: ImageUploadUrlRequest, user: User = Depends(get_current_user)):
    if settings.image_storage_backend == 'local':
        return LocalImageTransfer()
    r2_key = f"users/{user.id}/{uuid4()}/{body.filename}"
    try:
        upload_url = await R2Service().generate_presigned_upload_url(r2_key, body.mime_type, body.file_size)
    except (BotoCoreError, ClientError, ValueError, asyncio.TimeoutError) as exc:
        raise storage_error(exc) from exc
    return ImageUploadUrlResponse(upload_url=upload_url, r2_key=r2_key, expires_in=900)


@router.post('/local', response_model=ImageResponse, status_code=201)
async def upload_local_image(
    request: Request,
    image_id: UUID,
    filename: Annotated[ImageFilename, Query()],
    width: Optional[int] = Query(None, gt=0, le=100000),
    height: Optional[int] = Query(None, gt=0, le=100000),
    user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    if settings.image_storage_backend != 'local':
        raise HTTPException(409, '图片存储设置已变化，请重新上传')
    mime = request.headers.get('content-type', '').split(';', 1)[0].strip().lower()
    if mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif'):
        raise HTTPException(415, '仅支持 JPEG、PNG、WebP 和 GIF 图片')
    path = image_path(user.id, image_id)
    try:
        async with stage_image(request, mime) as (staged, size):
            await lock_local_image(db, image_id)
            existing = await db.get(Image, image_id)
            if existing:
                if (existing.user_id != user.id or existing.storage_backend != 'local'
                        or existing.original_filename != filename or existing.mime_type != mime
                        or existing.file_size_bytes != size or not local_file(path)
                        or not await run_in_threadpool(filecmp.cmp, staged, path, False)):
                    raise HTTPException(409, '图片上传编号已被使用，请重新上传')
                return existing
            image = Image(id=image_id, user_id=user.id, storage_backend='local',
                          original_filename=filename, mime_type=mime, file_size_bytes=size,
                          width=width, height=height)
            db.add(image)
            await db.flush()
            try:
                await run_in_threadpool(os.link, staged, path)
            except FileExistsError:
                # A prior response or transaction may have failed after placing the file.
                if not local_file(path) or not await run_in_threadpool(filecmp.cmp, staged, path, False):
                    raise HTTPException(409, '图片路径已被占用，请重新上传')
            await db.commit()
            return image
    except OSError as exc:
        logger.warning('Local image write failed for %s (%s)', image_id, type(exc).__name__)
        raise HTTPException(503, '本地图片目录不可写或磁盘空间不足') from exc


async def lock_local_image(db, image_id: UUID):
    await db.execute(text('SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))'),
                     {'key': f'local-image:{image_id}'})


@router.post("/confirm", response_model=ImageResponse, status_code=201)
async def confirm_upload(body: ImageConfirmRequest, user: User = Depends(get_current_user), db=Depends(get_db)):
    if not body.r2_key.startswith(f'users/{user.id}/') or any(part in ('.', '..') for part in body.r2_key.split('/')):
        raise HTTPException(403, 'Image key does not belong to this account')
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), {"key": body.r2_key})
    existing = await db.scalar(select(Image).where(Image.r2_key == body.r2_key))
    if existing:
        if existing.user_id != user.id:
            raise HTTPException(403, 'Image key does not belong to this account')
        return existing
    try:
        r2 = R2Service()
        metadata = await r2.head_object(body.r2_key)
    except (BotoCoreError, ClientError, ValueError, asyncio.TimeoutError) as exc:
        raise storage_error(exc) from exc
    size = metadata.get('ContentLength', 0)
    mime = metadata.get('ContentType', '').split(';', 1)[0].strip().lower()
    if not 0 < size <= MAX_IMAGE_BYTES or mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif'):
        raise HTTPException(422, 'Uploaded object has an unsupported size or image content type')
    image = Image(
        user_id=user.id, r2_key=body.r2_key, r2_url=r2.get_public_url(body.r2_key),
        original_filename=body.r2_key.rsplit('/',1)[-1], mime_type=mime,
        file_size_bytes=size, width=body.width, height=body.height,
    )
    db.add(image)
    await db.commit()
    await db.refresh(image)
    return image


@router.get("", response_model=ImageListResponse)
async def list_images(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db=Depends(get_db),
):
    offset = (page - 1) * limit
    total = (await db.execute(select(func.count(Image.id)).where(Image.user_id == user.id))).scalar()
    items = (await db.execute(
        select(Image).where(Image.user_id == user.id).order_by(Image.created_at.desc()).offset(offset).limit(limit)
    )).scalars().all()
    return ImageListResponse(items=list(items), total=total, page=page)


@router.delete("/{image_id}")
async def delete_image(image_id: UUID, user: User = Depends(get_current_user), db=Depends(get_db)):
    # Reference writers take shared image locks before touching draft rows.
    result = await db.execute(select(Image).where(Image.id == image_id, Image.user_id == user.id).with_for_update())
    image = result.scalar_one_or_none()
    if not image:
        raise HTTPException(status_code=404, detail="Image not found")

    published = await db.scalar(select(PublishedPost.id).where(PublishedPost.user_id == user.id, PublishedPost.image_ids.any(str(image_id))).limit(1))
    if published is not None:
        raise HTTPException(409, 'Image is retained by a publication snapshot')

    local = image.storage_backend == 'local'
    if not local:
        try:
            await R2Service().delete_object(image.r2_key)
        except (BotoCoreError, ClientError, ValueError, asyncio.TimeoutError) as exc:
            raise storage_error(exc) from exc
    # Lock affected drafts in a stable order and use their current versions.
    affected = (await db.execute(select(Draft).where(
        Draft.user_id == user.id, Draft.image_ids.any(str(image_id)),
    ).order_by(Draft.id).with_for_update())).scalars().all()
    for draft in affected:
        draft.image_ids = [value for value in draft.image_ids if value != str(image_id)]
        draft.version += 1
    await db.delete(image)
    await db.commit()
    if local:
        # Keep the file until references are committed. Recheck under the same
        # lock as upload and restore before removing it.
        await lock_local_image(db, image_id)
        if await db.get(Image, image_id) is None:
            try:
                await run_in_threadpool(image_path(user.id, image_id).unlink, missing_ok=True)
            except OSError as exc:
                logger.warning('Local image file cleanup failed for %s (%s)', image_id, type(exc).__name__)
                return {'ok': True, 'file_cleanup_pending': True}
    return {"ok": True}


def storage_error(exc):
    if isinstance(exc, ValueError):
        return HTTPException(503, 'R2 storage is not configured')
    if isinstance(exc, ClientError) and exc.response.get('Error', {}).get('Code') in ('404', 'NoSuchKey', 'NotFound'):
        return HTTPException(422, 'Upload is missing in object storage; upload again before confirming')
    return HTTPException(502, 'Object storage request failed; please retry')


async def owned_image(image_id: UUID, user: User, db) -> Image:
    image = await db.scalar(select(Image).where(Image.id == image_id, Image.user_id == user.id))
    if not image:
        raise HTTPException(404, 'Image not found')
    return image


@router.get('/{image_id}/content')
async def get_local_image(image_id: UUID, user: User = Depends(get_current_user), db=Depends(get_db)):
    image = await owned_image(image_id, user, db)
    path = image_path(user.id, image_id)
    if image.storage_backend != 'local' or not await run_in_threadpool(local_file, path):
        raise HTTPException(404, '本地图片文件不存在，请检查存储目录或恢复图片备份')
    return FileResponse(path, media_type=image.mime_type, headers={
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    })


@router.get('/{image_id}/download-url')
async def get_download_url(image_id: UUID, user: User = Depends(get_current_user), db=Depends(get_db)):
    image = await owned_image(image_id, user, db)
    if image.storage_backend == 'local':
        return LocalImageTransfer()
    try:
        url = await R2Service().generate_presigned_download_url(image.r2_key)
    except (BotoCoreError, ClientError, ValueError, asyncio.TimeoutError) as exc:
        raise storage_error(exc) from exc
    return {'download_url': url, 'expires_in': 3600}
