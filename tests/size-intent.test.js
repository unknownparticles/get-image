import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applySizeIntentToTool,
  buildSizeIntent,
  enhancePromptWithSizeIntent,
  getGPTModelCapabilities,
  resolveImagesAPISize,
  resolveModelSize
} from '../src/size-intent.js';

test('buildSizeIntent returns auto when both ratio and tier are auto', () => {
  const intent = buildSizeIntent('自动生成', 'auto');
  assert.equal(intent.size, 'auto');
  assert.equal(intent.aspect, 'auto');
  assert.equal(intent.resolution, 'auto');
  assert.equal(intent.promptEnhancement, '');
});

test('buildSizeIntent computes 16:9 2K dimensions and prompt enhancement', () => {
  const intent = buildSizeIntent('16:9 横版', '2k');
  assert.equal(intent.aspect, '16:9');
  assert.equal(intent.resolution, '2k');
  assert.equal(intent.size, '2048x1152');
  assert.match(intent.promptEnhancement, /16:9 aspect ratio/);
  assert.match(intent.promptEnhancement, /high resolution/);
});

test('resolveModelSize downgrades 4K ratio proportionally aligned to 64px', () => {
  const intent = buildSizeIntent('16:9 横版', '4k');
  const resolved = resolveModelSize(intent, 'gpt-image-2');
  assert.equal(resolved.downgraded, true);
  assert.equal(resolved.size, '1536x896');
});

test('resolveImagesAPISize maps unsupported sizes to closest discrete supported size', () => {
  const intent = buildSizeIntent('16:9 横版', '2k');
  assert.equal(resolveImagesAPISize(intent, 'gpt-image-2'), '1536x1024');
  assert.equal(resolveImagesAPISize(intent, 'dall-e-3'), '1792x1024');
  assert.equal(resolveImagesAPISize(buildSizeIntent('自动生成', 'auto'), 'gpt-image-2'), '1024x1024');
});

test('applySizeIntentToTool mutates tool.size appropriately', () => {
  const tool = { size: 'auto' };
  applySizeIntentToTool(tool, buildSizeIntent('1:1 正方形', '1k'), 'gpt-image-1.5');
  assert.equal(tool.size, '1024x1024');
});

test('enhancePromptWithSizeIntent avoids duplicate keywords', () => {
  const intent = buildSizeIntent('16:9 横版', '2k');
  const raw = 'cyberpunk skyline';
  assert.match(enhancePromptWithSizeIntent(raw, intent), /cyberpunk skyline, cinematic wide composition/);

  const alreadySpecified = 'cyberpunk skyline, 16:9 aspect ratio, 4k';
  assert.equal(enhancePromptWithSizeIntent(alreadySpecified, intent), alreadySpecified);
});

test('getGPTModelCapabilities distinguishes dall-e-3 vs gpt-image', () => {
  assert.equal(getGPTModelCapabilities('dall-e-3').maxResolution, 1792);
  assert.equal(getGPTModelCapabilities('dall-e-2').maxResolution, 1024);
  assert.equal(getGPTModelCapabilities('gpt-image-2').maxResolution, 1536);
});
