from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
from anthropic import APITimeoutError

from tests.support import DatabaseTestCase


class XhsCopyTests(DatabaseTestCase):
    materials = [{'title': '周末阅读', 'content': '第二天又读了两页，把最有意思的句子记了下来。'}]

    async def test_returns_one_title_and_body_with_one_model_request(self):
        generated = SimpleNamespace(stop_reason='end_turn', content=[
            SimpleNamespace(type='text', text='```json\n{"title":"周末读书小记","content":"从两页开始，记一句喜欢的话。"}\n```'),
        ])
        create = AsyncMock(return_value=generated)
        with patch('app.services.ai_service.AsyncAnthropic', return_value=SimpleNamespace(messages=SimpleNamespace(create=create))) as provider:
            response = await self.client.post('/ai/xhs-copy', json={'materials': self.materials + [{'title': '随手记录', 'content': '随手记一句，方便下次复读。'}]})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json(), {'title': '周末读书小记', 'content': '从两页开始，记一句喜欢的话。'})
        self.assertEqual(provider.call_args.kwargs['max_retries'], 0)
        create.assert_awaited_once()
        sent = create.call_args.kwargs['messages'][0]['content']
        self.assertIn('周末阅读', sent)
        self.assertIn('随手记录', sent)

    async def test_rejects_incomplete_model_response_without_retry(self):
        create = AsyncMock(return_value=SimpleNamespace(stop_reason='end_turn', content=[
            SimpleNamespace(type='text', text='{"title":"缺少正文"}'),
        ]))
        with patch('app.services.ai_service.AsyncAnthropic', return_value=SimpleNamespace(messages=SimpleNamespace(create=create))):
            response = await self.client.post('/ai/xhs-copy', json={'materials': self.materials})
        self.assertEqual(response.status_code, 502, response.text)
        create.assert_awaited_once()

    async def test_returns_readable_timeout_without_retry(self):
        create = AsyncMock(side_effect=APITimeoutError(request=httpx.Request('POST', 'https://model.test/messages')))
        with patch('app.services.ai_service.AsyncAnthropic', return_value=SimpleNamespace(messages=SimpleNamespace(create=create))):
            response = await self.client.post('/ai/xhs-copy', json={'materials': self.materials})
        self.assertEqual(response.status_code, 504, response.text)
        self.assertIn('超时', response.json()['detail'])
        create.assert_awaited_once()

    async def test_invalid_or_unauthenticated_input_never_calls_model(self):
        with patch('app.services.ai_service.AsyncAnthropic') as provider:
            for materials in ([], self.materials * 6, [{'title': '空白', 'content': '  '}], [{'title': '太长', 'content': '字' * 12_000}] * 2):
                response = await self.client.post('/ai/xhs-copy', json={'materials': materials})
                self.assertEqual(response.status_code, 422, response.text)
            response = await self.client.post('/ai/xhs-copy', headers={'Authorization': 'Bearer invalid-key'}, json={'materials': self.materials})
            self.assertEqual(response.status_code, 401, response.text)
            provider.assert_not_called()
