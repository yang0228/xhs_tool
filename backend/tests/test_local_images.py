import base64
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, patch
from uuid import UUID, uuid4

from sqlalchemy import select

from app.config import settings
from app.models.image import Image
from app.models.draft import Draft
from tests.support import DatabaseTestCase, draft_payload

PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPwLIkGAAIiARmeb/beAAAAAElFTkSuQmCC')


class LocalImageTests(DatabaseTestCase):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        config = patch.dict(settings.__dict__, image_storage_backend='local', image_local_dir=self.root)
        config.start()
        self.addCleanup(config.stop)

    async def upload(self, image_id=None, content=PNG, mime='image/png'):
        return await self.client.post('/images/local', params={'image_id': str(image_id or uuid4()), 'filename': '示例.png'}, content=content, headers={'Content-Type': mime})

    async def test_mixed_storage_and_local_upload_retry(self):
        async with self.sessions() as session:
            legacy = Image(user_id=self.user_id, r2_key=f'users/{self.user_id}/old.png', r2_url='https://example.test/old.png', mime_type='image/png')
            session.add(legacy)
            await session.commit()
        selection = await self.client.post('/images/upload-url', json={'filename': '示例.png', 'mime_type': 'image/png', 'file_size': len(PNG)})
        self.assertEqual(selection.status_code, 200, selection.text)
        self.assertEqual(selection.json(), {'storage_backend': 'local'})
        image_id = uuid4()
        response = await self.upload(image_id)
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()['storage_backend'], 'local')
        self.assertEqual((await self.upload(image_id)).status_code, 201)
        self.assertEqual((await self.upload(image_id, content=PNG + b'x')).status_code, 409)
        draft = await self.client.post('/drafts', json={**draft_payload(), 'image_ids': [str(legacy.id), str(image_id)]})
        self.assertEqual(draft.status_code, 201, draft.text)
        with patch.dict(settings.__dict__, image_storage_backend='r2'), patch('app.routers.images.R2Service') as r2:
            r2.return_value.generate_presigned_download_url = AsyncMock(return_value='https://example.test/signed')
            local = await self.client.get(f'/images/{image_id}/download-url')
            self.assertEqual(local.json(), {'storage_backend': 'local'})
            content = await self.client.get(f'/images/{image_id}/content')
            self.assertEqual(content.content, PNG)
            remote = await self.client.get(f'/images/{legacy.id}/download-url')
            self.assertEqual(remote.json()['download_url'], 'https://example.test/signed')
            r2.return_value.generate_presigned_download_url.assert_awaited_once_with(legacy.r2_key)
        self.assertEqual((await self.client.get(f'/images/{image_id}/content', headers={'Authorization': 'Bearer other-key'})).status_code, 404)
        self.assertEqual((await self.client.get('/images')).json()['total'], 2)

    async def test_local_invalid_upload_and_deletion(self):
        self.assertEqual((await self.upload(content=b'<html>')).status_code, 422)
        self.assertEqual((await self.upload(content=PNG, mime='image/svg+xml')).status_code, 415)
        with patch('app.services.local_images.MAX_IMAGE_BYTES', len(PNG)):
            self.assertEqual((await self.upload(content=PNG + b'x')).status_code, 413)
        invalid_name = await self.client.post('/images/local', params={'image_id': str(uuid4()), 'filename': '../escape.png'}, content=PNG, headers={'Content-Type':'image/png'})
        self.assertEqual(invalid_name.status_code, 422)
        self.assertEqual(list(self.root.iterdir()), [])
        image_id = (await self.upload()).json()['id']
        url = '/images/' + image_id
        self.assertEqual((await self.client.delete(url, headers={'Authorization': 'Bearer other-key'})).status_code, 404)
        self.assertEqual((await self.client.delete(url)).status_code, 200)
        self.assertEqual((await self.client.get(url + '/content')).status_code, 404)
        self.assertEqual(list(self.root.iterdir()), [])
        async with self.sessions() as session:
            self.assertEqual(list(await session.scalars(select(Image))), [])

    async def test_restore_preserves_local_reference_and_requires_file(self):
        image_id = (await self.upload()).json()['id']
        created = await self.client.post('/drafts', json={**draft_payload(), 'image_ids': [image_id]})
        draft_id = created.json()['id']
        snapshot = (await self.client.get('/backup')).json()
        self.assertEqual(snapshot['images'][0]['storage_backend'], 'local')
        async with self.sessions() as session:
            await session.delete(await session.get(Draft, UUID(draft_id)))
            await session.delete(await session.get(Image, UUID(image_id)))
            await session.commit()
        path = next(self.root.iterdir())
        path.unlink()
        self.assertEqual((await self.client.post('/backup/restore', json=snapshot)).status_code, 422)
        self.assertEqual((await self.client.get(f'/drafts/{draft_id}')).status_code, 404)
        path.write_bytes(PNG)
        restored = await self.client.post('/backup/restore', json=snapshot)
        self.assertEqual(restored.status_code, 200, restored.text)
        self.assertEqual((await self.client.get(f'/drafts/{draft_id}')).json()['image_ids'], [image_id])
        self.assertEqual((await self.client.get(f'/images/{image_id}/content')).content, PNG)
        published = await self.client.post('/publish/records', json={'draft_id': draft_id, 'xhs_post_url': 'https://www.xiaohongshu.com/explore/test'})
        self.assertEqual(published.status_code, 201, published.text)
        self.assertEqual((await self.client.delete(f'/images/{image_id}')).status_code, 409)
        self.assertEqual(path.read_bytes(), PNG)
