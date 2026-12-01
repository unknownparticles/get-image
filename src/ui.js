import { loadThemePreference, saveThemePreference } from './storage.js';

export const $ = (sel, ctx = document) => ctx.querySelector(sel);
export const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));

export function createEl(tag, attrs = {}, children = []) {
  const el = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null) continue;
    if (key === 'className') {
      el.className = val;
    } else if (key === 'textContent') {
      el.textContent = val;
    } else if (key === 'dataset' && typeof val === 'object') {
      for (const [dKey, dVal] of Object.entries(val)) {
        el.dataset[dKey] = String(dVal);
      }
    } else if (key.startsWith('on') && typeof val === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), val);
    } else {
      el.setAttribute(key, String(val));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

export function createSvgIcon(pathD, className = 'h-4 w-4', strokeWidth = '1.5') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', strokeWidth);
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('d', pathD);
  svg.appendChild(path);
  return svg;
}

export function showToast(message, type = 'info') {
  let container = $('#toast-container');
  if (!container) {
    container = createEl('div', { id: 'toast-container', 'aria-live': 'polite' });
    document.body.appendChild(container);
  }
  const toast = createEl('div', {
    className: 'toast toast-' + type,
    textContent: String(message || '')
  });
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('toast-visible'));
  setTimeout(() => {
    toast.classList.remove('toast-visible');
    toast.addEventListener('transitionend', () => toast.remove(), { once: true });
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}

export function showConfirm(title, message, confirmLabel = '确认清空') {
  return new Promise((resolve) => {
    const overlay = createEl('div', { className: 'confirm-overlay', role: 'dialog', 'aria-modal': 'true' });
    const backdrop = createEl('div', { className: 'confirm-backdrop' });
    const icon = createEl('div', { className: 'confirm-icon' }, [
      createSvgIcon(
        'M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z',
        'h-6 w-6',
        '2'
      )
    ]);
    const titleEl = createEl('h3', { className: 'confirm-title', textContent: title });
    const msgEl = createEl('p', { className: 'confirm-message', textContent: message });
    const cancelBtn = createEl('button', {
      type: 'button',
      className: 'confirm-btn confirm-btn-cancel',
      textContent: '取消'
    });
    const confirmBtn = createEl('button', {
      type: 'button',
      className: 'confirm-btn confirm-btn-confirm',
      textContent: confirmLabel
    });
    const dialog = createEl('div', { className: 'confirm-dialog' }, [
      icon,
      titleEl,
      msgEl,
      createEl('div', { className: 'confirm-actions' }, [cancelBtn, confirmBtn])
    ]);

    overlay.append(backdrop, dialog);
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('confirm-active'));

    let closed = false;
    function close(result) {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeyDown);
      overlay.classList.remove('confirm-active');
      setTimeout(() => overlay.remove(), 250);
      resolve(result);
    }

    function onKeyDown(e) {
      if (e.key === 'Escape') close(false);
    }

    backdrop.addEventListener('click', () => close(false));
    cancelBtn.addEventListener('click', () => close(false));
    confirmBtn.addEventListener('click', () => close(true));
    document.addEventListener('keydown', onKeyDown);
    confirmBtn.focus();
  });
}

export function showImageLightbox(imageSrc, downloadExt = 'png') {
  const existing = $('#image-lightbox');
  if (existing) existing.remove();

  const overlay = createEl('div', {
    id: 'image-lightbox',
    className: 'lightbox-overlay',
    role: 'dialog',
    'aria-modal': 'true'
  });
  const backdrop = createEl('div', { className: 'lightbox-backdrop' });
  const img = createEl('img', { src: imageSrc, alt: '图片预览', className: 'lightbox-image' });
  const closeBtn = createEl('button', {
    type: 'button',
    className: 'lightbox-close',
    title: '关闭',
    textContent: '×'
  });
  const downloadBtn = createEl(
    'button',
    { type: 'button', className: 'lightbox-download', title: '下载' },
    [
      createSvgIcon(
        'M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3',
        'h-5 w-5'
      )
    ]
  );

  const container = createEl('div', { className: 'lightbox-container' }, [img, closeBtn, downloadBtn]);
  overlay.append(backdrop, container);
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('lightbox-active'));

  const closeLightbox = () => {
    document.removeEventListener('keydown', handleEscape);
    overlay.classList.remove('lightbox-active');
    setTimeout(() => overlay.remove(), 300);
  };

  const handleEscape = (e) => {
    if (e.key === 'Escape') closeLightbox();
  };

  backdrop.addEventListener('click', closeLightbox);
  closeBtn.addEventListener('click', closeLightbox);
  downloadBtn.addEventListener('click', () => {
    triggerImageDownload(imageSrc, 'get-image-' + Date.now() + '.' + downloadExt);
    showToast('开始下载图片', 'success');
  });
  document.addEventListener('keydown', handleEscape);
}

