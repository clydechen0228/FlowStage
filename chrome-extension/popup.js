const DEFAULT_STUDIO_URL = 'https://flowstage-104099020909.us-west1.run.app';

const studioUrlInput = document.getElementById('studioUrl');
const btnConnect = document.getElementById('btnConnect');
const projectSelect = document.getElementById('projectSelect');
const statusBar = document.getElementById('statusBar');
const ingredientsBox = document.getElementById('ingredientsBox');
const ingredientsList = document.getElementById('ingredientsList');
const shotsList = document.getElementById('shotsList');

let currentStudioUrl = DEFAULT_STUDIO_URL;
let currentProjectId = '';

function setStatus(msg, isErr = false) {
  statusBar.textContent = msg;
  statusBar.className = isErr ? 'status err' : 'status';
}

function cleanBaseUrl(url) {
  return String(url || DEFAULT_STUDIO_URL).trim().replace(/\/+$/, '');
}

async function fetchJson(path, opts = {}) {
  const res = await fetch(`${currentStudioUrl}${path}`, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP_${res.status}`);
  return data;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = () => reject(new Error('FILE_READ_FAILED'));
    reader.readAsDataURL(file);
  });
}

async function fillIntoActiveFlowTab(promptText, shotLabel) {
  try {
    await navigator.clipboard.writeText(promptText);
  } catch {
    // Clipboard fallback ignored if unfocused
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !/^https:\/\/(flow\.google\.com|labs\.google)\//.test(tab.url || '')) {
    setStatus(`已复制「${shotLabel}」提示词到剪贴板！请切换到 flow.google.com 标签页粘贴。`);
    return;
  }

  try {
    const resp = await chrome.tabs.sendMessage(tab.id, {
      type: 'FLOWSTAGE_FILL_PROMPT',
      prompt: promptText,
    });
    if (resp && resp.ok) {
      setStatus(`已将「${shotLabel}」提示词填入 Google Flow 输入框，请确认后点击生成。`);
    } else {
      setStatus(resp?.reason || `已复制「${shotLabel}」提示词，请在页面按 Ctrl/Cmd+V 粘贴。`);
    }
  } catch {
    // Inject content script on-demand if tab was opened before extension install
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      const retry = await chrome.tabs.sendMessage(tab.id, {
        type: 'FLOWSTAGE_FILL_PROMPT',
        prompt: promptText,
      });
      if (retry && retry.ok) {
        setStatus(`已将「${shotLabel}」提示词填入 Google Flow 输入框，请确认后点击生成。`);
        return;
      }
    } catch {
      // Fall through to clipboard message
    }
    setStatus(`已复制「${shotLabel}」提示词到剪贴板，请直接在 Flow 页面粘贴。`);
  }
}

async function loadFlowPack(projectId) {
  if (!projectId) return;
  currentProjectId = projectId;
  setStatus('正在同步 Google Flow 分镜工程包…');
  try {
    const pack = await fetchJson(`/api/projects/${encodeURIComponent(projectId)}/google-flow-pack`);
    const ingredients = pack.ingredients || [];
    if (ingredients.length > 0) {
      ingredientsBox.classList.remove('hidden');
      ingredientsList.innerHTML = ingredients
        .map((ing) => `<span class="pill" title="${(ing.visualLockPrompt || '').replace(/"/g, '&quot;')}">${ing.name} (${ing.category})</span>`)
        .join('');
    } else {
      ingredientsBox.classList.add('hidden');
    }

    const scenes = pack.scenes || [];
    shotsList.innerHTML = '';
    if (scenes.length === 0) {
      shotsList.innerHTML = '<div style="font-size:12px;color:#9ca3af">该项目暂无分镜，请先在 FlowStage 导演台拆镜。</div>';
      setStatus('项目已加载，但尚未拆镜。');
      return;
    }

    scenes.forEach((sc, idx) => {
      const promptText = sc.veoPrompt || sc.visualScene || '';
      const card = document.createElement('div');
      card.className = 'shot';
      card.innerHTML = `
        <div class="shot-head">
          <strong>第 ${idx + 1} 镜 · ${sc.timestamp || ''}</strong>
          <span style="color:#9ca3af;font-size:11px">${sc.cameraControl || ''}</span>
        </div>
        <div class="shot-prompt"></div>
        <div class="shot-actions">
          <button type="button" class="btn primary btn-fill">填入 Flow 输入框</button>
          <button type="button" class="btn btn-copy">仅复制</button>
          <label class="btn upload-label">
            回传 MP4/图片
            <input type="file" accept="video/mp4,image/png,image/jpeg" />
          </label>
        </div>
      `;
      card.querySelector('.shot-prompt').textContent = promptText;

      card.querySelector('.btn-fill').addEventListener('click', () => {
        void fillIntoActiveFlowTab(promptText, `第 ${idx + 1} 镜`);
      });

      card.querySelector('.btn-copy').addEventListener('click', async () => {
        await navigator.clipboard.writeText(promptText);
        setStatus(`已复制第 ${idx + 1} 镜 Veo 提示词到剪贴板。`);
      });

      const fileInput = card.querySelector('input[type="file"]');
      fileInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setStatus(`正在上传 ${file.name} 回传至第 ${idx + 1} 镜…`);
        try {
          const dataBase64 = await fileToBase64(file);
          await fetchJson(`/api/projects/${encodeURIComponent(currentProjectId)}/shots/${idx}/upload`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              dataBase64,
              mimeType: file.type || 'video/mp4',
              filename: file.name,
            }),
          });
          setStatus(`已将 ${file.name} 成功回传至第 ${idx + 1} 镜！`);
        } catch (err) {
          setStatus(`回传失败：${err instanceof Error ? err.message : 'UPLOAD_FAILED'}`, true);
        } finally {
          e.target.value = '';
        }
      });

      shotsList.appendChild(card);
    });

    setStatus(`已同步 ${scenes.length} 个分镜（${pack.aspectRatio || '16:9'}），点击即可填入 Google Flow。`);
  } catch (err) {
    setStatus(`加载工程包失败：${err instanceof Error ? err.message : 'LOAD_FAILED'}`, true);
  }
}

async function connectAndLoad() {
  currentStudioUrl = cleanBaseUrl(studioUrlInput.value);
  await chrome.storage.local.set({ flowstageStudioUrl: currentStudioUrl });
  setStatus('正在拉取 FlowStage 影片项目…');
  try {
    const data = await fetchJson('/api/projects');
    const items = data.items || [];
    projectSelect.innerHTML = items
      .map((p) => `<option value="${p.id}">${p.title} (${p.aspectRatio})</option>`)
      .join('');
    if (items.length > 0) {
      await loadFlowPack(items[0].id);
    } else {
      shotsList.innerHTML = '';
      setStatus('FlowStage 暂无影片项目。');
    }
  } catch (err) {
    setStatus(`连接失败：${err instanceof Error ? err.message : 'CONNECT_FAILED'}`, true);
  }
}

btnConnect.addEventListener('click', () => void connectAndLoad());
projectSelect.addEventListener('change', () => void loadFlowPack(projectSelect.value));

chrome.storage.local.get(['flowstageStudioUrl'], (res) => {
  studioUrlInput.value = res.flowstageStudioUrl || DEFAULT_STUDIO_URL;
  void connectAndLoad();
});
