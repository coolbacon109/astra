// Lazy-loaded PC Viewer (Beta) (/pc) - Pure WebSocket remote desktop (works even when WebRTC is disabled)
const SAVED_PCS_KEY = 'astra.pc.saved';

function readSavedPcs() {
  try {
    const arr = JSON.parse(localStorage.getItem(SAVED_PCS_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

function savePcEntry(code, name) {
  const cleanCode = normalizePcCode(code);
  if (!cleanCode) return;
  const list = readSavedPcs().filter((x) => x && x.code !== cleanCode);
  list.unshift({ code: cleanCode, name: String(name || cleanCode).slice(0, 48), lastSeen: Date.now() });
  try { localStorage.setItem(SAVED_PCS_KEY, JSON.stringify(list.slice(0, 12))); } catch {}
  try { window.dispatchEvent(new CustomEvent('astra:sync-dirty')); } catch {}
}

function removeSavedPc(code) {
  const cleanCode = normalizePcCode(code);
  const list = readSavedPcs().filter((x) => x && x.code !== cleanCode);
  try { localStorage.setItem(SAVED_PCS_KEY, JSON.stringify(list)); } catch {}
  try { window.dispatchEvent(new CustomEvent('astra:sync-dirty')); } catch {}
}

function normalizePcCode(raw) {
  const alnum = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (alnum.length <= 4) return alnum;
  return `${alnum.slice(0, 4)}-${alnum.slice(4)}`;
}

function randomPcCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    if (i === 4) out += '-';
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');

  let activeTab = 'control'; // control | add
  let createdLink = null; // { code, name }
  let activeWs = null;
  let connectedPc = null; // { code, name, w, h, fps }
  let viewerToken = '';
  try {
    viewerToken = localStorage.getItem('astra.pc.token') || '';
    if (!viewerToken) {
      viewerToken = Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem('astra.pc.token', viewerToken);
    }
  } catch {
    viewerToken = Math.random().toString(36).slice(2);
  }

  function disconnectViewer() {
    if (activeWs) {
      try { activeWs.close(); } catch {}
      activeWs = null;
    }
    connectedPc = null;
  }

  function connectToPc(rawCode, pcName = '') {
    const code = normalizePcCode(rawCode);
    if (code.replace(/-/g, '').length < 8) {
      ctx.showToast('Enter an 8-character PC code (XXXX-XXXX)');
      return;
    }
    disconnectViewer();
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    const ws = new WebSocket(`${proto}${location.host}/pc-ws`);
    activeWs = ws;
    connectedPc = { code, name: pcName || code, status: 'Connecting...', w: 1280, h: 720, fps: 0 };
    render();

    let framesThisSec = 0;
    let lastFpsTs = performance.now();

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'connect-viewer', code, token: viewerToken }));
      if (connectedPc) {
        connectedPc.status = 'Waiting for approval on PC...';
        const stEl = container.querySelector('#pcStatusText');
        if (stEl) stEl.textContent = connectedPc.status;
      }
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'approved') {
          savePcEntry(code, msg.name || pcName || code);
          if (connectedPc) {
            connectedPc.name = msg.name || connectedPc.name;
            connectedPc.status = 'Connected (WebSocket)';
          }
          const stEl = container.querySelector('#pcStatusText');
          if (stEl) stEl.textContent = 'Connected (WebSocket)';
          return;
        }
        if (msg.type === 'denied') {
          ctx.showToast(msg.reason || 'Connection declined on host PC');
          disconnectViewer();
          render();
          return;
        }
        if (msg.type === 'error') {
          ctx.showToast(msg.error || 'PC not online');
          disconnectViewer();
          render();
          return;
        }
        if (msg.type === 'frame' && msg.data) {
          const canvas = container.querySelector('#pcRemoteCanvas');
          if (!canvas) return;
          const img = new Image();
          img.onload = () => {
            if (canvas.width !== img.width || canvas.height !== img.height) {
              canvas.width = img.width;
              canvas.height = img.height;
              if (connectedPc) { connectedPc.w = img.width; connectedPc.h = img.height; }
            }
            const g = canvas.getContext('2d');
            if (g) g.drawImage(img, 0, 0);
            framesThisSec++;
            const now = performance.now();
            if (now - lastFpsTs >= 1000) {
              const fpsEl = container.querySelector('#pcFpsBadge');
              if (fpsEl) fpsEl.textContent = `${framesThisSec} fps`;
              framesThisSec = 0;
              lastFpsTs = now;
            }
          };
          img.src = `data:image/jpeg;base64,${msg.data}`;
        }
      } catch {}
    };

    ws.onclose = () => {
      if (activeWs === ws) {
        activeWs = null;
        if (connectedPc) {
          connectedPc = null;
          render();
        }
      }
    };
  }

  function sendInput(payload) {
    if (activeWs && activeWs.readyState === 1) {
      activeWs.send(JSON.stringify({ type: 'input', ...payload }));
    }
  }

  function render() {
    if (connectedPc) {
      container.innerHTML = `
        <div class="page-wrap" style="max-width:1280px;">
          <div class="page-header">
            <div style="display:flex;align-items:center;gap:10px;">
              <h1 class="page-title">${ctx.escapeHtml(connectedPc.name)}</h1>
              <span class="badge-pill">Beta</span>
              <span class="badge-pill" id="pcStatusText">${ctx.escapeHtml(connectedPc.status)}</span>
              <span class="badge-pill" id="pcFpsBadge">0 fps</span>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn" id="pcFsBtn">Fullscreen</button>
              <button type="button" class="btn btn-accent" id="pcDiscBtn">Disconnect</button>
            </div>
          </div>
          <div style="background:#000;border-radius:14px;border:1px solid var(--border-3);overflow:hidden;display:flex;justify-content:center;align-items:center;min-height:460px;">
            <canvas id="pcRemoteCanvas" tabindex="0" style="max-width:100%;max-height:72vh;outline:none;cursor:crosshair;"></canvas>
          </div>
        </div>
      `;
      container.querySelector('#pcDiscBtn')?.addEventListener('click', () => { disconnectViewer(); render(); });
      const canvas = container.querySelector('#pcRemoteCanvas');
      container.querySelector('#pcFsBtn')?.addEventListener('click', () => {
        canvas?.requestFullscreen?.().catch(() => {});
      });
      if (canvas) {
        const relCoords = (e) => {
          const r = canvas.getBoundingClientRect();
          const nx = Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1)));
          const ny = Math.min(1, Math.max(0, (e.clientY - r.top) / (r.height || 1)));
          return { x: Number(nx.toFixed(4)), y: Number(ny.toFixed(4)) };
        };
        let lastMove = 0;
        canvas.addEventListener('mousemove', (e) => {
          const now = performance.now();
          if (now - lastMove < 35) return;
          lastMove = now;
          sendInput({ kind: 'move', ...relCoords(e) });
        });
        canvas.addEventListener('mousedown', (e) => {
          canvas.focus();
          sendInput({ kind: 'down', button: e.button, ...relCoords(e) });
        });
        canvas.addEventListener('mouseup', (e) => sendInput({ kind: 'up', button: e.button, ...relCoords(e) }));
        canvas.addEventListener('contextmenu', (e) => e.preventDefault());
        canvas.addEventListener('wheel', (e) => {
          e.preventDefault();
          sendInput({ kind: 'wheel', dy: Math.sign(e.deltaY) * -120 });
        }, { passive: false });
        canvas.addEventListener('keydown', (e) => {
          e.preventDefault();
          sendInput({ kind: 'key', keyCode: e.keyCode, key: e.key });
        });
      }
      return;
    }

    const saved = readSavedPcs();
    container.innerHTML = `
      <div class="page-wrap" style="max-width:860px;">
        <div class="page-header">
          <div>
            <div style="display:flex;align-items:center;gap:10px;">
              <h1 class="page-title">PC Viewer</h1>
              <span class="badge-pill">Beta</span>
            </div>
            <div class="page-sub">Control your Windows PC from anywhere over WebSockets (works even when WebRTC is disabled). Nothing is recorded, and connections require approval on your PC.</div>
          </div>
        </div>

        <div style="display:flex;gap:18px;border-bottom:1px solid var(--border-4);padding-bottom:2px;">
          <button type="button" class="btn ${activeTab === 'control' ? 'btn-accent' : ''}" id="pcTabControl">Control a PC</button>
          <button type="button" class="btn ${activeTab === 'add' ? 'btn-accent' : ''}" id="pcTabAdd">Add my home PC</button>
        </div>

        ${activeTab === 'control' ? `
          <div class="surface-card" style="display:flex;flex-direction:column;gap:12px;">
            <div style="font-size:15px;font-weight:700;color:var(--bright-text);">Connect with a code</div>
            <div style="font-size:12.5px;color:var(--text-muted);">Enter the 8-character code shown on your home PC.</div>
            <form id="pcConnectForm" style="display:flex;gap:10px;flex-wrap:wrap;">
              <input class="field-input" id="pcCodeInput" placeholder="X X X X - X X X X" maxlength="9" style="flex:1;min-width:220px;font-family:var(--font-mono);letter-spacing:0.14em;text-transform:uppercase;" />
              <button type="submit" class="btn btn-accent">Connect</button>
            </form>
          </div>

          <div class="surface-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <div>
              <div style="font-size:15px;font-weight:700;color:var(--bright-text);">Parsec Web &amp; Remote Desktop</div>
              <div style="font-size:12.5px;color:var(--text-muted);margin-top:2px;">Low-latency 60fps PC streaming through Parsec Web or Chrome Remote Desktop via Astra Proxy.</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-accent" id="pcOpenParsecBtn">Open Parsec Web</button>
              <button type="button" class="btn" id="pcOpenCrdBtn">Chrome Remote Desktop</button>
            </div>
          </div>

          <div class="surface-card" style="display:flex;flex-direction:column;gap:10px;">
            <div style="font-size:15px;font-weight:700;color:var(--bright-text);">Your PCs</div>
            ${saved.length ? saved.map((p) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:10px;background:var(--bg-2-base);border:1px solid var(--border-3);">
                <div>
                  <div style="font-size:13.5px;font-weight:700;color:var(--bright-text);">${ctx.escapeHtml(p.name)}</div>
                  <div style="font-size:11.5px;color:var(--text-muted);font-family:var(--font-mono);">${ctx.escapeHtml(p.code)}</div>
                </div>
                <div style="display:flex;gap:8px;">
                  <button type="button" class="btn btn-accent" data-pc-conn="${ctx.escapeHtml(p.code)}" data-pc-name="${ctx.escapeHtml(p.name)}">Connect</button>
                  <button type="button" class="btn" data-pc-del="${ctx.escapeHtml(p.code)}">Remove</button>
                </div>
              </div>
            `).join('') : `<div style="font-size:12.5px;color:var(--text-muted);">No PCs linked on this device yet.</div>`}
          </div>
        ` : `
          <div class="surface-card" style="display:flex;flex-direction:column;gap:12px;">
            <div style="font-size:15px;font-weight:700;color:var(--bright-text);">Link this PC</div>
            <div style="font-size:12.5px;color:var(--text-muted);">Run this on the Windows PC you want to control.</div>
            <form id="pcCreateForm" style="display:flex;gap:10px;flex-wrap:wrap;">
              <input class="field-input" id="pcNameInput" placeholder="Name, for example Home PC" value="${ctx.escapeHtml(createdLink ? createdLink.name : '')}" style="flex:1;min-width:220px;" />
              <button type="submit" class="btn btn-accent">Create link</button>
            </form>
            ${createdLink ? `
              <div style="margin-top:6px;padding:14px;border-radius:12px;background:var(--bg-2-base);border:1px solid var(--border-2);display:flex;flex-direction:column;gap:10px;">
                <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
                  <div>
                    <div style="font-size:11.5px;color:var(--text-muted);">Pairing code for ${ctx.escapeHtml(createdLink.name)}</div>
                    <div style="font-size:22px;font-weight:800;letter-spacing:0.12em;font-family:var(--font-mono);color:var(--bright-text);">${ctx.escapeHtml(createdLink.code)}</div>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <a class="btn btn-accent" id="pcDownloadHostBtn" href="/api/pc/launcher.ps1?code=${encodeURIComponent(createdLink.code)}&name=${encodeURIComponent(createdLink.name)}" download="astra-pc-host.ps1">Download Windows Host (.ps1)</a>
                    <button type="button" class="btn" id="pcCopyIrmBtn">Copy PowerShell Command</button>
                  </div>
                </div>
                <div style="font-size:12px;color:var(--text-muted);line-height:1.5;">
                  Right-click <code>astra-pc-host.ps1</code> &rarr; <strong>Run with PowerShell</strong> (keep the window open while you want remote access). First connection asks <strong>Yes or No</strong> on your PC.
                </div>
              </div>
            ` : ''}
          </div>

          <div class="surface-card" style="display:flex;flex-direction:column;gap:6px;font-size:12.5px;color:var(--text-muted);line-height:1.55;">
            <strong style="color:var(--bright-text);font-size:14px;">How it works</strong>
            <div>1. Create a link on your home PC and run the downloaded PowerShell launcher.</div>
            <div>2. On another browser or device, open <strong>Control a PC</strong> and enter the 8-character code.</div>
            <div>3. Approve the Yes/No prompt on your home PC. Closing the launcher stops remote access immediately.</div>
            <div style="margin-top:4px;opacity:0.85;">Note: Windows only, main screen only, and Ctrl+Alt+Del / Windows key cannot be sent.</div>
          </div>
        `}
      </div>
    `;

    container.querySelector('#pcTabControl')?.addEventListener('click', () => { activeTab = 'control'; render(); });
    container.querySelector('#pcTabAdd')?.addEventListener('click', () => { activeTab = 'add'; render(); });

    const codeInp = container.querySelector('#pcCodeInput');
    codeInp?.addEventListener('input', () => { codeInp.value = normalizePcCode(codeInp.value); });
    container.querySelector('#pcConnectForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      connectToPc(codeInp?.value || '');
    });

    container.querySelectorAll('[data-pc-conn]').forEach((b) => {
      b.onclick = () => connectToPc(b.dataset.pcConn, b.dataset.pcName);
    });
    container.querySelectorAll('[data-pc-del]').forEach((b) => {
      b.onclick = () => { removeSavedPc(b.dataset.pcDel); render(); };
    });

    container.querySelector('#pcOpenParsecBtn')?.addEventListener('click', () => {
      ctx.openExternalUrl('https://web.parsec.app/');
    });
    container.querySelector('#pcOpenCrdBtn')?.addEventListener('click', () => {
      ctx.openExternalUrl('https://remotedesktop.google.com/access');
    });
    container.querySelector('#pcCopyIrmBtn')?.addEventListener('click', async () => {
      if (!createdLink) return;
      const url = `${location.origin}/api/pc/launcher.ps1?code=${encodeURIComponent(createdLink.code)}&name=${encodeURIComponent(createdLink.name)}`;
      const cmd = `irm "${url}" | iex`;
      try {
        await navigator.clipboard.writeText(cmd);
        ctx.showToast('Copied PowerShell command');
      } catch {
        ctx.showToast('Copy failed');
      }
    });

    container.querySelector('#pcCreateForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = (container.querySelector('#pcNameInput')?.value || '').trim() || 'Home PC';
      createdLink = { code: randomPcCode(), name };
      render();
    });
  }

  render();

  return () => {
    disconnectViewer();
  };
}
