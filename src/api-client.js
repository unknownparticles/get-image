import { DEFAULT_API_CONFIG, cleanText } from './config.js';
import {
  applySizeIntentToTool,
  enhancePromptWithSizeIntent,
  resolveImagesAPISize
} from './size-intent.js';

export const MAX_ATTEMPTS = 3;
export const RETRY_BACKOFF_MS = 15000;
export const MAX_CONCURRENT = 10;

const FALLBACK_STATUSES = new Set([404, 405, 501, 503]);

export function maskSecret(secret) {
  const s = String(secret || '');
  if (!s) return 'none';
  if (s.length <= 10) return '****';
  return s.slice(0, 6) + '****' + s.slice(-4);
}

export function normalizeBaseURL(baseURL) {
  return String(baseURL || '').trim().replace(/\/+$/, '');
}

export async function callSub2API(srcHost, token, path, fetchImpl = globalThis.fetch) {
  if (!token || !srcHost) return null;
  const url = new URL(path, normalizeBaseURL(srcHost) + '/').toString();
  const resp = await fetchImpl(url, {
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/json'
    },
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store'
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error('API ' + resp.status + ': ' + text);
  }
  return resp.json();
}

export async function fetchSub2APIKeys(srcHost, token, fetchImpl = globalThis.fetch) {
  const resp = await callSub2API(srcHost, token, '/api/v1/keys', fetchImpl);
  const items = resp?.data?.items || resp?.data || [];
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => item && cleanText(item.key))
    .map((item) => ({
      value: cleanText(item.key),
      label: cleanText(item.name || item.key || '未命名密钥')
    }));
}

export function isRetryableError(err) {
  const msg = String(err?.message || '').toLowerCase();
  if (msg.includes('service temporarily unavailable')) return true;
  if (msg.includes('524') || msg.includes('504') || msg.includes('gateway time-out')) return true;
  if (msg.includes('origin_gateway_timeout')) return true;
  if (msg.includes('api_error') || msg.includes('server_error')) return true;
  if (/http 50[234]/.test(msg) || /http 524/.test(msg)) return true;
  return false;
}

export function shouldFallbackToImagesAPI(err) {
  if (FALLBACK_STATUSES.has(err?.httpStatus)) return true;
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('responses') && (msg.includes('not supported') || msg.includes('unsupported'));
}

export function getErrorHint(err) {
  const msg = String(err?.message || '').toLowerCase();
  if (err?.httpStatus === 401 || msg.includes('invalid_api_key') || msg.includes('unauthorized')) {
    return 'API 密钥无效或未授权，请检查 API 配置';
  }
  if (msg.includes('moderation_blocked') || msg.includes('content_policy_violation')) {
    return '上游内容审核拦截，提示词可能包含违规内容';
  }
  if (msg.includes('rate_limit_exceeded') || err?.httpStatus === 429) {
    return '上游限速，请稍后再试';
  }
  if (msg.includes('insufficient_quota') || msg.includes('billing_hard_limit_reached')) {
    return '上游账户额度不足，请更换 API 密钥';
  }
  if (msg.includes('model_not_found')) {
    return '上游找不到指定模型，请检查模型配置';
  }
  if (msg.includes('service temporarily unavailable')) {
    return '服务暂时不可用，已自动重试';
  }
  if (msg.includes('524') || msg.includes('504') || msg.includes('gateway time-out')) {
    return '上游网关超时，生成可能仍在进行';
  }
  if (msg.includes('failed to fetch') || msg.includes('networkerror')) {
    return '网络请求失败，请检查 Base URL、网络连接或服务端 CORS 配置';
  }
  return '';
}

