// Lazy-loaded Astra AI View (/ai) - Google Gemini Layout, Custom Dark Model Popover, Server-Saved Chats & Screen Share
const AI_MODEL_STORAGE = 'astra.ai.model';

const MODELS = [
  { id: 'nvidia/nemotron-3.5-super-vl:free', label: 'Auto', desc: 'Best for vision, math & screenshots' },
  { id: 'google/gemma-3-27b-it:free', label: 'Gemma Vision', desc: 'Fast backup vision & reading' },
  { id: 'deepseek/deepseek-chat-v3-0324:free', label: 'DeepSeek V3', desc: 'Deep coding & reasoning' },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3', desc: 'Fast everyday answers' },
  { id: 'qwen/qwen3-32b:free', label: 'Qwen 3', desc: 'Step-by-step math & logic' }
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
  let menuOpen = false;
  let selectedModel = localStorage.getItem(AI_MODEL_STORAGE) || MODELS[0].id;
  if (!MODELS.some((m) => m.id === selectedModel)) selectedModel = MODELS[0].id;

  const userName = ctx.appState.user?.displayName || ctx.appState.user?.username || '';
  const greeting = getTimeGreeting(userName);

  const STAR_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style="color:var(--accent);flex-shrink:0;"><path d="M12 2 Q12 12 22 12 Q12 12 12 22 Q12 12 2 12 Q12 12 12 2 Z"/></svg>`;

  container.innerHTML = `
    <div style="display:flex;height:100%;min-height:0;overflow:hidden;">
      <aside id="aiSidebar" style="width:232px;flex-shrink:0;border-right:1px solid var(--border-4);background:color-mix(in srgb,var(--bg-1-base) 82%,transparent);display:flex;flex-direction:column;padding:12px 10px;gap:10px;">
        <button type="button" class="btn" id="aiNewChatBtn" style="width:100%;height:36px;font-size:13px;justify-content:flex-start;gap:8px;padding:0 12px;">
          <span>✎</span><span>New chat</span>
        </button>
        <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);padding:4px 8px 0;">Recent</div>
        <div id="aiThreadList" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:3px;"></div>
        <div style="border-top:1px solid var(--border-4);padding-top:8px;display:flex;align-items:center;justify-content:space-between;gap:6px;padding-left:4px;">
          <span style="font-size:12px;font-weight:600;color:var(--text-muted);">${ctx.escapeHtml(userName || 'User')}</span>
          <span class="badge-pill" id="aiUsagePill" style="font-size:11px;">...</span>
        </div>
      </aside>

      <section style="flex:1;min-width:0;display:flex;flex-direction:column;height:100%;padding:12px 20px 10px;position:relative;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;max-width:820px;width:100%;margin:0 auto 6px;">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <button type="button" class="tb-icon-btn" id="aiToggleSideBtn" title="Toggle sidebar">☰</button>
            <span id="aiChatTitle" style="font-size:14px;font-weight:700;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Astra AI</span>
          </div>
          <button type="button" class="btn" id="aiShareScreenBtn" style="height:30px;padding:0 11px;font-size:12px;border-radius:999px;" title="Share screen">🖥️ Share Screen</button>
        </div>

        <div id="aiScreenBar" style="display:none;align-items:center;gap:12px;padding:8px 12px;border-radius:14px;max-width:820px;width:100%;margin:0 auto 8px;background:color-mix(in srgb,var(--accent) 10%,var(--bg-2-base));border:1px solid color-mix(in srgb,var(--accent) 36%,transparent);">
          <video id="aiScreenVideo" autoplay muted playsinline style="width:96px;height:54px;border-radius:8px;object-fit:cover;background:#000;"></video>
          <div style="flex:1;min-width:0;">
            <div style="font-size:12.5px;font-weight:700;color:var(--bright-text);">Screen Share Active</div>
            <div style="font-size:11px;color:var(--text-muted);">Every message captures your current screen.</div>
          </div>
          <button type="button" class="btn" id="aiStopScreenBtn" style="height:28px;padding:0 10px;font-size:11.5px;">Stop</button>
        </div>

        <div id="aiMessages" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:20px;padding:12px 4px 18px;max-width:780px;width:100%;margin:0 auto;"></div>

        <div style="max-width:740px;width:100%;margin:0 auto;position:relative;">
          <div id="aiAttachPreview" style="display:none;align-items:center;gap:10px;padding:7px 12px;margin-bottom:8px;border-radius:12px;background:var(--bg-2-base);border:1px solid var(--border-3);">
            <img id="aiAttachImg" alt="" style="width:38px;height:38px;border-radius:8px;object-fit:cover;" />
            <span style="font-size:12px;color:var(--text-muted);flex:1;">Image attached</span>
            <button type="button" class="tb-icon-btn" id="aiAttachRm">✕</button>
          </div>

          <div id="aiModelMenu" style="display:none;position:absolute;right:48px;bottom:66px;z-index:30;width:250px;padding:6px;border-radius:14px;background:#141419;border:1px solid var(--border-2);box-shadow:0 16px 40px rgba(0,0,0,0.72);flex-direction:column;gap:2px;"></div>

          <form id="aiForm" style="display:flex;align-items:center;gap:8px;padding:8px 10px 8px 12px;border-radius:999px;background:#18181d;border:1px solid var(--border-3);box-shadow:0 8px 28px rgba(0,0,0,0.45);">
            <input type="file" id="aiFileInput" accept="image/*" style="display:none;" />
            <button type="button" class="tb-icon-btn" id="aiAttachBtn" title="Add image" style="width:34px;height:34px;border-radius:50%;font-size:18px;">+</button>
            <input type="text" id="aiPromptInput" placeholder="Ask Astra AI" autocomplete="off" style="flex:1;min-width:0;height:36px;background:transparent;border:none;outline:none;color:var(--bright-text);font-size:14.5px;" />
            <button type="button" id="aiModelBtn" style="height:32px;padding:0 11px;border-radius:999px;border:none;background:transparent;color:var(--text-muted);font-size:13px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">
              <span id="aiModelBtnLabel">Auto</span>
              <span style="font-size:10px;">▾</span>
            </button>
            <button type="submit" class="btn btn-accent" id="aiSendBtn" style="width:34px;height:34px;padding:0;border-radius:50%;font-size:15px;justify-content:center;" title="Send">↑</button>
          </form>
          <div style="text-align:center;font-size:11px;color:var(--text-muted);margin-top:6px;">Astra AI can make mistakes, so double-check it.</div>
        </div>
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
  const modelBtn = container.querySelector('#aiModelBtn');
  const modelBtnLabel = container.querySelector('#aiModelBtnLabel');
  const modelMenu = container.querySelector('#aiModelMenu');
  const usagePill = container.querySelector('#aiUsagePill');
  const screenBar = container.querySelector('#aiScreenBar');
  const screenVideo = container.querySelector('#aiScreenVideo');
  const shareBtn = container.querySelector('#aiShareScreenBtn');

  function syncModelUi() {
    const cur = MODELS.find((m) => m.id === selectedModel) || MODELS[0];
    if (modelBtnLabel) modelBtnLabel.textContent = cur.label;
    if (modelMenu) {
      modelMenu.innerHTML = MODELS.map((m) => {
        const act = m.id === selectedModel;
        return `<button type="button" data-pick-model="${ctx.escapeHtml(m.id)}" style="width:100%;text-align:left;padding:8px 10px;border-radius:10px;border:none;background:${act ? 'rgba(255,255,255,0.1)' : 'transparent'};color:#f4f4f6;cursor:pointer;display:flex;flex-direction:column;gap:2px;"><div style="display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:700;"><span>${ctx.escapeHtml(m.label)}</span>${act ? '<span style="color:var(--accent);">✓</span>' : ''}</div><div style="font-size:11px;color:#9ca3af;">${ctx.escapeHtml(m.desc)}</div></button>`;
      }).join('');
      modelMenu.querySelectorAll('[data-pick-model]').forEach((b) => {
        b.onclick = () => {
          selectedModel = b.dataset.pickModel;
          try { localStorage.setItem(AI_MODEL_STORAGE, selectedModel); } catch {}
          menuOpen = false;
          modelMenu.style.display = 'none';
          syncModelUi();
        };
      });
    }
  }
  syncModelUi();

  modelBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    menuOpen = !menuOpen;
    modelMenu.style.display = menuOpen ? 'flex' : 'none';
  });
  const closeMenuOnDoc = (e) => {
    if (menuOpen && !modelMenu.contains(e.target) && e.target !== modelBtn) {
      menuOpen = false;
      modelMenu.style.display = 'none';
    }
  };
  document.addEventListener('click', closeMenuOnDoc);

  function activeThread() {
    return threads.find((t) => t.id === activeThreadId) || null;
  }

  function formatAiText(raw) {
    let html = ctx.escapeHtml(String(raw || ''));
    html = html.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/gi, (_, _lang, code) => `<pre style="margin:10px 0;padding:12px 14px;border-radius:12px;background:#0a0a0f;border:1px solid var(--border-3);overflow-x:auto;font-family:var(--font-mono);font-size:12.5px;"><code>${code}</code></pre>`);
    html = html.replace(/`([^`]+)`/g, '<code style="font-family:var(--font-mono);font-size:12.5px;padding:1px 6px;border-radius:6px;background:var(--bg-3-base);">$1</code>');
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
      threadListEl.innerHTML = `<div style="font-size:12px;color:var(--text-muted);padding:8px;">No saved chats yet</div>`;
      return;
    }
    threadListEl.innerHTML = threads.map((t) => {
      const act = t.id === activeThreadId;
      return `<div data-tid="${ctx.escapeHtml(t.id)}" style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px;border-radius:9px;cursor:pointer;background:${act ? 'rgba(255,255,255,0.09)' : 'transparent'};"><span style="font-size:12.5px;font-weight:${act ? '700' : '500'};color:${act ? 'var(--bright-text)' : 'var(--text)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;">${ctx.escapeHtml(t.title || 'New chat')}</span><button type="button" class="tb-icon-btn" data-del-tid="${ctx.escapeHtml(t.id)}" style="width:20px;height:20px;font-size:11px;opacity:0.6;" title="Delete">✕</button></div>`;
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
    if (chatTitleEl) chatTitleEl.textContent = cur ? (cur.title || 'Astra AI') : 'Astra AI';

    if (!msgs.length) {
      msgsEl.innerHTML = `<div style="margin:auto;text-align:center;max-width:540px;padding:20px 12px;display:flex;flex-direction:column;align-items:center;gap:10px;"><div>${STAR_SVG}</div><div style="font-size:14px;font-weight:700;color:var(--text-muted);">${ctx.escapeHtml(greeting)}</div><h2 style="margin:0;font-size:26px;font-weight:800;letter-spacing:-0.02em;color:var(--bright-text);">Welcome to Astra AI.</h2><div style="font-size:14px;color:var(--text-muted);">How can I help you today?</div><div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:8px;">${['Explain what is on my screen', 'Help me with math', 'Debug my code', 'Summarize notes'].map((s) => `<button type="button" class="btn" data-suggest="${ctx.escapeHtml(s)}" style="height:30px;padding:0 12px;font-size:12px;border-radius:999px;">${ctx.escapeHtml(s)}</button>`).join('')}</div></div>`;
      msgsEl.querySelectorAll('[data-suggest]').forEach((b) => {
        b.onclick = () => { if (input) { input.value = b.dataset.suggest; input.focus(); } };
      });
      return;
    }

    msgsEl.innerHTML = msgs.map((m) => {
      if (m.role === 'user') {
        return `<div style="align-self:flex-end;max-width:74%;padding:11px 16px;border-radius:20px;background:#1d1e24;color:var(--bright-text);font-size:14px;line-height:1.5;word-break:break-word;white-space:pre-wrap;">${ctx.escapeHtml(m.text)}</div>`;
      }
      return `<div style="align-self:flex-start;width:100%;display:flex;align-items:flex-start;gap:12px;padding:4px 2px;color:var(--bright-text);font-size:14.2px;line-height:1.65;word-break:break-word;"><div style="margin-top:4px;">${STAR_SVG}</div><div style="flex:1;min-width:0;white-space:pre-wrap;">${formatAiText(m.text)}</div></div>`;
    }).join('') + (busy ? `<div style="align-self:flex-start;display:flex;align-items:center;gap:10px;padding:4px 2px;color:var(--text-muted);font-size:13.5px;">${STAR_SVG}<span>Thinking...</span></div>` : '');
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  function updateUsageUi(u) {
    if (!usagePill || !u) return;
    if (u.unlimited) {
      usagePill.textContent = '∞';
      usagePill.className = 'badge-pill ok';
    } else {
      usagePill.textContent = `${u.remaining}/${u.limit}`;
      usagePill.className = `badge-pill ${u.remaining <= 3 ? 'warn' : ''}`;
    }
  }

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
      const r = await fetch('/api/ai/openrouter', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          model: selectedModel,
          history: priorHistory,
          imageBase64: imgPayload ? imgPayload.base64 : '',
          mimeType: imgPayload ? imgPayload.mimeType : ''
        })
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) ctx.showToast('Session expired — reload and sign in again');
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
    document.removeEventListener('click', closeMenuOnDoc);
    stopScreenShare();
  };
}
