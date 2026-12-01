import { DEFAULT_API_CONFIG, MAX_HISTORY_ITEMS } from './config.js';

export const HISTORY_KEY = 'get_image_history';
export const CONFIG_KEY = 'get_image_api_config';
export const SESSION_KEY_STORAGE = 'get_image_session_api_key';
export const LOCAL_KEY_STORAGE = 'get_image_saved_api_key';
export const THEME_KEY = 'get_image_theme';

function safeGetStorage(kind) {
  try {
    return kind === 'session' ? globalThis.sessionStorage : globalThis.localStorage;
  } catch {
    return null;
  }
}

function isQuotaError(err) {
  return Boolean(err && (err.name === 'QuotaExceededError' || err.code === 22));
}

export function getHistory(storage = safeGetStorage('local')) {
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHistoryList(items, storage = safeGetStorage('local')) {
  if (!storage) return false;
  const list = items.slice(0, MAX_HISTORY_ITEMS);

  while (list.length > 0) {
    try {
      storage.setItem(HISTORY_KEY, JSON.stringify(list));
      return true;
    } catch (err) {
      if (isQuotaError(err) && list.length > 1) {
        list.pop();
      } else {
        return false;
      }
    }
  }

  try {
    storage.setItem(HISTORY_KEY, '[]');
    return true;
  } catch {
    return false;
  }
}

export function addHistoryEntry(entry, storage = safeGetStorage('local')) {
  const history = getHistory(storage);
  history.unshift(entry);
  return saveHistoryList(history, storage);
}

export function removeHistoryEntry(id, storage = safeGetStorage('local')) {
  const history = getHistory(storage).filter((item) => item.id !== id);
  saveHistoryList(history, storage);
  return history;
}

export function clearHistory(storage = safeGetStorage('local')) {
  if (!storage) return;
  try {
    storage.removeItem(HISTORY_KEY);
  } catch {
    // ignore storage failures
  }
}

export function loadApiSettings(
  localStore = safeGetStorage('local'),
  sessionStore = safeGetStorage('session')
) {
  let config = { ...DEFAULT_API_CONFIG };
  if (localStore) {
    try {
      const raw = JSON.parse(localStore.getItem(CONFIG_KEY) || '{}');
      if (raw && typeof raw === 'object') {
        config = {
          ...config,
          baseURL: typeof raw.baseURL === 'string' && raw.baseURL ? raw.baseURL : config.baseURL,
          protocolMode: ['auto', 'responses', 'images'].includes(raw.protocolMode)
            ? raw.protocolMode
            : config.protocolMode,
          responsesModel:
            typeof raw.responsesModel === 'string' && raw.responsesModel
              ? raw.responsesModel
              : config.responsesModel,
          rememberKey: Boolean(raw.rememberKey)
        };
      }
    } catch {
      // ignore invalid stored JSON
    }
  }

  let apiKey = '';
  if (sessionStore) {
    apiKey = sessionStore.getItem(SESSION_KEY_STORAGE) || '';
  }
  if (!apiKey && config.rememberKey && localStore) {
    apiKey = localStore.getItem(LOCAL_KEY_STORAGE) || '';
  }

  return { ...config, apiKey };
}

export function saveApiSettings(
  settings,
  localStore = safeGetStorage('local'),
  sessionStore = safeGetStorage('session')
) {
  const normalized = {
    baseURL: String(settings.baseURL || DEFAULT_API_CONFIG.baseURL).trim().replace(/\/+$/, ''),
    protocolMode: ['auto', 'responses', 'images'].includes(settings.protocolMode)
      ? settings.protocolMode
      : 'auto',
    responsesModel: String(settings.responsesModel || DEFAULT_API_CONFIG.responsesModel).trim(),
    rememberKey: Boolean(settings.rememberKey)
  };
  const apiKey = String(settings.apiKey || '').trim();

  if (localStore) {
    try {
      localStore.setItem(CONFIG_KEY, JSON.stringify(normalized));
      if (normalized.rememberKey && apiKey) {
        localStore.setItem(LOCAL_KEY_STORAGE, apiKey);
      } else {
        localStore.removeItem(LOCAL_KEY_STORAGE);
      }
    } catch {
      // ignore storage errors
    }
  }

  if (sessionStore) {
    try {
      if (apiKey) {
        sessionStore.setItem(SESSION_KEY_STORAGE, apiKey);
      } else {
        sessionStore.removeItem(SESSION_KEY_STORAGE);
      }
    } catch {
      // ignore storage errors
    }
  }

  return { ...normalized, apiKey };
}

export function clearSavedApiKey(
  localStore = safeGetStorage('local'),
  sessionStore = safeGetStorage('session')
) {
  try {
    localStore?.removeItem(LOCAL_KEY_STORAGE);
    sessionStore?.removeItem(SESSION_KEY_STORAGE);
  } catch {
    // ignore
  }
}

export function loadThemePreference(storage = safeGetStorage('local')) {
  try {
    const val = storage?.getItem(THEME_KEY);
    return val === 'dark' || val === 'light' || val === 'auto' ? val : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveThemePreference(theme, storage = safeGetStorage('local')) {
  try {
    storage?.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
}
