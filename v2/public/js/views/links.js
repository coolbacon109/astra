// Lazy-loaded Link Generator View (/links)
export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');

  container.innerHTML = `
    <div style="padding:28px;max-width:960px;margin:0 auto;display:flex;flex-direction:column;gap:18px;">
      <header style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div>
          <h1 style="margin:0;font-size:26px;font-weight:800;letter-spacing:-0.025em;color:var(--bright-text);">Link Generator</h1>
          <p style="margin:4px 0 0;font-size:13px;color:var(--text-muted);">Generate private, expiring Astra access links on clean CDN hosts.</p>
        </div>
        <div id="lgQuotaPill" class="badge-pill" style="font-size:12px;padding:5px 12px;">Loading quota...</div>
      </header>

      <section style="padding:18px;border-radius:16px;background:var(--bg-1-base);border:1px solid var(--border-4);display:flex;flex-direction:column;gap:14px;">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="display:flex;flex-direction:column;gap:4px;">
            <label style="font-size:11px;font-weight:700;color:var(--text-muted);">How many links</label>
            <select id="lgCount" class="field-input" style="height:36px;width:130px;">
              <option value="1">1 link</option>
              <option value="2">2 links</option>
              <option value="3">3 links</option>
              <option value="5">5 links</option>
            </select>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;">
            <label style="font-size:11px;font-weight:700;color:var(--text-muted);">Link lifetime</label>
            <select id="lgTemp" class="field-input" style="height:36px;width:180px;">
              <option value="0">Standard (6h)</option>
              <option value="1">Temporary (24h)</option>
            </select>
          </div>
          <div style="flex:1;"></div>
          <button type="button" id="lgGenBtn" class="btn btn-accent" style="height:38px;padding:0 18px;font-weight:700;align-self:flex-end;">Generate Link</button>
        </div>
        <div id="lgOutput" style="display:none;flex-direction:column;gap:8px;padding-top:8px;border-top:1px solid var(--border-4);"></div>
      </section>

      <section style="padding:18px;border-radius:16px;background:var(--bg-1-base);border:1px solid var(--border-4);display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <strong style="font-size:14px;color:var(--bright-text);">Recent Links</strong>
          <button type="button" id="lgRefreshBtn" class="btn" style="height:28px;font-size:11.5px;">Refresh</button>
        </div>
        <div id="lgHistory" style="display:flex;flex-direction:column;gap:8px;font-size:12.5px;color:var(--text-muted);">Loading...</div>
      </section>
    </div>
  `;

  const quotaPill = container.querySelector('#lgQuotaPill');
  const outEl = container.querySelector('#lgOutput');
  const histEl = container.querySelector('#lgHistory');
  const genBtn = container.querySelector('#lgGenBtn');

  async function copyText(txt, btn) {
    try {
      await navigator.clipboard.writeText(txt);
      const prev = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = prev; }, 1400);
    } catch {
      ctx.showToast('Copy failed — select and copy manually');
    }
  }

  async function loadQuotaAndHistory() {
    try {
      const [qRes, hRes] = await Promise.all([
        fetch('/api/linkgen/quota', { credentials: 'same-origin' }),
        fetch('/api/linkgen/history', { credentials: 'same-origin' })
      ]);
      const q = await qRes.json().catch(() => ({}));
      if (q && q.ok) {
        quotaPill.textContent = `${q.remaining} / ${q.cap} left (${q.windowHours || 24}h window)`;
      } else {
        quotaPill.textContent = q.error || 'Quota unavailable';
      }

      const h = await hRes.json().catch(() => ({}));
      const entries = Array.isArray(h.entries) ? h.entries : [];
      if (!entries.length) {
        histEl.innerHTML = '<div style="padding:12px 0;color:var(--text-muted);">No links generated yet.</div>';
        return;
      }
      histEl.innerHTML = entries.slice(0, 30).map((e) => {
        const links = Array.isArray(e.links) ? e.links : [];
        const when = e.at ? new Date(e.at).toLocaleString() : '';
        const exp = e.expiresAt ? new Date(e.expiresAt).toLocaleString() : '';
        return links.map((url) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border-radius:10px;background:var(--bg-2-base);border:1px solid var(--border-4);">
            <div style="min-width:0;flex:1;">
              <div style="font-family:var(--font-mono);font-size:12px;color:var(--bright-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ctx.escapeHtml(url)}</div>
              <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${ctx.escapeHtml(e.user || '')}${when ? ' · Created ' + ctx.escapeHtml(when) : ''}${exp ? ' · Expires ' + ctx.escapeHtml(exp) : ''}</div>
            </div>
            <button type="button" class="btn" data-copy-link="${ctx.escapeHtml(url)}" style="height:28px;font-size:11.5px;flex-shrink:0;">Copy</button>
          </div>
        `).join('');
      }).join('');
      histEl.querySelectorAll('[data-copy-link]').forEach((b) => {
        b.onclick = () => copyText(b.dataset.copyLink, b);
      });
    } catch {
      quotaPill.textContent = 'Link generator offline';
      histEl.textContent = 'Could not reach link generator service.';
    }
  }

  genBtn.onclick = async () => {
    genBtn.disabled = true;
    genBtn.textContent = 'Generating...';
    try {
      const count = Number(container.querySelector('#lgCount')?.value || 1);
      const temporary = container.querySelector('#lgTemp')?.value === '1';
      const r = await fetch('/api/linkgen/gen', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count, temporary })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) {
        ctx.showToast(j.error || 'Failed to generate link');
      } else {
        const list = Array.isArray(j.links) ? j.links : [];
        outEl.style.display = 'flex';
        outEl.innerHTML = list.map((item) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:10px;background:color-mix(in srgb,var(--accent) 12%,var(--bg-2-base));border:1px solid color-mix(in srgb,var(--accent) 35%,transparent);">
            <span style="font-family:var(--font-mono);font-size:12.5px;color:var(--bright-text);word-break:break-all;">${ctx.escapeHtml(item.url)}</span>
            <button type="button" class="btn btn-accent" data-copy-new="${ctx.escapeHtml(item.url)}" style="height:28px;font-size:11.5px;flex-shrink:0;">Copy</button>
          </div>
        `).join('');
        outEl.querySelectorAll('[data-copy-new]').forEach((b) => {
          b.onclick = () => copyText(b.dataset.copyNew, b);
        });
        await loadQuotaAndHistory();
      }
    } catch {
      ctx.showToast('Link generator error');
    } finally {
      genBtn.disabled = false;
      genBtn.textContent = 'Generate Link';
    }
  };

  container.querySelector('#lgRefreshBtn').onclick = () => loadQuotaAndHistory();
  await loadQuotaAndHistory();
}
