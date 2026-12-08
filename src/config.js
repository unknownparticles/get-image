/**
 * Shared constants, option catalogs, and URL parameter parsers for get-image.
 */

export const PRICE_PER_IMAGE = 0.06;
export const MAX_HISTORY_ITEMS = 30;
export const MAX_REFERENCE_IMAGES = 4;
export const MAX_REFERENCE_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_BATCH_COUNT = 5;

export const DEFAULT_API_CONFIG = {
  baseURL: 'https://api.openai.com',
  protocolMode: 'auto', // 'auto' | 'responses' | 'images'
  responsesModel: 'gpt-6.2-sol',
  rememberKey: false
};

export const MODEL_OPTIONS = [
  { value: 'gpt-image-2', label: 'gpt-image-2' },
  { value: 'gpt-image-1.5', label: 'gpt-image-1.5' },
  { value: 'gpt-image-1', label: 'gpt-image-1' },
  { value: 'dall-e-3', label: 'dall-e-3' },
  { value: 'dall-e-2', label: 'dall-e-2' }
];

export const QUALITY_OPTIONS = [
  { value: 'auto', label: '自动' },
  { value: 'low', label: '低' },
  { value: 'medium', label: '中' },
  { value: 'high', label: '高' }
];

export const BACKGROUND_OPTIONS = [
  { value: 'auto', label: '自动' },
  { value: 'transparent', label: '透明' },
  { value: 'opaque', label: '不透明' }
];

export const FORMAT_OPTIONS = [
  { value: 'png', label: 'PNG' },
  { value: 'webp', label: 'WebP' },
  { value: 'jpeg', label: 'JPEG' }
];

export const PROTOCOL_OPTIONS = [
  { value: 'auto', label: '自动（Responses API 优先，失败回退 Images API）' },
  { value: 'images', label: '仅 Images API（/v1/images/generations & edits）' },
  { value: 'responses', label: '仅 Responses API（/v1/responses）' }
];

export const RESOLUTION_TIERS = [
  { value: 'auto', label: '自动' },
  { value: '1k', label: '1K' },
  { value: '2k', label: '2K' },
  { value: '4k', label: '4K' }
];

export const ASPECT_RATIOS = [
  { value: '自动生成', label: '自动生成', width: 26, height: 26, isAuto: true },
  { value: '1:1 正方形', label: '1:1 正方形', width: 26, height: 26, isAuto: false },
  { value: '16:9 横版', label: '16:9 横版', width: 26, height: 15, isAuto: false },
  { value: '4:3 横版', label: '4:3 横版', width: 26, height: 20, isAuto: false },
  { value: '3:4 竖版', label: '3:4 竖版', width: 20, height: 26, isAuto: false },
  { value: '9:16 竖版', label: '9:16 竖版', width: 15, height: 26, isAuto: false }
];

export const PROMPT_CHIPS = [
  '赛博朋克城市夜景，霓虹雨夜，电影感光影，8k',
  '一只金色胖胖大柴犬坐在办公桌前，油画质感',
  '极简几何海报，蓝橙配色，主体是一只慵懒的猫',
  '童话风格蘑菇屋，黄昏光线，柔和景深',
  '日系动漫少女，樱花飘落，柔和光线，细腻画风',
  '水彩风格山水画，雾气缭绕，远山如黛',
  '未来科技城市，飞行汽车，全息广告牌',
  '复古胶片风格人像，暖色调，颗粒质感'
];

export function cleanText(value) {
  return String(value || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/`/g, '')
    .trim();
}

export function cleanURL(value) {
  const raw = cleanText(value);
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.origin;
  } catch {
    return raw.replace(/\s/g, '').replace(/\/+$/, '');
  }
}

export function parseIframeParams(search = '') {
  const params = new URLSearchParams(search);
  const token = cleanText(params.get('token'));
  const srcHost = cleanURL(params.get('src_host'));
  const userId = cleanText(params.get('user_id'));
  const uiMode = cleanText(params.get('ui_mode'));

  return {
    token,
    srcHost,
    userId,
    uiMode,
    isEmbedded: uiMode === 'embedded' || Boolean(token && srcHost)
  };
}

export function formatEstimatedCost(count) {
  const safeCount = Math.max(1, Math.min(MAX_BATCH_COUNT, Number(count) || 1));
  return '$' + (PRICE_PER_IMAGE * safeCount).toFixed(2);
}