export function walkForImageCall(value) {
  if (!value) return null;
  if (Array.isArray(value)) {
    for (const child of value) {
      const found = walkForImageCall(child);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === 'object') {
    if (value.type === 'image_generation_call' && value.result) return value;
    for (const child of Object.values(value)) {
      const found = walkForImageCall(child);
      if (found) return found;
    }
  }
  return null;
}

export function extractImageResult(raw) {
  if (!raw) return null;
  let partialB64 = '';
  let partialPrompt = '';

  for (const line of String(raw).split(/\r?\n/)) {
    if (!line.startsWith('data: ')) continue;
    const payload = line.slice(6).trim();
    if (!payload || payload === '[DONE]') continue;

    let event;
    try {
      event = JSON.parse(payload);
    } catch {
      continue;
    }

    if (event.type === 'response.image_generation_call.partial_image' && event.partial_image_b64) {
      partialB64 = event.partial_image_b64;
      partialPrompt = event.revised_prompt || partialPrompt;
      continue;
    }

    if (event.type === 'response.output_item.done' && event.item?.type === 'image_generation_call') {
      if (event.item.result) {
        return {
          imageB64: event.item.result,
          revisedPrompt: event.item.revised_prompt || ''
        };
      }
      if (partialB64) {
        return { imageB64: partialB64, revisedPrompt: partialPrompt };
      }
    }
  }

  try {
    const parsed = JSON.parse(raw);
    const found = walkForImageCall(parsed);
    if (found?.result) {
      return { imageB64: found.result, revisedPrompt: found.revised_prompt || '' };
    }
    const first = parsed?.data?.[0];
    if (first?.b64_json) {
      return { imageB64: first.b64_json, revisedPrompt: first.revised_prompt || '' };
    }
    if (first?.url) {
      return { imageUrl: first.url, revisedPrompt: first.revised_prompt || '' };
    }
  } catch {
    // non-JSON SSE stream
  }

  if (partialB64) {
    return { imageB64: partialB64, revisedPrompt: partialPrompt };
  }

  return null;
}

async function parseErrorResponse(response) {
  const errText = await response.text();
  let msg = 'HTTP ' + response.status;
  try {
    const errJson = JSON.parse(errText);
    msg = errJson.error?.message || errJson.message || msg;
  } catch {
    if (errText) msg = msg + ': ' + errText.slice(0, 160);
  }
  const err = new Error(msg);
  err.httpStatus = response.status;
  return err;
}

const SSE_PROGRESS_MAP = {
  'response.created': '请求已创建',
  'response.in_progress': '模型处理中',
  'response.image_generation_call.in_progress': '图片工具已启动',
  'response.image_generation_call.generating': '图片正在生成',
  'response.image_generation_call.partial_image': '已收到图片数据片段',
  'response.output_item.done': '图片生成完成',
  'response.completed': '接口已完成'
};

export async function requestResponsesAPI(
  baseURL,
  apiKey,
  requestBody,
  onProgress,
  { fetchImpl = globalThis.fetch, retryBackoffMs = RETRY_BACKOFF_MS, maxAttempts = MAX_ATTEMPTS } = {}
) {
  let lastError;
  const fullURL = normalizeBaseURL(baseURL) + '/v1/responses';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (attempt > 1 && onProgress) {
        onProgress('第 ' + attempt + ' 次重试中...');
      }

      const response = await fetchImpl(fullURL, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json'
        },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        throw await parseErrorResponse(response);
      }

      if (!response.body) {
        const raw = await response.text();
        return extractImageResult(raw);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let raw = '';
      let pending = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        raw += chunk;
        pending += chunk;

        let newline = pending.indexOf('\n');
        while (newline >= 0) {
          const line = pending.slice(0, newline).replace(/\r$/, '');
          pending = pending.slice(newline + 1);
          if (line.startsWith('data: ')) {
            const payload = line.slice(6).trim();
            if (payload && payload !== '[DONE]') {
              try {
                const evt = JSON.parse(payload);
                const desc = SSE_PROGRESS_MAP[evt.type];
                if (desc && onProgress) onProgress(desc);
              } catch {
                // ignore malformed SSE chunk
              }
            }
          }
          newline = pending.indexOf('\n');
        }
      }

      return extractImageResult(raw);
    } catch (err) {
      lastError = err;
      if (shouldFallbackToImagesAPI(err)) throw err;
      if (attempt < maxAttempts && isRetryableError(err)) {
        if (onProgress) {
          onProgress(
            '服务暂时不可用，' +
              Math.round(retryBackoffMs / 1000) +
              '秒后重试 (' +
              attempt +
              '/' +
              maxAttempts +
              ')'
          );
        }
        await new Promise((resolve) => setTimeout(resolve, retryBackoffMs));
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

function parseImagesResponseData(data, endpointName) {
  const first = data?.data?.[0];
  if (first?.b64_json) {
    return { imageB64: first.b64_json, revisedPrompt: first.revised_prompt || '' };
  }
  if (first?.url) {
    return { imageUrl: first.url, revisedPrompt: first.revised_prompt || '' };
  }
  throw new Error(endpointName + ' 未返回可用图片数据');
}

export async function requestImagesAPI(
  baseURL,
  apiKey,
  requestBody,
  onProgress,
  fetchImpl = globalThis.fetch
) {
  const fullURL = normalizeBaseURL(baseURL) + '/v1/images/generations';
  if (onProgress) onProgress('正在调用 Images API 生成...');

  const response = await fetchImpl(fullURL, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(requestBody)
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const data = await response.json();
  return parseImagesResponseData(data, 'Images API');
}

export async function requestImagesEditAPI(
  baseURL,
  apiKey,
  formData,
  onProgress,
  fetchImpl = globalThis.fetch
) {
  const fullURL = normalizeBaseURL(baseURL) + '/v1/images/edits';
  if (onProgress) onProgress('正在调用 Images Edit API 生成...');

  const response = await fetchImpl(fullURL, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + apiKey
    },
    body: formData
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const data = await response.json();
  return parseImagesResponseData(data, 'Images Edit API');
}

export function dataUrlToBlob(dataURL) {
  const commaIdx = dataURL.indexOf(',');
  const header = dataURL.slice(0, commaIdx);
  const base64Part = dataURL.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
  const ext = mimeType.split('/')[1] || 'png';
  const binary = atob(base64Part);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mimeType }), ext };
}

