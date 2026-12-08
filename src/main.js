import {
  DEFAULT_API_CONFIG,
  FORMAT_OPTIONS,
  MAX_BATCH_COUNT,
  MAX_REFERENCE_FILE_BYTES,
  MAX_REFERENCE_IMAGES,
  MODEL_OPTIONS,
  PROMPT_CHIPS,
  QUALITY_OPTIONS,
  BACKGROUND_OPTIONS,
  formatEstimatedCost,
  parseIframeParams
} from './config.js';
import { buildSizeIntent, resolveModelSize } from './size-intent.js';
import {
  addHistoryEntry,
  clearHistory,
  clearSavedApiKey,
  getHistory,
  loadApiSettings,
  removeHistoryEntry,
  saveApiSettings
} from './storage.js';
import {
  MAX_CONCURRENT,
  fetchSub2APIKeys,
  generateWithConcurrency,
  getErrorHint,
  imageToImage,
  maskSecret,
  normalizeBaseURL,
  textToImage
} from './api-client.js';
import {
  $,
  $$,
  createEl,
  createSvgIcon,
  initAdvancedPanels,
  initThemeManager,
  showConfirm,
  showImageLightbox,
  showToast,
  triggerImageDownload
} from './ui.js';

const ICON_PATHS = {
  download:
    'M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3',
  zoom:
    'M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607zM10.5 7.5v6m3-3h-6',
  toImage:
    'M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 19.5h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5z',
  reuse:
    'M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182',
  sparkle:
    'M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z',
  error:
    'M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z',
  clock: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z'
};