export function triggerImageDownload(src, filename) {
  const a = document.createElement('a');
  a.href = src;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function initThemeManager(toggleButton) {
  const root = document.documentElement;
  let preference = loadThemePreference(); // 'auto' | 'light' | 'dark'

  function getSystemDark() {
    try {
      return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch {
      return false;
    }
  }

  function getParentDark() {
    try {
      if (window.parent && window.parent !== window) {
        const parentDoc = window.parent.document;
        const parentTheme = parentDoc.documentElement.getAttribute('data-theme');
        if (parentTheme) return parentTheme === 'dark';
        const parentCS = window.parent.getComputedStyle(parentDoc.documentElement);
        if (parentCS.colorScheme && parentCS.colorScheme.includes('dark')) return true;
        const parentBg = parentCS.backgroundColor;
        const match = parentBg && parentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (match) {
          const brightness =
            (parseInt(match[1], 10) * 299 +
              parseInt(match[2], 10) * 587 +
              parseInt(match[3], 10) * 114) /
            1000;
          return brightness < 128;
        }
      }
    } catch {
      // cross-origin iframe parent: rely on postMessage or prefers-color-scheme
    }
    return null;
  }

  function updateToggleButton(isDark) {
    if (!toggleButton) return;
    const labelMap = {
      auto: isDark ? '主题：跟随系统（深色）' : '主题：跟随系统（浅色）',
      light: '主题：浅色模式',
      dark: '主题：深色模式'
    };
    toggleButton.title = labelMap[preference] || '切换主题';
    toggleButton.setAttribute('aria-label', toggleButton.title);
    const labelEl = toggleButton.querySelector('.theme-label');
    if (labelEl) {
      labelEl.textContent = preference === 'auto' ? '自动' : preference === 'dark' ? '深色' : '浅色';
    }
  }

  function syncTheme() {
    let isDark;
    if (preference === 'dark') {
      isDark = true;
    } else if (preference === 'light') {
      isDark = false;
    } else {
      const parentDark = getParentDark();
      isDark = parentDark !== null ? parentDark : getSystemDark();
    }
    root.setAttribute('data-theme', isDark ? 'dark' : 'light');
    updateToggleButton(isDark);
  }

  syncTheme();

  if (toggleButton) {
    toggleButton.addEventListener('click', () => {
      const currentIsDark = root.getAttribute('data-theme') === 'dark';
      const systemIsDark = getSystemDark();
      if (preference === 'auto') {
        preference = currentIsDark ? 'light' : 'dark';
      } else if (preference === (systemIsDark ? 'dark' : 'light')) {
        preference = 'auto';
      } else {
        preference = currentIsDark ? 'light' : 'dark';
      }
      saveThemePreference(preference);
      syncTheme();
      showToast(
        preference === 'auto'
          ? '已切换为跟随系统/宿主主题'
          : preference === 'dark'
            ? '已切换为深色模式'
            : '已切换为浅色模式',
        'info'
      );
    });
  }

  try {
    if (window.parent && window.parent !== window) {
      const observer = new MutationObserver(syncTheme);
      observer.observe(window.parent.document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class', 'style']
      });
    }
  } catch {
    // cross-origin parent
  }

  window.addEventListener('message', (event) => {
    const theme = event?.data?.theme || event?.data?.data?.theme;
    if (theme === 'dark' || theme === 'light') {
      if (preference === 'auto') {
        root.setAttribute('data-theme', theme);
        updateToggleButton(theme === 'dark');
      }
    }
  });

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', syncTheme);
    else if (mq.addListener) mq.addListener(syncTheme);
  }

  window.addEventListener('focus', syncTheme);
}

export function initAdvancedPanels() {
  const panels = $$('.advanced-panel');
  if (!panels.length) return;

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration = 280;

  function setExpanded(details, expanded) {
    const summary = details.querySelector('summary');
    if (summary) summary.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  }

  function finishAnimation(body, callback) {
    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      body.removeEventListener('transitionend', onEnd);
      callback();
    };
    const onEnd = (event) => {
      if (event.target === body && event.propertyName === 'height') cleanup();
    };
    body.addEventListener('transitionend', onEnd);
    window.setTimeout(cleanup, duration + 60);
  }

  function openPanel(details, body) {
    details.open = true;
    setExpanded(details, true);
    body.style.paddingBottom = '0px';
    if (motionQuery.matches) {
      body.style.height = 'auto';
      body.style.opacity = '1';
      body.style.paddingBottom = '';
      return;
    }
    body.style.height = '0px';
    body.style.opacity = '0';
    body.style.transform = 'translateY(-6px)';
    body.dataset.animating = 'true';
    requestAnimationFrame(() => {
      body.style.paddingBottom = '';
      body.style.height = body.scrollHeight + 'px';
      body.style.opacity = '1';
      body.style.transform = 'translateY(0)';
    });
    finishAnimation(body, () => {
      body.dataset.animating = 'false';
      body.style.height = 'auto';
      body.style.paddingBottom = '';
      body.style.transform = '';
    });
  }

  function closePanel(details, body) {
    setExpanded(details, false);
    body.style.paddingBottom = window.getComputedStyle(body).paddingBottom;
    if (motionQuery.matches) {
      body.style.height = '0px';
      body.style.opacity = '0';
      details.open = false;
      body.style.paddingBottom = '';
      return;
    }
    body.style.height = body.scrollHeight + 'px';
    body.style.opacity = '1';
    body.dataset.animating = 'true';
    requestAnimationFrame(() => {
      body.style.height = '0px';
      body.style.opacity = '0';
      body.style.paddingBottom = '0px';
      body.style.transform = 'translateY(-6px)';
    });
    finishAnimation(body, () => {
      body.dataset.animating = 'false';
      details.open = false;
      body.style.paddingBottom = '';
      body.style.transform = '';
    });
  }

  panels.forEach((details) => {
    const summary = details.querySelector('summary');
    const body = details.querySelector('.advanced-body');
    if (!summary || !body) return;
    details.open = false;
    body.style.height = '0px';
    body.style.opacity = '0';
    summary.setAttribute('aria-expanded', 'false');
    summary.addEventListener('click', (event) => {
      event.preventDefault();
      if (body.dataset.animating === 'true') return;
      if (details.open) closePanel(details, body);
      else openPanel(details, body);
    });
  });
}
