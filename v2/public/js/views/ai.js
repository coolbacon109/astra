// Lazy-loaded Astra AI View (/ai) - OpenRouter (Nemotron 3.5 VL Free) + Gemini fallback
const AI_HISTORY_KEY = 'astra.ai.history.v1';
const AI_KEY_STORAGE = 'astra.ai.openrouter_key';
const AI_MODEL_STORAGE = 'astra.ai.model';

function loadHistory() {
  try {
    const arr = JSON.parse(localStorage.getItem(AI_HISTORY_KEY) || '[]');
    return Array.isArray(arr) ? arr.slice(-24) : [];
  } catch { return []; }
}

function saveHistory(arr) {
  try { localStorage.setItem(AI_HISTORY_KEY, JSON.stringify(arr.slice(-24))); } catch {}
}

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  let history = loadHistory();
  let pendingImg = null;
  let busy = false;
  let selectedModel = localStorage.getItem(AI_MODEL_STORAGE) || ctx.appState.serverConfig?.openrouterModel || 'nvidia/nemotron-3.5-super-vl:free';

  container.innerHTML = `
    <div class="view-page" style="max-width:880px;margin:0 auto;height:100%;display:flex;flex-direction:column;gap:14px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div>
          <h1 class="page-title" style="margin:0;">Astra AI</h1>
          <div style="font-size:12.5px;color:var(--text-muted);margin-top:2px;">OpenRouter Free Vision + Reasoning • Ask questions or attach images</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <select class="music-source-select" id="aiModelSelect" style="height:34px;font-size:12px;">
            <option value="nvidia/nemotron-3.5-super-vl:free" ${selectedModel === 'nvidia/nemotron-3.5-super-vl:free' ? 'selected' : ''}>Nemotron 3.5 VL (Free)</option>
            <option value="deepseek/deepseek-chat-v3-0324:free" ${selectedModel === 'deepseek/deepseek-chat-v3-0324:free' ? 'selected' : ''}>DeepSeek V3 (Free)</option>
            <option value="meta-llama/llama-3.3-70b-instruct:free" ${selectedModel === 'meta-llama/llama-3.3-70b-instruct:free' ? 'selected' : ''}>Llama 3.3 70B (Free)</option>
            <option value="google/gemini-2.5-flash" ${selectedModel === 'google/gemini-2.5-flash' ? 'selected' : ''}>Gemini 2.5 Flash</option>
          </select>
          <button type="button" class="btn" id="aiKeyBtn" title="Set OpenRouter API Key">🔑 API Key</button>
          <button type="button" class="btn" id="aiClearBtn">Clear</button>
        </div>
      </div>

      <div class="card" id="aiMessages" style="flex:1;min-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;padding:16px;"></div>

      <div id="aiAttachPreview" style="display:none;align-items:center;gap:10px;padding:8px 12px;border-radius:12px;background:var(--bg-2-base);border:1px solid var(--border-3);">
        <img id="aiAttachImg" alt="" style="width:44px;height:44px;border-radius:8px;object-fit:cover;" />
        <span style="font-size:12.5px;color:var(--text-muted);flex:1;">Image attached</span>
        <button type="button" class="tb-icon-btn" id="aiAttachRm">✕</button>
      </div>

      <form id="aiForm" style="display:flex;align-items:center;gap:8px;">
        <input type="file" id="aiFileInput" accept="image/*" style="display:none;" />
        <button type="button" class="tb-icon-btn" id="aiAttachBtn" title="Attach image" style="width:40px;height:40px;border:1px solid var(--border-3);border-radius:12px;">📎</button>
        <input type="text" class="field-input" id="aiPromptInput" placeholder="Ask Astra AI anything..." autocomplete="off" style="flex:1;height:40px;" />
        <button type="submit" class="btn btn-accent" id="aiSendBtn" style="height:40px;padding:0 18px;">Send</button>
      </form>
    </div>
  `;

  const msgsEl = container.querySelector('#aiMessages');
  const form = container.querySelector('#aiForm');
  const input = container.querySelector('#aiPromptInput');
  const sendBtn = container.querySelector('#aiSendBtn');
  const fileInput = container.querySelector('#aiFileInput');
  const attachPreview = container.querySelector('#aiAttachPreview');
  const attachImg = container.querySelector('#aiAttachImg');
  const modelSelect = container.querySelector('#aiModelSelect');

  modelSelect?.addEventListener('change', () => {
    selectedModel = modelSelect.value;
    try { localStorage.setItem(AI_MODEL_STORAGE, selectedModel); } catch {}
  });

  function renderMessages() {
    if (!history.length) {
      msgsEl.innerHTML = `
        <div style="margin:auto;text-align:center;max-width:440px;padding:24px 12px;">
          <div style="font-size:28px;margin-bottom:8px;">✦</div>
          <div style="font-size:16px;font-weight:700;color:var(--bright-text);">Ask Astra AI anything</div>
          <div style="font-size:13px;color:var(--text-muted);margin-top:6px;">Powered by OpenRouter (${ctx.escapeHtml(selectedModel)}).</div>
        </div>
      `;
      return;
    }
    msgsEl.innerHTML = history.map((m) => {
      const isUser = m.role === 'user';
      return `
        <div style="align-self:${isUser ? 'flex-end' : 'flex-start'};max-width:82%;padding:11px 14px;border-radius:14px;background:${isUser ? 'color-mix(in srgb, var(--accent) 18%, var(--bg-3-base))' : 'var(--bg-2-base)'};border:1px solid ${isUser ? 'color-mix(in srgb, var(--accent) 36%, transparent)' : 'var(--border-3)'};color:var(--bright-text);font-size:13.5px;line-height:1.5;white-space:pre-wrap;word-break:break-word;">
          <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted);margin-bottom:4px;">${isUser ? 'You' : 'Astra AI'}</div>
          ${ctx.escapeHtml(m.text)}
        </div>
      `;
    }).join('');
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  renderMessages();

  container.querySelector('#aiClearBtn')?.addEventListener('click', () => {
    history = [];
    saveHistory(history);
    renderMessages();
  });

  container.querySelector('#aiKeyBtn')?.addEventListener('click', () => {
    const curKey = localStorage.getItem(AI_KEY_STORAGE) || '';
    ctx.openModal(`
      <div class="modal-head"><span>OpenRouter API Key</span><button type="button" class="tb-icon-btn" id="mClose">✕</button></div>
      <div style="font-size:12.5px;color:var(--text-muted);">Optional if <code>OPENROUTER_API_KEY</code> is already set on the server.</div>
      <input type="password" class="field-input" id="mOrKey" placeholder="sk-or-v1-..." value="${ctx.escapeHtml(curKey)}" />
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
        <button type="button" class="btn" id="mClearKey">Remove</button>
        <button type="button" class="btn btn-accent" id="mSaveKey">Save</button>
      </div>
    `, (card) => {
      card.querySelector('#mClose').onclick = ctx.closeModal;
      card.querySelector('#mClearKey').onclick = () => {
        try { localStorage.removeItem(AI_KEY_STORAGE); } catch {}
        ctx.closeModal();
        ctx.showToast('Removed saved OpenRouter key');
      };
      card.querySelector('#mSaveKey').onclick = () => {
        const v = card.querySelector('#mOrKey').value.trim();
        try {
          if (v) localStorage.setItem(AI_KEY_STORAGE, v);
          else localStorage.removeItem(AI_KEY_STORAGE);
        } catch {}
        ctx.closeModal();
        ctx.showToast(v ? 'Saved OpenRouter key' : 'Cleared key');
      };
    });
  });

  container.querySelector('#aiAttachBtn')?.addEventListener('click', () => fileInput?.click());
  container.querySelector('#aiAttachRm')?.addEventListener('click', () => {
    pendingImg = null;
    attachPreview.style.display = 'none';
    if (fileInput) fileInput.value = '';
  });
  fileInput?.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      pendingImg = { base64: dataUrl, mimeType: f.type || 'image/png' };
      attachImg.src = dataUrl;
      attachPreview.style.display = 'flex';
    };
    reader.readAsDataURL(f);
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const prompt = input.value.trim();
    if (!prompt && !pendingImg) return;

    const userText = prompt || '[Image attached]';
    const priorHistory = history.slice(-10);
    history.push({ role: 'user', text: userText });
    saveHistory(history);
    renderMessages();
    input.value = '';
    const imgPayload = pendingImg;
    pendingImg = null;
    attachPreview.style.display = 'none';
    if (fileInput) fileInput.value = '';

    busy = true;
    sendBtn.disabled = true;
    sendBtn.textContent = '...';
    try {
      const apiKey = localStorage.getItem(AI_KEY_STORAGE) || '';
      const useGemini = selectedModel === 'google/gemini-2.5-flash';
      const endpoint = useGemini ? '/api/ai/gemini' : '/api/ai/openrouter';
      const r = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          model: useGemini ? 'gemini-2.5-flash' : selectedModel,
          history: priorHistory,
          imageBase64: imgPayload ? imgPayload.base64 : '',
          mimeType: imgPayload ? imgPayload.mimeType : '',
          apiKey: apiKey || undefined
        })
      });
      const j = await r.json().catch(() => ({}));
      const reply = (r.ok && j && j.ok && j.reply) ? j.reply : (j.error || `Error (${r.status})`);
      history.push({ role: 'model', text: reply, reasoning_details: j.reasoning_details || undefined });
      saveHistory(history);
      renderMessages();
    } catch {
      history.push({ role: 'model', text: 'Network error reaching AI.' });
      renderMessages();
    } finally {
      busy = false;
      sendBtn.disabled = false;
      sendBtn.textContent = 'Send';
    }
  });

  return () => {};
}