function buildImageToolConfig({ imageModel, action, sizeIntent, quality, background, outputFormat }) {
  const tool = {
    type: 'image_generation',
    model: imageModel || 'gpt-image-2',
    action,
    size: 'auto',
    quality: quality || 'auto',
    output_format: outputFormat || 'png',
    moderation: 'low',
    partial_images: 0
  };
  if (background && background !== 'auto') {
    tool.background = background;
  }
  applySizeIntentToTool(tool, sizeIntent, imageModel);
  return tool;
}

function buildImagesFallbackBody({
  prompt,
  imageModel,
  sizeIntent,
  quality,
  background,
  outputFormat
}) {
  const model = imageModel || 'gpt-image-2';
  const isGPTImage = model.toLowerCase().startsWith('gpt-image');
  const body = {
    model,
    prompt,
    n: 1,
    size: resolveImagesAPISize(sizeIntent, model)
  };
  if (isGPTImage) {
    body.quality = quality || 'auto';
    body.output_format = outputFormat || 'png';
    if (background && background !== 'auto') {
      body.background = background;
    }
  } else {
    if (quality === 'high') body.quality = 'hd';
    body.response_format = 'b64_json';
  }
  return body;
}

export async function textToImage({
  prompt,
  baseURL,
  apiKey,
  imageModel,
  responsesModel = DEFAULT_API_CONFIG.responsesModel,
  protocolMode = 'auto',
  sizeIntent,
  quality,
  background = 'auto',
  outputFormat,
  onProgress,
  fetchImpl = globalThis.fetch
}) {
  const tool = buildImageToolConfig({
    imageModel,
    action: 'generate',
    sizeIntent,
    quality,
    background,
    outputFormat
  });
  const enhancedPrompt = enhancePromptWithSizeIntent(prompt, sizeIntent);

  if (protocolMode === 'images') {
    const imagesBody = buildImagesFallbackBody({
      prompt: enhancedPrompt,
      imageModel,
      sizeIntent,
      quality,
      background,
      outputFormat
    });
    return requestImagesAPI(baseURL, apiKey, imagesBody, onProgress, fetchImpl);
  }

  const responsesBody = {
    model: responsesModel || DEFAULT_API_CONFIG.responsesModel,
    instructions:
      'You are a tool runner. Pass the user prompt to image_generation VERBATIM. DO NOT rewrite, expand, polish, or revise it in any way. Use the exact text the user gave.',
    input: [{ role: 'user', content: [{ type: 'input_text', text: enhancedPrompt }] }],
    tools: [tool],
    tool_choice: { type: 'image_generation' },
    store: false,
    stream: true
  };

  try {
    const result = await requestResponsesAPI(baseURL, apiKey, responsesBody, onProgress, {
      fetchImpl
    });
    if (!result && protocolMode === 'auto') {
      const imagesBody = buildImagesFallbackBody({
        prompt: enhancedPrompt,
        imageModel,
        sizeIntent,
        quality,
        background,
        outputFormat
      });
      return requestImagesAPI(baseURL, apiKey, imagesBody, onProgress, fetchImpl);
    }
    return result;
  } catch (err) {
    if (protocolMode === 'auto' && shouldFallbackToImagesAPI(err)) {
      const imagesBody = buildImagesFallbackBody({
        prompt: enhancedPrompt,
        imageModel,
        sizeIntent,
        quality,
        background,
        outputFormat
      });
      return requestImagesAPI(baseURL, apiKey, imagesBody, onProgress, fetchImpl);
    }
    throw err;
  }
}