function getFormatMime(fmt) {
  return fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

(() => {
  const iframeState = parseIframeParams(window.location.search);
  let apiSettings = loadApiSettings();
  let embeddedKeys = []; // [{ value, label }]

  const selectOptions = {
    'api-key': [],
    model: [...MODEL_OPTIONS, { value: '__custom__', label: '自定义模型 ID...' }],
    quality: QUALITY_OPTIONS,
    background: BACKGROUND_OPTIONS,
    format: FORMAT_OPTIONS
  };

  const panelControllers = new Map();
  let setModeFn = () => {};
  let imageReferenceController = null;

  // ------------------------------------------------------------
  // Theme & Tabs
  // ------------------------------------------------------------
  initThemeManager($('#theme-toggle-btn'));
  initAdvancedPanels();

  (() => {
    const modes = ['text', 'image', 'history'];
    const tabs = $$('.image-tabs .image-tab[data-mode]');
    const panels = $$('[data-panel]');
    if (!tabs.length || !panels.length) return;

    function setMode(mode, updateHash = false) {
      const next = modes.includes(mode) ? mode : modes[0];
      tabs.forEach((tab) => {
        const active = tab.dataset.mode === next;
        tab.classList.toggle('image-tab-active', active);
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
      });
      panels.forEach((panel) => {
        const active = panel.dataset.panel === next;
        panel.hidden = !active;
        panel.setAttribute('aria-hidden', active ? 'false' : 'true');
      });
      if (updateHash) {
        history.replaceState(null, '', '#' + next);
      }
    }

    setModeFn = setMode;
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => setMode(tab.dataset.mode, true));
    });

    const tabList = $('.image-tabs');
    if (tabList) {
      tabList.addEventListener('keydown', (e) => {
        if (!e.target.classList.contains('image-tab')) return;
        const current = tabs.findIndex((t) => t.classList.contains('image-tab-active'));
        let next = -1;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          next = (current + 1) % tabs.length;
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          next = (current - 1 + tabs.length) % tabs.length;
        } else if (e.key === 'Home') {
          e.preventDefault();
          next = 0;
        } else if (e.key === 'End') {
          e.preventDefault();
          next = tabs.length - 1;
        }
        if (next >= 0) {
          tabs[next].focus();
          setMode(tabs[next].dataset.mode, true);
        }
      });
    }

    const fromHash = location.hash.replace('#', '');
    const initial = modes.includes(fromHash) ? fromHash : 'text';
    setMode(initial, false);
  })();

  // ------------------------------------------------------------
  // Prompt Chips (rendered safely from config)
  // ------------------------------------------------------------
  $$('.prompt-chips').forEach((container) => {
    container.innerHTML = '';
    PROMPT_CHIPS.forEach((chipText) => {
      const btn = createEl('button', {
        type: 'button',
        className: 'prompt-chip',
        textContent: chipText
      });
      btn.addEventListener('click', () => {
        const field = btn.closest('.image-field');
        const textarea = field ? $('textarea.prompt-textarea', field) : null;
        if (textarea) {
          textarea.value = chipText;
          textarea.dispatchEvent(new Event('input'));
          textarea.focus();
        }
      });
      container.appendChild(btn);
    });
  });

  // ------------------------------------------------------------
  // Custom Select Dropdowns
  // ------------------------------------------------------------
  let openDropdown = null;

  function closeDropdown() {
    if (!openDropdown) return;
    openDropdown.classList.remove('select-open');
    const trigger = openDropdown.querySelector('.select-trigger');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    const menu = openDropdown.querySelector('.select-menu');
    if (menu) menu.remove();
    openDropdown = null;
  }

  document.addEventListener('click', (e) => {
    if (openDropdown && !openDropdown.contains(e.target)) {
      closeDropdown();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDropdown();
  });

  function refreshApiKeySelectOptions() {
    if (embeddedKeys.length > 0) {
      selectOptions['api-key'] = embeddedKeys;
    } else if (apiSettings.apiKey) {
      selectOptions['api-key'] = [
        {
          value: apiSettings.apiKey,
          label: '当前配置密钥 (' + maskSecret(apiSettings.apiKey) + ')'
        }
      ];
    } else {
      selectOptions['api-key'] = [];
    }

    panelControllers.forEach((ctrl) => {
      const current = ctrl.getSelectValue('api-key');
      const available = selectOptions['api-key'];
      if (available.length === 0) {
        ctrl.setSelectDisplay('api-key', '', '点击配置 API 密钥...');
      } else if (!available.some((opt) => opt.value === current)) {
        ctrl.setSelectDisplay('api-key', available[0].value, available[0].label);
      } else {
        const matched = available.find((opt) => opt.value === current);
        if (matched) ctrl.setSelectDisplay('api-key', matched.value, matched.label);
      }
    });
  }

  function updateApiStatusBadge() {
    const btn = $('#api-config-btn');
    if (!btn) return;
    const dot = btn.querySelector('.status-dot');
    const text = btn.querySelector('.status-text');

    if (iframeState.isEmbedded && iframeState.srcHost && embeddedKeys.length > 0) {
      dot?.classList.remove('status-dot-warn', 'status-dot-ok');
      dot?.classList.add('status-dot-ok');
      if (text) text.textContent = 'sub2api · ' + embeddedKeys.length + ' 密钥';
      btn.title = '已连接 sub2api (' + iframeState.srcHost + ')';
      return;
    }

    if (apiSettings.apiKey && apiSettings.baseURL) {
      let hostLabel = apiSettings.baseURL;
      try {
        hostLabel = new URL(apiSettings.baseURL).host;
      } catch {
        // keep raw string
      }
      dot?.classList.remove('status-dot-warn', 'status-dot-ok');
      dot?.classList.add('status-dot-ok');
      if (text) text.textContent = '已配置 · ' + hostLabel;
      btn.title = '点击修改 API 配置';
    } else {
      dot?.classList.remove('status-dot-ok', 'status-dot-warn');
      dot?.classList.add('status-dot-warn');
      if (text) text.textContent = '配置 API';
      btn.title = '配置 Base URL 与 API Key';
    }
  }

  // ------------------------------------------------------------
  // API Config Modal
  // ------------------------------------------------------------
  const apiModal = $('#api-config-modal');
  const openApiConfigModal = (() => {
    if (!apiModal) return () => {};
    const form = $('#api-config-form', apiModal);
    const baseUrlInput = $('#cfg-base-url', apiModal);
    const apiKeyInput = $('#cfg-api-key', apiModal);
    const toggleKeyBtn = $('#cfg-toggle-key', apiModal);
    const protocolSelect = $('#cfg-protocol', apiModal);
    const responsesModelInput = $('#cfg-responses-model', apiModal);
    const rememberCheckbox = $('#cfg-remember-key', apiModal);
    const clearBtn = $('#cfg-clear-key', apiModal);
    const cancelBtn = $('#cfg-cancel', apiModal);
    const closeBtn = $('#cfg-close', apiModal);
    const backdrop = $('.modal-backdrop', apiModal);

    function open() {
      baseUrlInput.value = apiSettings.baseURL || iframeState.srcHost || 'https://api.openai.com';
      apiKeyInput.value = apiSettings.apiKey || '';
      apiKeyInput.type = 'password';
      if (toggleKeyBtn) toggleKeyBtn.textContent = '显示';
      protocolSelect.value = apiSettings.protocolMode || 'auto';
      responsesModelInput.value = apiSettings.responsesModel || DEFAULT_API_CONFIG.responsesModel;
      rememberCheckbox.checked = Boolean(apiSettings.rememberKey);

      apiModal.hidden = false;
      requestAnimationFrame(() => apiModal.classList.add('modal-active'));
      setTimeout(() => (apiKeyInput.value ? baseUrlInput : apiKeyInput).focus(), 40);
    }

    function close() {
      apiModal.classList.remove('modal-active');
      setTimeout(() => {
        apiModal.hidden = true;
      }, 200);
    }

    if (toggleKeyBtn) {
      toggleKeyBtn.addEventListener('click', () => {
        const show = apiKeyInput.type === 'password';
        apiKeyInput.type = show ? 'text' : 'password';
        toggleKeyBtn.textContent = show ? '隐藏' : '显示';
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        clearSavedApiKey();
        apiSettings = loadApiSettings();
        apiKeyInput.value = '';
        rememberCheckbox.checked = false;
        refreshApiKeySelectOptions();
        updateApiStatusBadge();
        showToast('已清除当前浏览器保存的 API 密钥', 'info');
      });
    }

    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const rawUrl = baseUrlInput.value.trim();
      if (!rawUrl) {
        showToast('请填写 API Base URL', 'warning');
        baseUrlInput.focus();
        return;
      }
      apiSettings = saveApiSettings({
        baseURL: rawUrl,
        apiKey: apiKeyInput.value.trim(),
        protocolMode: protocolSelect.value,
        responsesModel: responsesModelInput.value.trim() || DEFAULT_API_CONFIG.responsesModel,
        rememberKey: rememberCheckbox.checked
      });
      refreshApiKeySelectOptions();
      updateApiStatusBadge();
      close();
      showToast('API 配置已保存', 'success');
    });

    cancelBtn?.addEventListener('click', close);
    closeBtn?.addEventListener('click', close);
    backdrop?.addEventListener('click', close);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !apiModal.hidden) close();
    });

    $('#api-config-btn')?.addEventListener('click', open);
    return open;
  })();

  // ------------------------------------------------------------
  // Panel Controllers (Text-to-Image & Image-to-Image)
  // ------------------------------------------------------------
  function initPanel(panel) {
    const mode = panel.dataset.panel;
    const selectValues = {
      'api-key': '',
      model: 'gpt-image-2',
      quality: 'auto',
      background: 'auto',
      format: 'png'
    };
    const selectDisplays = {};

    const customModelRow = panel.querySelector('.custom-model-row');
    const customModelInput = panel.querySelector('.custom-model-input');

    function setSelectDisplay(key, value, label) {
      selectValues[key] = value;
      const trigger = selectDisplays[key];
      if (trigger) {
        const valEl = trigger.querySelector('.select-value');
        if (valEl) valEl.textContent = label;
      }
      if (key === 'model' && customModelRow) {
        customModelRow.hidden = value !== '__custom__';
        if (value === '__custom__' && customModelInput) {
          customModelInput.focus();
        }
        updateSizePreview();
      }
    }

    function getSelectValue(key) {
      if (key === 'model' && selectValues.model === '__custom__') {
        return (customModelInput?.value || '').trim() || 'gpt-image-2';
      }
      return selectValues[key] || '';
    }

    // Bind selects
    $$('.image-field', panel).forEach((field) => {
      const trigger = field.querySelector('.select-trigger');
      const key = trigger?.dataset?.select;
      if (!trigger || !key) return;
      selectDisplays[key] = trigger;
      const wrapper = trigger.closest('.relative') || trigger.parentElement;

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();

        // If standalone user clicks API Key dropdown before configuring any key, open settings modal
        if (key === 'api-key' && (selectOptions['api-key'] || []).length === 0) {
          closeDropdown();
          openApiConfigModal();
          return;
        }

        if (openDropdown === wrapper) {
          closeDropdown();
          return;
        }
        closeDropdown();

        const options = [...(selectOptions[key] || [])];
        if (key === 'api-key') {
          options.push({ value: '__open_settings__', label: '⚙ 编辑 API 配置...' });
        }

        const menu = createEl('div', { className: 'select-menu', role: 'listbox' });
        options.forEach((opt) => {
          const isActive = opt.value === selectValues[key];
          const item = createEl('button', {
            type: 'button',
            role: 'option',
            'aria-selected': isActive ? 'true' : 'false',
            className: 'select-option' + (isActive ? ' select-option-active' : ''),
            textContent: opt.label
          });
          item.addEventListener('click', (ev) => {
            ev.stopPropagation();
            closeDropdown();
            if (opt.value === '__open_settings__') {
              openApiConfigModal();
              return;
            }
            setSelectDisplay(key, opt.value, opt.label);
            updateCost();
          });
          menu.appendChild(item);
        });

        wrapper.classList.add('select-open');
        trigger.setAttribute('aria-expanded', 'true');
        wrapper.appendChild(menu);
        openDropdown = wrapper;

        const firstItem = menu.querySelector('.select-option');
        if (firstItem) firstItem.focus();
      });

      trigger.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          trigger.click();
        }
      });
    });

    customModelInput?.addEventListener('input', () => updateSizePreview());

    // Ratio & resolution tier
    const ratioField = $('.field-ratio', panel);
    const ratioCards = ratioField ? $$('.ratio-card', ratioField) : [];
    const tierBtns = ratioField ? $$('.tier-btn', ratioField) : [];
    const sizePreviewBadge = ratioField ? $('.size-preview-badge', ratioField) : null;

    function getActiveRatio() {
      const active = panel.querySelector('.ratio-card-active');
      return active?.dataset?.ratio || active?.querySelector('.ratio-label')?.textContent || '自动生成';
    }

    function getActiveTier() {
      return panel.querySelector('.tier-btn-active')?.dataset?.tier || 'auto';
    }

    function updateSizePreview() {
      if (!sizePreviewBadge) return;
      const intent = buildSizeIntent(getActiveRatio(), getActiveTier());
      const model = getSelectValue('model');
      const resolved = resolveModelSize(intent, model);
      if (intent.size === 'auto') {
        sizePreviewBadge.textContent = '目标尺寸：auto';
      } else if (resolved.downgraded) {
        sizePreviewBadge.textContent =
          '期望 ' + intent.size + ' → ' + model + ' 适配 ' + resolved.size;
      } else {
        sizePreviewBadge.textContent = '目标尺寸：' + resolved.size;
      }
    }

    ratioCards.forEach((card) => {
      card.addEventListener('click', () => {
        ratioCards.forEach((c) => c.classList.remove('ratio-card-active'));
        card.classList.add('ratio-card-active');
        updateSizePreview();
        updateCost();
      });
    });

    tierBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        tierBtns.forEach((b) => b.classList.remove('tier-btn-active'));
        btn.classList.add('tier-btn-active');
        updateSizePreview();
        updateCost();
      });
    });

    // Batch count slider & cost
    const range = $('.image-range', panel);
    const countDisplay = $('.field-prompt .image-active-value', panel);
    const costValue = $('.cost-value', panel);

    function updateCost() {
      const count = range ? parseInt(range.value, 10) || 1 : 1;
      if (countDisplay) countDisplay.textContent = String(count);
      if (costValue) costValue.textContent = formatEstimatedCost(count);
    }

    range?.addEventListener('input', updateCost);
    updateCost();
    updateSizePreview();

    // Prompt char count & keyboard shortcut
    const textarea = $('textarea.prompt-textarea', panel);
    const charCounter = $('.char-count', panel);
    if (textarea && charCounter) {
      const updateChars = () => {
        charCounter.textContent = textarea.value.length + ' 字符';
      };
      textarea.addEventListener('input', updateChars);
      updateChars();

      textarea.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault();
          $('.image-submit', panel)?.click();
        }
      });
    }

    // Canvas empty state
    const canvas = $('.image-canvas', panel);
    function renderEmptyCanvas() {
      if (!canvas) return;
      canvas.innerHTML = '';
      canvas.appendChild(
        createEl('div', { className: 'image-empty' }, [
          createEl('div', { className: 'image-empty-icon' }, [
            createSvgIcon(ICON_PATHS.toImage, 'h-8 w-8')
          ]),
          createEl('h3', { textContent: '等待生成' }),
          createEl('p', {
            textContent:
              mode === 'image'
                ? '上传参考图并输入修改提示词，点击「生成图片」开始二创。'
                : '输入提示词并点击「生成图片」按钮开始创作（支持 Ctrl/Cmd + Enter）。'
          })
        ])
      );
    }
    renderEmptyCanvas();

    // Submit handler
    const submitBtn = $('.image-submit', panel);
    submitBtn?.addEventListener('click', async () => {
      const prompt = (textarea?.value || '').trim();
      if (!prompt) {
        showToast('请输入提示词', 'warning');
        textarea?.focus();
        return;
      }

      const apiKey = getSelectValue('api-key');
      if (!apiKey) {
        showToast('请先配置 API 密钥', 'warning');
        openApiConfigModal();
        return;
      }

      const baseURL = normalizeBaseURL(iframeState.srcHost || apiSettings.baseURL);
      if (!baseURL) {
        showToast('请先配置 API Base URL', 'warning');
        openApiConfigModal();
        return;
      }

      let sourceImages = [];
      if (mode === 'image') {
        const files = imageReferenceController ? imageReferenceController.getFiles() : [];
        if (files.length === 0) {
          showToast('请先上传参考图', 'warning');
          return;
        }
        sourceImages = files.map((f) => f.dataUrl);
      }

      const model = getSelectValue('model');
      const quality = getSelectValue('quality') || 'auto';
      const background = getSelectValue('background') || 'auto';
      const outputFormat = getSelectValue('format') || 'png';
      const ratio = getActiveRatio();
      const resolutionTier = getActiveTier();
      const sizeIntent = buildSizeIntent(ratio, resolutionTier);
      const count = Math.max(1, Math.min(MAX_BATCH_COUNT, parseInt(range?.value || '1', 10) || 1));

      submitBtn.disabled = true;
      const originalChildren = Array.from(submitBtn.childNodes).map((n) => n.cloneNode(true));
      submitBtn.innerHTML = '';
      submitBtn.append(
        createSvgIcon(ICON_PATHS.reuse, 'h-5 w-5 gen-btn-spin'),
        document.createTextNode(' 生成中...')
      );

      const startTime = Date.now();
      const timerEl = createEl('p', {
        className: 'gen-loading-hint gen-timer',
        textContent: '已用时 0.0 秒'
      });
      const progressEl = createEl('p', {
        className: 'gen-progress-text',
        textContent: '准备请求中...'
      });

      canvas.innerHTML = '';
      canvas.appendChild(
        createEl('div', { className: 'gen-loading' }, [
          createEl('div', { className: 'gen-spinner' }),
          createEl('p', {
            className: 'gen-loading-text',
            textContent: '正在并行生成 ' + count + ' 张图片，请稍候...'
          }),
          timerEl,
          progressEl
        ])
      );

      const timerInterval = setInterval(() => {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        timerEl.textContent = '已用时 ' + elapsed + ' 秒';
      }, 100);

      const onProgress = (desc) => {
        progressEl.textContent = desc;
      };

      try {
        const tasks = [];
        for (let i = 0; i < count; i++) {
          tasks.push(() => {
            const progressPrefix = (desc) => onProgress('图片 ' + (i + 1) + '/' + count + ': ' + desc);
            const commonParams = {
              prompt,
              baseURL,
              apiKey,
              imageModel: model,
              responsesModel: apiSettings.responsesModel,
              protocolMode: apiSettings.protocolMode,
              sizeIntent,
              quality,
              background,
              outputFormat,
              onProgress: progressPrefix
            };
            return mode === 'image'
              ? imageToImage({ ...commonParams, sourceImages })
              : textToImage(commonParams);
          });
        }

        const results = await generateWithConcurrency(tasks, MAX_CONCURRENT, onProgress);
        clearInterval(timerInterval);
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

        const successfulResults = [];
        const failedResults = [];
        results.forEach((res, idx) => {
          if (res && (res.imageB64 || res.imageUrl)) {
            successfulResults.push({ ...res, index: idx });
          } else {
            failedResults.push(res?.error || new Error('未返回可用图片数据'));
          }
        });

        if (successfulResults.length === 0) {
          throw failedResults[0] || new Error('所有图片生成均失败，请稍后重试');
        }

        const mimeType = getFormatMime(outputFormat);
        const now = new Date();
        const timeStr =
          String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
        const headTitle = mode === 'image' ? '参考图改绘结果' : '本次生成结果';
        const failNote =
          failedResults.length > 0 ? '（' + failedResults.length + ' 张生成失败）' : '';
        const headDesc =
          (mode === 'image' ? '基于参考图生成 ' : '并行生成 ') +
          successfulResults.length +
          '/' +
          count +
          ' 张，耗时 ' +
          elapsed +
          ' 秒' +
          failNote;

        const containerClass =
          successfulResults.length === 1 ? 'gen-single-preview' : 'gen-multi-preview';
        const gridEl = createEl('div', { className: containerClass });

        successfulResults.forEach((result, idx) => {
          const imgSrc = result.imageB64
            ? 'data:' + mimeType + ';base64,' + result.imageB64
            : result.imageUrl;
          const badge = String(idx + 1).padStart(2, '0');

          const imgEl = createEl('img', {
            src: imgSrc,
            alt: '生成图片 ' + badge,
            loading: 'lazy',
            className: 'result-image'
          });
          imgEl.addEventListener('click', () => showImageLightbox(imgSrc, outputFormat));

          const downloadBtn = createEl(
            'button',
            { type: 'button', className: 'result-action-btn', title: '下载' },
            [createSvgIcon(ICON_PATHS.download)]
          );
          downloadBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            triggerImageDownload(
              imgSrc,
              'get-image-' + Date.now() + '-' + (idx + 1) + '.' + outputFormat
            );
            showToast('开始下载图片 ' + (idx + 1), 'success');
          });

          const previewBtn = createEl(
            'button',
            { type: 'button', className: 'result-action-btn', title: '放大预览' },
            [createSvgIcon(ICON_PATHS.zoom)]
          );
          previewBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            showImageLightbox(imgSrc, outputFormat);
          });

          const sendToEditBtn = createEl(
            'button',
            { type: 'button', className: 'result-action-btn', title: '发送到图生图' },
            [createSvgIcon(ICON_PATHS.toImage)]
          );
          sendToEditBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (imageReferenceController) {
              imageReferenceController.addFromDataUrl(
                'generated-' + badge + '.' + outputFormat,
                imgSrc
              );
              setModeFn('image', true);
              showToast('已将该图添加到图生图参考列表', 'success');
            }
          });

          const wrap = createEl('div', { className: 'result-image-wrap' }, [
            imgEl,
            createEl('span', { className: 'result-badge', textContent: badge }),
            createEl('div', { className: 'result-actions' }, [
              sendToEditBtn,
              downloadBtn,
              previewBtn
            ])
          ]);
          gridEl.appendChild(wrap);
        });

        canvas.innerHTML = '';
        canvas.appendChild(
          createEl('div', { className: 'gen-results' }, [
            createEl('div', { className: 'gen-result-head' }, [
              createEl('div', {}, [
                createEl('h3', { textContent: headTitle }),
                createEl('p', { textContent: headDesc })
              ]),
              createEl('span', { className: 'gen-status', textContent: '完成 · ' + timeStr })
            ]),
            gridEl
          ])
        );

        const baseTs = Date.now();
        successfulResults.forEach((result, idx) => {
          const thumb = result.imageB64
            ? 'data:' + mimeType + ';base64,' + result.imageB64
            : result.imageUrl;
          addHistoryEntry({
            id: baseTs + idx,
            mode: mode === 'image' ? '图生图' : '文生图',
            prompt: prompt.slice(0, 120),
            model,
            count: 1,
            ratio,
            format: outputFormat.toUpperCase(),
            cost: formatEstimatedCost(1),
            timestamp: now.toISOString(),
            thumbnail: thumb
          });
        });
        renderHistory();
      } catch (err) {
        clearInterval(timerInterval);
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        const hint = getErrorHint(err);
        const errorNodes = [
          createEl('div', { className: 'image-empty-icon error-icon' }, [
            createSvgIcon(ICON_PATHS.error, 'h-8 w-8')
          ]),
          createEl('h3', { textContent: '生成失败' }),
          createEl('p', { textContent: err?.message || '未知错误' })
        ];
        if (hint) {
          errorNodes.push(
            createEl('p', { className: 'gen-loading-hint error-hint', textContent: hint })
          );
        }
        errorNodes.push(
          createEl('p', { className: 'gen-loading-hint', textContent: '耗时 ' + elapsed + ' 秒' })
        );
        canvas.innerHTML = '';
        canvas.appendChild(createEl('div', { className: 'gen-loading' }, errorNodes));
        showToast('生成失败: ' + (err?.message || '未知错误'), 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '';
        originalChildren.forEach((node) => submitBtn.appendChild(node));
      }
    });

    const controller = {
      getSelectValue,
      setSelectDisplay,
      setPrompt: (text) => {
        if (textarea) {
          textarea.value = text;
          textarea.dispatchEvent(new Event('input'));
        }
      }
    };
    panelControllers.set(mode, controller);
    return controller;
  }

  // ------------------------------------------------------------
  // Reference Image Uploader (Image-to-Image)
  // ------------------------------------------------------------
  (() => {
    const panel = $('#panel-image');
    if (!panel) return;
    const fileInput = $('input[type="file"]', panel);
    const uploadLabel = $('.reference-upload', panel);
    const listContainer = $('.reference-list', panel);
    const countDisplay = $('.field-reference .image-muted', panel);
    if (!fileInput || !listContainer) return;

    let files = [];

    function updateCount() {
      if (countDisplay) countDisplay.textContent = files.length + ' / ' + MAX_REFERENCE_IMAGES;
      if (uploadLabel) uploadLabel.style.display = files.length >= MAX_REFERENCE_IMAGES ? 'none' : '';
    }

    function renderList() {
      listContainer.innerHTML = '';
      files.forEach((f, i) => {
        const item = createEl('div', { className: 'reference-item' });
        if (f.dataUrl) {
          item.appendChild(
            createEl('img', { src: f.dataUrl, alt: f.name, className: 'reference-thumb' })
          );
        }
        const label = f.size ? f.name + ' (' + formatBytes(f.size) + ')' : f.name;
        item.appendChild(
          createEl('span', { className: 'reference-name', textContent: label, title: label })
        );
        const removeBtn = createEl('button', {
          type: 'button',
          className: 'reference-remove',
          title: '移除',
          textContent: '×'
        });
        removeBtn.addEventListener('click', () => {
          files.splice(i, 1);
          renderList();
          updateCount();
        });
        item.appendChild(removeBtn);
        listContainer.appendChild(item);
      });
    }

    fileInput.addEventListener('change', () => {
      const newFiles = Array.from(fileInput.files || []);
      const remaining = MAX_REFERENCE_IMAGES - files.length;
      if (remaining <= 0) {
        showToast('最多上传 ' + MAX_REFERENCE_IMAGES + ' 张参考图', 'warning');
        fileInput.value = '';
        return;
      }
      const toAdd = newFiles.slice(0, remaining);
      if (newFiles.length > remaining) {
        showToast('已达上限，仅添加前 ' + remaining + ' 张', 'warning');
      }
      let processed = 0;
      toAdd.forEach((file) => {
        if (file.size > MAX_REFERENCE_FILE_BYTES) {
          showToast(file.name + ' 超过 20MB 限制', 'error');
          processed++;
          if (processed === toAdd.length) {
            renderList();
            updateCount();
          }
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          files.push({ name: file.name, size: file.size, dataUrl: reader.result });
          processed++;
          if (processed === toAdd.length) {
            renderList();
            updateCount();
          }
        };
        reader.onerror = () => {
          processed++;
          showToast(file.name + ' 读取失败', 'error');
          if (processed === toAdd.length) {
            renderList();
            updateCount();
          }
        };
        reader.readAsDataURL(file);
      });
      fileInput.value = '';
    });

    if (uploadLabel) {
      uploadLabel.addEventListener('dragover', (e) => {
        e.preventDefault();
        uploadLabel.classList.add('reference-upload-hover');
      });
      uploadLabel.addEventListener('dragleave', () => {
        uploadLabel.classList.remove('reference-upload-hover');
      });
      uploadLabel.addEventListener('drop', (e) => {
        e.preventDefault();
        uploadLabel.classList.remove('reference-upload-hover');
        const dtFiles = e.dataTransfer?.files;
        if (dtFiles?.length) {
          try {
            fileInput.files = dtFiles;
            fileInput.dispatchEvent(new Event('change'));
          } catch {
            // fallback if browser disallows assigning fileInput.files
            Array.from(dtFiles)
              .slice(0, MAX_REFERENCE_IMAGES - files.length)
              .forEach((file) => {
                const reader = new FileReader();
                reader.onload = () => {
                  files.push({ name: file.name, size: file.size, dataUrl: reader.result });
                  renderList();
                  updateCount();
                };
                reader.readAsDataURL(file);
              });
          }
        }
      });
    }

    updateCount();

    imageReferenceController = {
      getFiles: () => files,
      addFromDataUrl: (name, dataUrl) => {
        if (files.length >= MAX_REFERENCE_IMAGES) {
          files.shift();
        }
        files.push({ name, size: 0, dataUrl });
        renderList();
        updateCount();
      }
    };
  })();

  // ------------------------------------------------------------
  // History Panel
  // ------------------------------------------------------------
  function updateHistoryBadge(count) {
    const badge = $('#history-count-badge');
    if (!badge) return;
    if (count > 0) {
      badge.textContent = String(count);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  function renderHistory() {
    const panel = $('#panel-history');
    if (!panel) return;
    const list = $('.history-list', panel);
    if (!list) return;

    const history = getHistory();
    updateHistoryBadge(history.length);
    list.innerHTML = '';

    if (history.length === 0) {
      list.appendChild(
        createEl('div', { className: 'history-empty', style: 'grid-column: 1 / -1' }, [
          createEl('div', { className: 'image-empty-icon' }, [
            createSvgIcon(ICON_PATHS.clock, 'h-8 w-8')
          ]),
          createEl('h3', { textContent: '暂无记录' }),
          createEl('p', { textContent: '生成图片后记录将自动保存在本地浏览器中' })
        ])
      );
      return;
    }

    history.forEach((entry) => {
      const date = new Date(entry.timestamp);
      const isToday = new Date().toDateString() === date.toDateString();
      const hhmm =
        String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
      const timeLabel = isToday
        ? '今天 ' + hhmm
        : date.getMonth() + 1 + '月' + date.getDate() + '日 ' + hhmm;

      const thumbEl = createEl('div', { className: 'history-thumb' });
      if (entry.thumbnail) {
        const img = createEl('img', {
          src: entry.thumbnail,
          alt: entry.prompt || '历史图片',
          loading: 'lazy',
          className: 'history-thumb-img'
        });
        thumbEl.appendChild(img);
        thumbEl.style.cursor = 'pointer';
        thumbEl.addEventListener('click', (e) => {
          e.stopPropagation();
          showImageLightbox(entry.thumbnail, (entry.format || 'png').toLowerCase());
        });
      }

      const deleteBtn = createEl('button', {
        type: 'button',
        className: 'history-delete',
        title: '删除记录',
        textContent: '×'
      });
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        removeHistoryEntry(entry.id);
        renderHistory();
        showToast('记录已删除', 'info');
      });

      const reuseBtn = createEl('button', {
        type: 'button',
        className: 'history-chip-btn',
        textContent: '复用提示词'
      });
      reuseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetMode = entry.mode === '图生图' ? 'image' : 'text';
        const ctrl = panelControllers.get(targetMode);
        if (ctrl && entry.prompt) ctrl.setPrompt(entry.prompt);
        setModeFn(targetMode, true);
        showToast('已填入提示词', 'success');
      });

      const downloadBtn = createEl('button', {
        type: 'button',
        className: 'history-chip-btn',
        textContent: '下载'
      });
      downloadBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!entry.thumbnail) return;
        const ext = (entry.format || 'png').toLowerCase();
        triggerImageDownload(entry.thumbnail, 'get-image-' + entry.id + '.' + ext);
        showToast('开始下载图片', 'success');
      });

      const infoEl = createEl('div', { className: 'history-info' }, [
        createEl('h3', { textContent: entry.prompt || '未命名', title: entry.prompt || '' }),
        createEl('p', {
          textContent:
            [entry.mode, entry.model, entry.count + ' 张', entry.cost].filter(Boolean).join(' · ')
        }),
        createEl('span', {
          textContent: [timeLabel, entry.ratio, entry.format].filter(Boolean).join(' · ')
        }),
        createEl('div', { className: 'history-card-actions' }, [reuseBtn, downloadBtn])
      ]);

      const card = createEl('article', { className: 'history-card' }, [
        thumbEl,
        infoEl,
        deleteBtn
      ]);
      list.appendChild(card);
    });
  }

  const clearHistoryBtn = $('.history-clear-btn');
  clearHistoryBtn?.addEventListener('click', async () => {
    if (getHistory().length === 0) {
      showToast('暂无记录可清空', 'info');
      return;
    }
    const confirmed = await showConfirm('清空记录', '确认清空所有历史记录吗？清空后将无法恢复');
    if (confirmed) {
      clearHistory();
      renderHistory();
      showToast('记录已清空', 'success');
    }
  });

  // ------------------------------------------------------------
  // Initialize Panels & Embedded Sub2API Bootstrap
  // ------------------------------------------------------------
  initPanel($('#panel-text'));
  initPanel($('#panel-image'));
  renderHistory();
  refreshApiKeySelectOptions();
  updateApiStatusBadge();

  (async () => {
    if (!iframeState.isEmbedded || !iframeState.token || !iframeState.srcHost) return;
    try {
      const keys = await fetchSub2APIKeys(iframeState.srcHost, iframeState.token);
      if (keys.length > 0) {
        embeddedKeys = keys;
        refreshApiKeySelectOptions();
        updateApiStatusBadge();
      }
    } catch (err) {
      showToast('获取 sub2api 密钥列表失败，可点击右上角手动配置: ' + err.message, 'warning');
    }
  })();
})();
