// Lazy-loaded Astra AI View (/ai) - Multi-Chat Server Sync, Time-Aware Greeting, Bottom Gemini Composer & Screen Share
const AI_KEY_STORAGE = 'astra.ai.openrouter_key';
const AI_MODEL_STORAGE = 'astra.ai.model';

const MODELS = [
  { id: 'nvidia/nemotron-3.5-super-vl:free', label: 'Astra Vision · Nemotron 3.5' },
  { id: 'deepseek/deepseek-chat-v3-0324:free', label: 'Astra Pro · DeepSeek V3' },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Astra Fast · Llama 3.3' },
  { id: 'qwen/qwen3-32b:free', label: 'Astra Reasoning · Qwen 3' },
  { id: 'google/gemma-3-27b-it:free', label: 'Astra Lite · Gemma 3' },
  { id: 'google/gemini-2.5-flash', label: 'Astra Flash · Gemini 2.5' }
];

function getTimeGreeting(name) {
  const h = new Date().getHours();
  const who = name ? `, ${name}` : '';
  if (h >= 5 && h < 12) return `Good morning${who}`;
  if (h >= 12 && h < 17) return `Good afternoon${who}`;
  if (h >= 17 && h < 21) return `Good evening${who}`;
  return `Hello night owl${who}`;
}

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  let threads = [];
  let activeThreadId = '';
  let pendingImg = null;
  let screenStream = null;
  let busy = false;
  let selectedModel = localStorage.getItem(AI_MODEL_STORAGE) || ctx.appState.serverConfig?.openrouterModel || MODELS[0].id;
  if (!MODELS.some((m) => m.id === selectedModel)) selectedModel = MODELS[0].id;

  const userName = ctx.appState.user?.displayName || ctx.appState.user?.username || '';
  const greeting = getTimeGreeting(userName);

  container.innerHTML = `
    <div style="display:flex;height:100%;min-height:0;overflow:hidden;gap:0;">
      <aside id="aiSidebar" style="width:236px;flex-shrink:0;border-right:1px solid var(--border-4);background:color-mix(in srgb,var(--bg-1-base) 76%,transparent);display:flex;flex-direction:column;padding:12px 10px;gap:10px;">
        <button type="button" class="btn btn-accent" id="aiNewChatBtn" style="width:100%;height:36px;font-size:13px;justify-content:center;">+ New Chat</button>
        <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);padding:2px 6px;">Saved Chats</div>
        <div id="aiThreadList" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:4px;"></div>
        <div style="border-top:1px solid var(--border-4);padding-top:8px;display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <span class="badge-pill" id="aiUsagePill" style="font-size:11px;">...</span>
          <button type="button" class="btn" id="aiKeyBtn" style="height:28px;padding:0 9px;font-size:11.5px;" title="API Key">🔑 Key</button>
        </div>
      </aside>

      <section style="flex:1;min-width:0;display:flex;flex-direction:column;height:100%;padding:14px 20px 16px;max-width:920px;margin:0 auto;width:100%;gap:10px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <button type="button" class="tb-icon-btn" id="aiToggleSideBtn" title="Toggle chats">☰</button>
            <span id="aiChatTitle" style="font-size:14px;font-weight:700;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Welcome to Astra AI.</span>
          </div>
          <button type="button" class="btn" id="aiShareScreenBtn" style="height:30px;padding:0 11px;font-size:12px;" title="Share screen so Astra AI can see it">🖥️ Share Screen</button>
        </div>

        <div id="aiScreenBar" style="display:none;align-items:center;gap:12px;padding:8px 12px;border-radius:12px;background:color-mix(in srgb,var(--accent) 10%,var(--bg-2-base));border:1px solid color-mix(in srgb,var(--accent) 36%,transparent);">
          <video id="aiScreenVideo" autoplay muted playsinline style="width:104px;height:58px;border-radius:8px;object-fit:cover;background:#000;"></video>
          <div style="flex:1;min-width:0;">
            <div style="font-size:12.5px;font-weight:700;color:var(--bright-text);">Screen Share Active</div>
            <div style="font-size:11px;color:var(--text-muted);">Astra AI automatically sees your screen when you send a message.</div>
          </div>
          <button type="button" class="btn" id="aiStopScreenBtn" style="height:28px;padding:0 10px;font-size:11.5px;">Stop</button>
        </div>

        <div id="aiMessages" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:14px;padding:8px 4px;"></div>

        <div id="aiAttachPreview" style="display:none;align-items:center;gap:10px;padding:7px 11px;border-radius:12px;background:var(--bg-2-base);border:1px solid var(--border-3);">
          <img id="aiAttachImg" alt="" style="width:40px;height:40px;border-radius:8px;object-fit:cover;" />
          <span style="font-size:12px;color:var(--text-muted);flex:1;">Image attached</span>
          <button type="button" class="tb-icon-btn" id="aiAttachRm">✕</button>
        </div>

        <form id="aiForm" style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:18px;background:color-mix(in srgb,var(--bg-2-base) 88%,transparent);border:1px solid var(--border-3);box-shadow:0 8px 26px rgba(0,0,0,0.28);">
          <input type="file" id="aiFileInput" accept="image/*" style="display:none;" />
          <textarea id="aiPromptInput" rows="1" placeholder="Ask Astra AI anything..." style="width:100%;resize:none;background:transparent;border:none;outline:none;color:var(--bright-text);font-family:var(--font-ui);font-size:14px;line-height:1.45;max-height:140px;"></textarea>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="tb-icon-btn" id="aiAttachBtn" title="Attach image" style="width:30px;height:30px;border-radius:8px;">📎</button>
              <select id="aiModelSelect" style="height:30px;padding:0 10px;border-radius:999px;background:var(--bg-3-base);border:1px solid var(--border-3);color:var(--bright-text);font-size:12px;font-weight:600;cursor:pointer;outline:none;">
                ${MODELS.map((m) => `<option value="${ctx.escapeHtml(m.id)}" ${selectedModel === m.id ? 'selected' : ''}>${ctx.escapeHtml(m.label)}</option>`).join('')}
              </select>
            </div>
            <button type="submit" class="btn btn-accent" id="aiSendBtn" style="height:32px;padding:0 16px;border-radius:999px;font-size:12.5px;">Send ↑</button>
          </div>
        </form>
      </section>
    </div>
  `;

  const sidebar = container.querySelector('#aiSidebar');
  const threadListEl = container.querySelector('#aiThreadList');
  const chatTitleEl = container.querySelector('#aiChatTitle');
  const msgsEl = container.querySelector('#aiMessages');
  const form = container.querySelector('#aiForm');
  const input = container.querySelector('#aiPromptInput');
  const sendBtn = container.querySelector('#aiSendBtn');
  const fileInput = container.querySelector('#aiFileInput');
  const attachPreview = container.querySelector('#aiAttachPreview');
  const attachImg = container.querySelector('#aiAttachImg');
  const modelSelect = container.querySelector('#aiModelSelect');
  const usagePill = container.querySelector('#aiUsagePill');
  const screenBar = container.querySelector('#aiScreenBar');
  const screenVideo = container.querySelector('#aiScreenVideo');
  const shareBtn = container.querySelector('#aiShareScreenBtn');

  function activeThread() {
    return threads.find((t) => t.id === activeThreadId) || null;
  }

  function formatAiText(raw) {
    let html = ctx.escapeHtml(String(raw || ''));
    html = html.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/gi, (_, _lang, code) => `<pre style="margin:8px 0;padding:10px 12px;border-radius:10px;background:#07070b;border:1px solid var(--border-3);overflow-x:auto;font-family:var(--font-mono);font-size:12px;"><code>${code}</code></pre>`);
    html = html.replace(/`([^`]+)`/g, '<code style="font-family:var(--font-mono);font-size:12px;padding:1px 5px;border-radius:5px;background:var(--bg-3-base);">$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return html;
  }

  async function saveThreadsToServer() {
    try {
      await fetch('/api/user/state', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aiThreads: threads.slice(0, 25) })
      });
    } catch {}
  }

  function renderThreadList() {
    if (!threads.length) {
      threadListEl.innerHTML = `<div style="font-size:12px;color:var(--text-muted);padding:8px 6px;">No saved chats yet</div>`;
      return;
    }
    threadListEl.innerHTML = threads.map((t) => {
      const act = t.id === activeThreadId;
      return `
        <div data-tid="${ctx.escapeHtml(t.id)}" style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px;border-radius:9px;cursor:pointer;background:${act ? 'color-mix(in srgb,var(--accent) 14%,var(--bg-2-base))' : 'transparent'};border:1px solid ${act ? 'color-mix(in srgb,var(--accent) 36%,transparent)' : 'transparent'};">
          <span style="font-size:12.5px;font-weight:${act ? '700' : '500'};color:${act ? 'var(--bright-text)' : 'var(--text)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;">${ctx.escapeHtml(t.title || 'New Chat')}</span>
          <button type="button" class="tb-icon-btn" data-del-tid="${ctx.escapeHtml(t.id)}" style="width:20px;height:20px;font-size:11px;opacity:0.65;" title="Delete chat">✕</button>
        </div>
      `;
    }).join('');
    threadListEl.querySelectorAll('[data-tid]').forEach((row) => {
      row.onclick = (e) => {
        const del = e.target.closest('[data-del-tid]');
        if (del) {
          e.stopPropagation();
          const delId = del.dataset.delTid;
          threads = threads.filter((x) => x.id !== delId);
          if (activeThreadId === delId) activeThreadId = threads[0]?.id || '';
          renderThreadList();
          renderMessages();
          saveThreadsToServer();
          return;
        }
        activeThreadId = row.dataset.tid;
        renderThreadList();
        renderMessages();
      };
    });
  }

  function renderMessages() {
    const cur = activeThread();
    const msgs = cur ? cur.messages : [];
    if (chatTitleEl) chatTitleEl.textContent = cur ? (cur.title || 'Welcome to Astra AI.') : 'Welcome to Astra AI.';

    if (!msgs.length) {
      msgsEl.innerHTML = `
        <div style="margin:auto;text-align:center;max-width:540px;padding:20px 12px;display:flex;flex-direction:column;align-items:center;gap:10px;">
          <div style="font-size:28px;color:var(--accent);">✦</div>
          <div style="font-size:14px;font-weight:700;color:var(--text-muted);">${ctx.escapeHtml(greeting)}</div>
          <h2 style="margin:0;font-size:26px;font-weight:800;letter-spacing:-0.02em;color:var(--bright-text);">Welcome to Astra AI.</h2>
          <div style="font-size:14px;color:var(--text-muted);">How can I help you today?</div>
          <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:8px;">
            ${['Explain what is on my screen', 'Help me with homework', 'Debug my code', 'Summarize a topic'].map((s) => `<button type="button" class="btn ai-suggest-chip" data-suggest="${ctx.escapeHtml(s)}" style="height:30px;padding:0 12px;font-size:12px;border-radius:999px;">${ctx.escapeHtml(s)}</button>`).join('')}
          </div>
        </div>
      `;
      msgsEl.querySelectorAll('[data-suggest]').forEach((b) => {
        b.onclick = () => {
          if (input) { input.value = b.dataset.suggest; input.focus(); }
        };
      });
      return;
    }

    const STAR_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style="color:var(--accent);flex-shrink:0;"><path d="M12 2 Q12 12 22 12 Q12 12 12 22 Q12 12 2 12 Q12 12 12 2 Z"/></svg>`;
    msgsEl.innerHTML = msgs.map((m) => {
      const isUser = m.role === 'user';
      if (isUser) {
        return `<div style="align-self:flex-end;max-width:76%;padding:10px 14px;border-radius:16px;background:color-mix(in srgb,var(--accent) 18%,var(--bg-3-base));border:1px solid color-mix(in srgb,var(--accent) 36%,transparent);color:var(--bright-text);font-size:13.8px;line-height:1.5;word-break:break-word;white-space:pre-wrap;">${ctx.escapeHtml(m.text)}</div>`;
      }
      return `<div style="align-self:flex-start;max-width:88%;padding:12px 16px;border-radius:16px;background:color-mix(in srgb,var(--bg-2-base) 82%,transparent);border:1px solid var(--border-4);color:var(--bright-text);font-size:13.8px;line-height:1.58;word-break:break-word;"><div style="display:flex;align-items:center;gap:6px;margin-bottom:5px;">${STAR_SVG}<span style="font-size:11.5px;font-weight:700;color:var(--text-muted);">Astra AI</span></div><div>${formatAiText(m.text)}</div></div>`;
    }).join('') + (busy ? `<div style="align-self:flex-start;display:flex;align-items:center;gap:7px;padding:10px 14px;border-radius:14px;background:var(--bg-2-base);border:1px solid var(--border-4);color:var(--text-muted);font-size:13px;">${STAR_SVG}<span>Thinking...</span></div>` : '');
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  function updateUsageUi(u) {
    if (!usagePill || !u) return;
    if (u.unlimited) {
      usagePill.textContent = '∞ Unlimited';
      usagePill.className = 'badge-pill ok';
    } else {
      usagePill.textContent = `${u.remaining}/${u.limit} left`;
      usagePill.className = `badge-pill ${u.remaining <= 3 ? 'warn' : ''}`;
    }
  }

  // Load saved chats & usage from server
  Promise.all([
    fetch('/api/user/state', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null),
    fetch('/api/ai/usage', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null)
  ]).then(([st, us]) => {
    if (st && st.ok && Array.isArray(st.state?.aiThreads)) {
      threads = st.state.aiThreads.filter((t) => t && t.id && Array.isArray(t.messages));
      if (threads.length && !activeThreadId) activeThreadId = threads[0].id;
    }
    if (us && us.ok && us.usage) updateUsageUi(us.usage);
    renderThreadList();
    renderMessages();
  });

  function stopScreenShare() {
    if (screenStream) {
      try { screenStream.getTracks().forEach((t) => t.stop()); } catch {}
      screenStream = null;
    }
    if (screenVideo) screenVideo.srcObject = null;
    if (screenBar) screenBar.style.display = 'none';
    if (shareBtn) {
      shareBtn.classList.remove('btn-accent');
      shareBtn.textContent = '🖥️ Share Screen';
    }
  }

  function captureScreenFrame() {
    if (!screenStream || !screenVideo || screenVideo.readyState < 2) return null;
    try {
      const vw = screenVideo.videoWidth || 1280;
      const vh = screenVideo.videoHeight || 720;
      const scale = Math.min(1, 1280 / vw);
      const cw = Math.max(1, Math.round(vw * scale));
      const ch = Math.max(1, Math.round(vh * scale));
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      canvas.getContext('2d').drawImage(screenVideo, 0, 0, cw, ch);
      return { base64: canvas.toDataURL('image/jpeg', 0.82), mimeType: 'image/jpeg' };
    } catch { return null; }
  }

  shareBtn?.addEventListener('click', async () => {
    if (screenStream) { stopScreenShare(); return; }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      return ctx.showToast('Screen sharing is not supported in this browser.');
    }
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = screenStream.getVideoTracks()[0];
      if (track) track.addEventListener('ended', stopScreenShare);
      if (screenVideo) screenVideo.srcObject = screenStream;
      if (screenBar) screenBar.style.display = 'flex';
      shareBtn.classList.add('btn-accent');
      shareBtn.textContent = '🖥️ Sharing';
    } catch {
      ctx.showToast('Screen share cancelled');
    }
  });
  container.querySelector('#aiStopScreenBtn')?.addEventListener('click', stopScreenShare);
  container.querySelector('#aiToggleSideBtn')?.addEventListener('click', () => {
    if (sidebar) sidebar.style.display = sidebar.style.display === 'none' ? 'flex' : 'none';
  });
  container.querySelector('#aiNewChatBtn')?.addEventListener('click', () => {
    activeThreadId = '';
    renderThreadList();
    renderMessages();
    input?.focus();
  });

  modelSelect?.addEventListener('change', () => {
    selectedModel = modelSelect.value;
    try { localStorage.setItem(AI_MODEL_STORAGE, selectedModel); } catch {}
  });

  container.querySelector('#aiKeyBtn')?.addEventListener('click', () => {
    const curKey = localStorage.getItem(AI_KEY_STORAGE) || '';
    ctx.openModal(`
      <div class="modal-head"><span>Astra AI API Key</span><button type="button" class="tb-icon-btn" id="mClose">✕</button></div>
      <div style="font-size:12.5px;color:var(--text-muted);">Optional custom API key (server key is used automatically).</div>
      <input type="password" class="field-input" id="mOrKey" placeholder="sk-..." value="${ctx.escapeHtml(curKey)}" />
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
        <button type="button" class="btn" id="mClearKey">Remove</button>
        <button type="button" class="btn btn-accent" id="mSaveKey">Save</button>
      </div>
    `, (card) => {
      card.querySelector('#mClose').onclick = ctx.closeModal;
      card.querySelector('#mClearKey').onclick = () => {
        try { localStorage.removeItem(AI_KEY_STORAGE); } catch {}
        ctx.closeModal();
        ctx.showToast('Removed saved key');
      };
      card.querySelector('#mSaveKey').onclick = () => {
        const v = card.querySelector('#mOrKey').value.trim();
        try {
          if (v) localStorage.setItem(AI_KEY_STORAGE, v);
          else localStorage.removeItem(AI_KEY_STORAGE);
        } catch {}
        ctx.closeModal();
        ctx.showToast(v ? 'Saved API key' : 'Cleared key');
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

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form?.requestSubmit();
    }
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const prompt = input.value.trim();
    const screenFrame = !pendingImg ? captureScreenFrame() : null;
    const imgPayload = pendingImg || screenFrame;
    if (!prompt && !imgPayload) return;

    let cur = activeThread();
    if (!cur) {
      cur = {
        id: 't_' + Date.now().toString(36),
        title: (prompt || 'Screen Help').slice(0, 42),
        updatedAt: Date.now(),
        messages: []
      };
      threads.unshift(cur);
      activeThreadId = cur.id;
    }

    const userText = prompt || (screenFrame ? '[Screen captured]' : '[Image attached]');
    const priorHistory = cur.messages.slice(-10);
    cur.messages.push({ role: 'user', text: userText });
    cur.updatedAt = Date.now();
    input.value = '';
    pendingImg = null;
    attachPreview.style.display = 'none';
    if (fileInput) fileInput.value = '';

    busy = true;
    sendBtn.disabled = true;
    renderThreadList();
    renderMessages();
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
      if (r.status === 401) {
        ctx.showToast('Session expired — reload and sign in again');
      }
      if (j && j.usage) updateUsageUi(j.usage);
      const reply = (r.ok && j && j.ok && j.reply)
        ? j.reply
        : (r.status === 401 ? 'Your session expired after a server update. Reload the page and sign back in to continue.' : (j.error || `Error (${r.status})`));
      cur.messages.push({ role: 'model', text: reply, reasoning_details: j.reasoning_details || undefined });
      cur.updatedAt = Date.now();
      saveThreadsToServer();
    } catch {
      cur.messages.push({ role: 'model', text: 'Network error reaching Astra AI.' });
    } finally {
      busy = false;
      sendBtn.disabled = false;
      renderThreadList();
      renderMessages();
    }
  });

  renderThreadList();
  renderMessages();

  return () => {
    stopScreenShare();
  };
}