export async function imageToImage({
  prompt,
  sourceImages,
  baseURL,
  apiKey,
  imageModel,
  responsesModel = DEFAULT_API_CONFIG.responsesModel,
  protocolMode = 'auto',
  sizeIntent,
  quality,
  background = 'auto',
  outputFormat,
  onProgress,
  fetchImpl = globalThis.fetch
}) {
  const tool = buildImageToolConfig({
    imageModel,
    action: 'edit',
    sizeIntent,
    quality,
    background,
    outputFormat
  });
  const enhancedPrompt = enhancePromptWithSizeIntent(prompt, sizeIntent);

  const buildEditForm = () => {
    const form = new FormData();
    sourceImages.forEach((dataURL, i) => {
      const { blob, ext } = dataUrlToBlob(dataURL);
      form.append(i === 0 ? 'image' : 'image[]', blob, 'source-' + (i + 1) + '.' + ext);
    });
    const model = imageModel || 'gpt-image-2';
    form.append('prompt', enhancedPrompt);
    form.append('model', model);
    form.append('n', '1');
    form.append('size', resolveImagesAPISize(sizeIntent, model));
    if (model.toLowerCase().startsWith('gpt-image')) {
      form.append('quality', quality || 'auto');
      form.append('output_format', outputFormat || 'png');
      if (background && background !== 'auto') {
        form.append('background', background);
      }
    } else {
      form.append('response_format', 'b64_json');
    }
    return form;
  };

  if (protocolMode === 'images') {
    return requestImagesEditAPI(baseURL, apiKey, buildEditForm(), onProgress, fetchImpl);
  }

  const content = [{ type: 'input_text', text: enhancedPrompt }];
  for (const dataURL of sourceImages) {
    content.push({ type: 'input_image', image_url: dataURL });
  }

  const responsesBody = {
    model: responsesModel || DEFAULT_API_CONFIG.responsesModel,
    instructions:
      'You are a tool runner. Pass the user prompt to image_generation VERBATIM. DO NOT rewrite, expand, polish, or revise it in any way. Use the exact text the user gave.',
    input: [{ role: 'user', content }],
    tools: [tool],
    tool_choice: { type: 'image_generation' },
    store: false,
    stream: true
  };

  try {
    const result = await requestResponsesAPI(baseURL, apiKey, responsesBody, onProgress, {
      fetchImpl
    });
    if (!result && protocolMode === 'auto') {
      return requestImagesEditAPI(baseURL, apiKey, buildEditForm(), onProgress, fetchImpl);
    }
    return result;
  } catch (err) {
    if (protocolMode === 'auto' && shouldFallbackToImagesAPI(err)) {
      return requestImagesEditAPI(baseURL, apiKey, buildEditForm(), onProgress, fetchImpl);
    }
    throw err;
  }
}

export async function generateWithConcurrency(tasks, maxConcurrent = MAX_CONCURRENT, onProgress) {
  const results = new Array(tasks.length);
  let completedCount = 0;
  let nextIndex = 0;

  function reportProgress() {
    if (onProgress) {
      onProgress('已完成 ' + completedCount + '/' + tasks.length + ' 张图片');
    }
  }

  async function runTask(index) {
    try {
      results[index] = await tasks[index]();
    } catch (err) {
      results[index] = { error: err, index };
    } finally {
      completedCount++;
      reportProgress();
    }
  }

  const workers = [];
  const concurrentCount = Math.max(1, Math.min(maxConcurrent, tasks.length));

  for (let i = 0; i < concurrentCount; i++) {
    workers.push(
      (async () => {
        while (nextIndex < tasks.length) {
          const currentIndex = nextIndex++;
          await runTask(currentIndex);
        }
      })()
    );
  }

  await Promise.all(workers);
  return results;
}
