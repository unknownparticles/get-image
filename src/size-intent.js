/**
 * SizeIntent resolution & aspect-ratio calculation and model capability adaptation.
 */

export const SIZE_MATRIX = {
  '1:1': {
    '1k': [1024, 1024],
    '2k': [2048, 2048],
    '4k': [4096, 4096]
  },
  '4:3': {
    '1k': [1365, 1024],
    '2k': [2730, 2048],
    '4k': [5461, 4096]
  },
  '3:4': {
    '1k': [1024, 1365],
    '2k': [2048, 2730],
    '4k': [4096, 5461]
  },
  '16:9': {
    '1k': [1536, 864],
    '2k': [2048, 1152],
    '4k': [3840, 2160]
  },
  '9:16': {
    '1k': [864, 1536],
    '2k': [1152, 2048],
    '4k': [2160, 3840]
  }
};

export const ASPECT_PROMPT_MAP = {
  '1:1': 'square composition',
  '4:3': 'landscape composition, 4:3 aspect ratio',
  '3:4': 'portrait composition, 3:4 aspect ratio',
  '16:9': 'cinematic wide composition, 16:9 aspect ratio',
  '9:16': 'vertical mobile composition, 9:16 aspect ratio'
};

export const RESOLUTION_PROMPT_MAP = {
  '1k': 'high detail',
  '2k': 'ultra detailed, high resolution',
  '4k': 'extremely detailed, 4k quality, ultra high resolution'
};

export function getGPTModelCapabilities(modelID) {
  const normalized = String(modelID || '').toLowerCase();

  if (normalized.startsWith('gpt-image') || normalized.startsWith('chatgpt-image')) {
    return {
      supportsSize: true,
      supportedSizes: ['1024x1024', '1536x1024', '1024x1536'],
      maxResolution: 1536
    };
  }

  if (normalized.startsWith('dall-e-3')) {
    return {
      supportsSize: true,
      supportedSizes: ['1024x1024', '1792x1024', '1024x1792'],
      maxResolution: 1792
    };
  }

  if (normalized.startsWith('dall-e-2')) {
    return {
      supportsSize: true,
      supportedSizes: ['256x256', '512x512', '1024x1024'],
      maxResolution: 1024
    };
  }

  return {
    supportsSize: true,
    supportedSizes: ['1024x1024', '1536x1024', '1024x1536'],
    maxResolution: 1536
  };
}

export function normalizeAspectKey(ratio) {
  const cleaned = String(ratio || '').replace(/\s*(正方形|横版|竖版)\s*/g, '').trim();
  return SIZE_MATRIX[cleaned] ? cleaned : '1:1';
}

export function buildSizeIntent(ratio, resolutionTier) {
  const isAutoRatio = !ratio || ratio === '自动生成' || ratio === 'auto';
  const isAutoTier = !resolutionTier || resolutionTier.toLowerCase() === 'auto';

  if (isAutoRatio && isAutoTier) {
    return {
      aspect: 'auto',
      resolution: 'auto',
      width: null,
      height: null,
      size: 'auto',
      aspectRatio: null,
      promptEnhancement: ''
    };
  }

  const aspectKey = isAutoRatio ? '1:1' : normalizeAspectKey(ratio);
  const resolutionKey = isAutoTier ? '1k' : resolutionTier.toLowerCase();

  const sizeEntry = SIZE_MATRIX[aspectKey]?.[resolutionKey];
  const width = sizeEntry ? sizeEntry[0] : 1024;
  const height = sizeEntry ? sizeEntry[1] : 1024;

  const aspectDesc = ASPECT_PROMPT_MAP[aspectKey] || '';
  const resolutionDesc = RESOLUTION_PROMPT_MAP[resolutionKey] || '';
  const promptEnhancement = [aspectDesc, resolutionDesc].filter(Boolean).join(', ');

  return {
    aspect: aspectKey,
    resolution: resolutionKey,
    width,
    height,
    size: `${width}x${height}`,
    aspectRatio: `${width}:${height}`,
    promptEnhancement
  };
}

export function resolveModelSize(sizeIntent, modelID) {
  const capabilities = getGPTModelCapabilities(modelID);

  if (sizeIntent.size === 'auto') {
    return { size: 'auto', downgraded: false };
  }

  if (capabilities.supportedSizes.includes(sizeIntent.size)) {
    return { size: sizeIntent.size, downgraded: false };
  }

  // For OpenAI image models that enforce discrete exact sizes, pick the closest supported aspect/size
  // when scaling to 64px multiples could produce unsupported dimensions on strict endpoints, OR align to 64
  // while keeping aspect ratio. Wait: let's check what OpenAI Images API vs Responses API supports:
  // gpt-image-1/1.5/2 supports 1024x1024, 1536x1024, 1024x1536, auto; dall-e-3 supports 1024x1024, 1792x1024, 1024x1792.
  // We preserve exact upstream 64-aligned scaling for tool.size, and also expose nearestDiscreteSize for strict Images API fallback.
  const scale = Math.min(
    capabilities.maxResolution / sizeIntent.width,
    capabilities.maxResolution / sizeIntent.height,
    1
  );
  const scaledWidth = Math.floor(sizeIntent.width * scale);
  const scaledHeight = Math.floor(sizeIntent.height * scale);
  const roundTo64 = (n) => Math.max(256, Math.round(n / 64) * 64);
  const alignedSize = `${roundTo64(scaledWidth)}x${roundTo64(scaledHeight)}`;

  return {
    size: alignedSize,
    downgraded: alignedSize !== sizeIntent.size
  };
}

export function resolveImagesAPISize(sizeIntent, modelID) {
  const capabilities = getGPTModelCapabilities(modelID);
  if (sizeIntent.size === 'auto') {
    return '1024x1024';
  }
  if (capabilities.supportedSizes.includes(sizeIntent.size)) {
    return sizeIntent.size;
  }
  // Pick closest supported aspect ratio from capabilities.supportedSizes
  const targetRatio = sizeIntent.width / sizeIntent.height;
  let best = capabilities.supportedSizes[0];
  let bestDiff = Infinity;
  for (const candidate of capabilities.supportedSizes) {
    const [w, h] = candidate.split('x').map(Number);
    const diff = Math.abs(w / h - targetRatio);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidate;
    }
  }
  return best;
}

export function applySizeIntentToTool(tool, sizeIntent, modelID) {
  const resolved = resolveModelSize(sizeIntent, modelID);
  tool.size = resolved.size;
  return tool;
}

export function enhancePromptWithSizeIntent(prompt, sizeIntent) {
  if (!sizeIntent.promptEnhancement) return prompt;

  const lowerPrompt = String(prompt || '').toLowerCase();
  const skipKeywords = ['aspect ratio', 'resolution', 'composition', 'detail', '4k', '2k', '1k'];
  const hasExistingSizeHint = skipKeywords.some((kw) => lowerPrompt.includes(kw));

  if (hasExistingSizeHint) return prompt;

  return `${prompt}, ${sizeIntent.promptEnhancement}`;
}
