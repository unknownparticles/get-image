import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractImageResult,
  fetchSub2APIKeys,
  generateWithConcurrency,
  getErrorHint,
  imageToImage,
  isRetryableError,
  maskSecret,
  textToImage
} from '../src/api-client.js';
import { buildSizeIntent } from '../src/size-intent.js';

test('maskSecret hides sensitive characters', () => {
  assert.equal(maskSecret(''), 'none');
  assert.equal(maskSecret('short'), '****');
  assert.equal(maskSecret('sk-1234567890abcdef'), 'sk-123****cdef');
});

test('extractImageResult handles SSE stream with output_item.done', () => {
  const sse = [
    'data: {"type":"response.created"}',
    'data: {"type":"response.image_generation_call.partial_image","partial_image_b64":"PARTIAL"}',
    'data: {"type":"response.output_item.done","item":{"type":"image_generation_call","result":"FINAL_B64","revised_prompt":"ok"}}',
    'data: [DONE]'
  ].join('\n');

  const res = extractImageResult(sse);
  assert.deepEqual(res, { imageB64: 'FINAL_B64', revisedPrompt: 'ok' });
});

test('extractImageResult falls back to partial image or JSON body', () => {
  const partialOnly = 'data: {"type":"response.image_generation_call.partial_image","partial_image_b64":"P123"}';
  assert.deepEqual(extractImageResult(partialOnly), { imageB64: 'P123', revisedPrompt: '' });

  const jsonBody = JSON.stringify({ data: [{ b64_json: 'IMG_B64', revised_prompt: 'rev' }] });
  assert.deepEqual(extractImageResult(jsonBody), { imageB64: 'IMG_B64', revisedPrompt: 'rev' });
});

test('isRetryableError and getErrorHint classify common upstream errors', () => {
  assert.equal(isRetryableError(new Error('HTTP 504 Gateway Time-out')), true);
  assert.equal(isRetryableError(new Error('invalid_api_key')), false);
  assert.match(getErrorHint({ httpStatus: 401, message: 'Unauthorized' }), /API 密钥/);
  assert.match(getErrorHint({ message: 'moderation_blocked' }), /内容审核/);
});

test('fetchSub2APIKeys calls /api/v1/keys with bearer token', async () => {
  let calledUrl = '';
  let calledAuth = '';
  const mockFetch = async (url, init) => {
    calledUrl = url;
    calledAuth = init.headers.Authorization;
    return {
      ok: true,
      json: async () => ({
        data: { items: [{ key: 'sk-test-1234', name: 'Main Pool' }] }
      })
    };
  };

  const keys = await fetchSub2APIKeys('https://sub2api.example.com/', 'tok-abc', mockFetch);
  assert.equal(calledUrl, 'https://sub2api.example.com/api/v1/keys');
  assert.equal(calledAuth, 'Bearer tok-abc');
  assert.deepEqual(keys, [{ value: 'sk-test-1234', label: 'Main Pool' }]);
});

test('textToImage falls back from Responses API 503 to Images API with background param', async () => {
  const requests = [];
  const mockFetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    if (url.endsWith('/v1/responses')) {
      return {
        ok: false,
        status: 503,
        text: async () => JSON.stringify({ error: { message: 'Responses unavailable' } })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ b64_json: 'FALLBACK_OK' }] })
    };
  };

  const result = await textToImage({
    prompt: 'a serene mountain lake',
    baseURL: 'https://api.example.com',
    apiKey: 'sk-test',
    imageModel: 'gpt-image-2',
    protocolMode: 'auto',
    sizeIntent: buildSizeIntent('1:1 正方形', '1k'),
    quality: 'high',
    background: 'transparent',
    outputFormat: 'png',
    fetchImpl: mockFetch
  });

  assert.equal(result.imageB64, 'FALLBACK_OK');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'https://api.example.com/v1/responses');
  assert.equal(requests[0].body.model, 'gpt-6.2-sol');
  assert.equal(requests[0].body.tools[0].background, 'transparent');
  assert.equal(requests[1].url, 'https://api.example.com/v1/images/generations');
  assert.equal(requests[1].body.background, 'transparent');
});

test('imageToImage supports direct images edit protocol', async () => {
  let calledUrl = '';
  const mockFetch = async (url, init) => {
    calledUrl = url;
    assert.ok(init.body instanceof FormData);
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ b64_json: 'EDITED_OK' }] })
    };
  };

  const res = await imageToImage({
    prompt: 'turn into watercolor',
    sourceImages: ['data:image/png;base64,iVBORw0KGgo='],
    baseURL: 'https://api.example.com',
    apiKey: 'sk-test',
    imageModel: 'gpt-image-2',
    protocolMode: 'images',
    sizeIntent: buildSizeIntent('自动生成', 'auto'),
    quality: 'auto',
    background: 'auto',
    outputFormat: 'png',
    fetchImpl: mockFetch
  });

  assert.equal(calledUrl, 'https://api.example.com/v1/images/edits');
  assert.equal(res.imageB64, 'EDITED_OK');
});

test('generateWithConcurrency preserves order and captures per-task errors', async () => {
  const tasks = [
    async () => ({ imageB64: 'A' }),
    async () => {
      throw new Error('boom');
    },
    async () => ({ imageB64: 'C' })
  ];

  const results = await generateWithConcurrency(tasks, 2);
  assert.equal(results[0].imageB64, 'A');
  assert.equal(results[1].error.message, 'boom');
  assert.equal(results[2].imageB64, 'C');
});
