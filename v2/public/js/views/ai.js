// Lazy-loaded Astra AI View (/ai) - Reference-Grade Layout (Sidebar Search, Usage Bar, 2x2 Cards, Bottom Model Popover, Screen Share)
const AI_MODEL_STORAGE = 'astra.ai.model';

const MODELS = [
  { id: 'nvidia/nemotron-3.5-super-vl:free', label: 'Astra Vision · Auto', desc: 'Best for vision, math & screenshots' },
  { id: 'google/gemma-3-27b-it:free', label: 'Astra Vision · Fast', desc: 'Quick vision & reading comprehension' },
  { id: 'deepseek/deepseek-chat-v3-0324:free', label: 'Astra Pro · DeepSeek', desc: 'Deep coding & reasoning' },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Astra Fast · Llama', desc: 'Fast everyday answers' },
  { id: 'qwen/qwen3-32b:free', label: 'Astra Logic · Qwen', desc: 'Step-by-step math & logic' }
];

const SUGGESTIONS = [
  { title: 'Explain a concept', sub: 'Break down a tricky topic in plain language', prompt: 'Explain how this works in simple terms: ' },
  { title: 'Write or debug code', sub: 'Draft a function, script, or fix an error', prompt: 'Help me write or debug this code: ' },
  { title: 'Solve a math problem', sub: 'Step-by-step math help or from a screenshot', prompt: 'Solve this step by step: ' },
  { title: 'Summarize notes', sub: 'Condense long reading down to key points', prompt: 'Summarize the key points of this: ' }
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
  let searchQuery = '';
  let pendingImg = null;
  let screenStream = null;
  let busy = false;
  let menuOpen = false;
  let selectedModel = localStorage.getItem(AI_MODEL_STORAGE) || MODELS[0].id;
  if (!MODELS.some((m) => m.id === selectedModel)) selectedModel = MODELS[0].id;

  const userName = ctx.appState.user?.displayName || ctx.appState.user?.username || '';
  const greeting = getTimeGreeting(userName);
  const STAR_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style="color:var(--accent);flex-shrink:0;"><path d="M12 2 Q12 12 22 12 Q12 12 12 22 Q12 12 2 12 Q12 12 12 2 Z"/></svg>`;
  const SCREEN_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`;
  const EDIT_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>`;

  container.innerHTML = `
    <div style="display:flex;margin:-16px -20px;height:calc(100% + 32px);min-height:0;overflow:hidden;">
      <aside id="aiSidebar" style="width:248px;flex-shrink:0;border-right:1px solid var(--border-4);background:color-mix(in srgb,var(--bg-1-base) 86%,transparent);display:flex;flex-direction:column;padding:12px 10px;gap:10px;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:2px 6px;">
          <div style="display:flex;align-items:center;gap:7px;font-size:14px;font-weight:800;color:var(--bright-text);">
            ${STAR_SVG}<span>Astra AI</span>
          </div>
          <button type="button" class="tb-icon-btn" id="aiNewChatBtn" title="New Chat" style="width:28px;height:28px;">${EDIT_SVG}</button>
        </div>
        <input type="text" id="aiSearchInput" class="field-input" placeholder="Search chats..." style="height:32px;font-size:12px;border-radius:9px;" />
        <div style="font-size:10.5px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted);padding:2px 6px 0;">Chats</div>
        <div id="aiThreadList" style="flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:3px;"></div>
        <div id="aiUsageBox" style="padding:10px;border-radius:12px;background:var(--bg-2-base);border:1px solid var(--border-4);display:flex;flex-direction:column;gap:7px;">
          <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;">
            <span style="color:var(--text-muted);font-weight:600;">Messages today</span>
            <strong id="aiUsageText" style="color:var(--bright-text);">...</strong>
          </div>
          <div style="height:5px;border-radius:999px;background:var(--bg-4-base);overflow:hidden;">
            <div id="aiUsageBar" style="height:100%;width:0%;background:var(--accent);border-radius:999px;transition:width 0.25s ease;"></div>
          </div>
          <button type="button" class="btn" id="aiUpgradeBtn" style="display:none;width:100%;height:28px;font-size:11.5px;justify-content:center;">Upgrade for Unlimited</button>
        </div>
      </aside>

      <section style="flex:1;min-width:0;display:flex;flex-direction:column;height:100%;padding:12px 20px 10px;position:relative;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;max-width:820px;width:100%;margin:0 auto 6px;">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <button type="button" class="tb-icon-btn" id="aiToggleSideBtn" title="Toggle sidebar">☰</button>
            <span id="aiChatTitle" style="font-size:13.5px;font-weight:700;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Welcome to Astra AI.</span>
          </div>
          <button type="button" class="btn" id="aiShareScreenBtn" style="height:30px;padding:0 11px;font-size:12px;border-radius:999px;gap:6px;" title="Share screen">${SCREEN_SVG}<span>Share Screen</span></button>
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

          <div id="aiModelMenu" style="display:none;position:absolute;right:52px;bottom:84px;z-index:30;width:260px;padding:6px;border-radius:14px;background:#141419;border:1px solid var(--border-2);box-shadow:0 16px 40px rgba(0,0,0,0.75);flex-direction:column;gap:2px;"></div>

          <form id="aiForm" style="display:flex;flex-direction:column;gap:6px;padding:10px 12px 8px 14px;border-radius:20px;background:#16161b;border:1px solid var(--border-3);box-shadow:0 8px 28px rgba(0,0,0,0.45);">
            <input type="file" id="aiFileInput" accept="image/*" style="display:none;" />
            <input type="text" id="aiPromptInput" placeholder="Message Astra AI" autocomplete="off" style="width:100%;height:34px;background:transparent;border:none;outline:none;color:var(--bright-text);font-size:14.2px;" />
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div style="display:flex;align-items:center;gap:4px;">
                <button type="button" class="tb-icon-btn" id="aiAttachBtn" title="Attach image" style="width:30px;height:30px;border-radius:8px;font-size:16px;">+</button>
                <button type="button" class="tb-icon-btn" id="aiQuickScreenBtn" title="Share screen" style="width:30px;height:30px;border-radius:8px;">${SCREEN_SVG}</button>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" id="aiModelBtn" style="height:30px;padding:0 11px;border-radius:999px;border:1px solid var(--border-4);background:#202028;color:var(--bright-text);font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:6px;">
                  ${STAR_SVG}
                  <span id="aiModelBtnLabel">Astra Vision · Auto</span>
                  <span style="font-size:10px;opacity:0.7;">▾</span>
                </button>
                <button type="submit" class="btn btn-accent" id="aiSendBtn" style="width:32px;height:32px;padding:0;border-radius:50%;font-size:15px;justify-content:center;" title="Send">↑</button>
              </div>
            </div>
          </form>
          <div style="text-align:center;font-size:11px;color:var(--text-muted);margin-top:6px;">Astra AI can make mistakes, so double-check it.</div>
        </div>
      </section>
    </div>
  `;

  const sidebar = container.querySelector('#aiSidebar');
  const threadListEl = container.querySelector('#aiThreadList');
  const searchInput = container.querySelector('#aiSearchInput');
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
  const usageText = container.querySelector('#aiUsageText');
  const usageBar = container.querySelector('#aiUsageBar');
  const upgradeBtn = container.querySelector('#aiUpgradeBtn');
  const screenBar = container.querySelector('#aiScreenBar');
  const screenVideo = container.querySelector('#aiScreenVideo');
  const shareBtn = container.querySelector('#aiShareScreenBtn');

  function syncModelUi() {
    const cur = MODELS.find((m) => m.id === selectedModel) || MODELS[0];
    if (modelBtnLabel) modelBtnLabel.textContent = cur.label;
    if (modelMenu) {
      modelMenu.innerHTML = MODELS.map((m) => {
        const act = m.id === selectedModel;
        return `<button type="button" data-pick-model="${ctx.escapeHtml(m.id)}" style="width:100%;text-align:left;padding:8px 10px;border-radius:10px;border:none;background:${act ? 'rgba(255,255,255,0.1)' : 'transparent'};color:#f4f4f6;cursor:pointer;display:flex;flex-direction:column;gap:2px;"><div style="display:flex;align-items:center;justify-content:space-between;font-size:12.5px;font-weight:700;"><span>${ctx.escapeHtml(m.label)}</span>${act ? '<span style="color:var(--accent);">✓</span>' : ''}</div><div style="font-size:11px;color:#9ca3af;">${ctx.escapeHtml(m.desc)}</div></button>`;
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
    if (menuOpen && !modelMenu.contains(e.target) && !modelBtn.contains(e.target)) {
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
    const q = searchQuery.trim().toLowerCase();
    const visible = q ? threads.filter((t) => (t.title || '').toLowerCase().includes(q)) : threads;
    if (!visible.length) {
      threadListEl.innerHTML = `<div style="font-size:12px;color:var(--text-muted);padding:8px;">${q ? 'No matching chats' : 'No saved chats yet'}</div>`;
      return;
    }
    threadListEl.innerHTML = visible.map((t) => {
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
    if (chatTitleEl) chatTitleEl.textContent = cur ? (cur.title || 'Welcome to Astra AI.') : 'Welcome to Astra AI.';

    if (!msgs.length) {
      msgsEl.innerHTML = `<div style="margin:auto;text-align:center;max-width:560px;padding:18px 12px;display:flex;flex-direction:column;align-items:center;gap:10px;"><div>${STAR_SVG}</div><div style="font-size:13.5px;font-weight:700;color:var(--text-muted);">${ctx.escapeHtml(greeting)}</div><h2 style="margin:0;font-size:26px;font-weight:800;letter-spacing:-0.02em;color:var(--bright-text);">Welcome to Astra AI.</h2><div style="font-size:14px;color:var(--text-muted);">How can I help you today?</div><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;width:100%;margin-top:10px;text-align:left;">${SUGGESTIONS.map((s) => `<button type="button" data-suggest="${ctx.escapeHtml(s.prompt)}" style="padding:12px 14px;border-radius:12px;border:1px solid var(--border-4);background:color-mix(in srgb,var(--bg-2-base) 76%,transparent);cursor:pointer;display:flex;flex-direction:column;gap:3px;"><span style="font-size:13px;font-weight:700;color:var(--bright-text);">${ctx.escapeHtml(s.title)}</span><span style="font-size:11.5px;color:var(--text-muted);line-height:1.35;">${ctx.escapeHtml(s.sub)}</span></button>`).join('')}</div></div>`;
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
    if (!u) return;
    if (u.unlimited) {
      if (usageText) usageText.textContent = 'Unlimited';
      if (usageBar) usageBar.style.width = '100%';
      if (upgradeBtn) upgradeBtn.style.display = 'none';
    } else {
      const pct = Math.min(100, Math.round(((u.used || 0) / Math.max(1, u.limit || 15)) * 100));
      if (usageText) usageText.textContent = `${u.used || 0} / ${u.limit || 15}`;
      if (usageBar) usageBar.style.width = `${pct}%`;
      if (upgradeBtn) upgradeBtn.style.display = 'inline-flex';
    }
  }

  upgradeBtn?.addEventListener('click', () => ctx.navigateRoute('/plans'));
  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value || '';
    renderThreadList();
  });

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
      shareBtn.innerHTML = `${SCREEN_SVG}<span>Share Screen</span>`;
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

  async function toggleScreenShare() {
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
      if (shareBtn) {
        shareBtn.classList.add('btn-accent');
        shareBtn.innerHTML = `${SCREEN_SVG}<span>Sharing</span>`;
      }
    } catch {
      ctx.showToast('Screen share cancelled');
    }
  }
  shareBtn?.addEventListener('click', toggleScreenShare);
  container.querySelector('#aiQuickScreenBtn')?.addEventListener('click', toggleScreenShare);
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
