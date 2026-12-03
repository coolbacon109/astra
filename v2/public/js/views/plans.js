// Lazy-loaded Astra-Plus Plans, Feature Comparison & Terms of Service (/plans)
export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  const u = ctx.appState.user || {};
  const isAdFree = !!(u.adFree || u.role === 'admin');

  const compareRows = [
    ['Price', '$0 / mo', 'Paid / VIP'],
    ['Ads', 'Ad-supported', '100% Ad-Free'],
    ['Astra AI & Screen Share', '200 messages / day', 'Unlimited'],
    ['Scramjet & Ultraviolet Proxy', 'Included', 'Included'],
    ['Music, Games, Anime & Movies', 'Included', 'Included'],
    ['Extensions & Volume Booster (400%)', 'Included', 'Included'],
    ['Workspaces, Split Screen & Sync', 'Included', 'Included'],
    ['VIP Badge & Priority Access', '—', 'Included']
  ];

  const STAR_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style="color:var(--accent);flex-shrink:0;"><path d="M12 2 Q12 12 22 12 Q12 12 12 22 Q12 12 2 12 Q12 12 12 2 Z"/></svg>`;
  const CHECK_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" style="color:#4ade80;flex-shrink:0;"><polyline points="20 6 9 17 4 12"/></svg>`;

  container.innerHTML = `
    <div class="page-wrap" style="max-width:940px;margin:0 auto;">
      <div class="page-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;">
            ${STAR_SVG}
            <h1 class="page-title" style="margin:0;">Astra-Plus &amp; Plans</h1>
          </div>
          <div class="page-sub">Compare Free vs Astra-Plus, learn why ads run, and review our Terms of Service</div>
        </div>
        <span class="badge-pill ${isAdFree ? 'ok' : ''}">${isAdFree ? 'Astra-Plus Active' : 'Free Plan'}</span>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin-bottom:16px;">
        <div class="surface-card" style="display:flex;flex-direction:column;gap:12px;${!isAdFree ? 'border-color:var(--border-2);' : ''}">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <strong style="font-size:17px;color:var(--bright-text);">Free</strong>
            <span class="badge-pill">$0 / mo</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-muted);line-height:1.5;">
            Everything you need to browse unblocked, play games, stream music, and chat — kept online by lightweight ads.
          </div>
          <div style="display:flex;flex-direction:column;gap:7px;font-size:12.5px;color:var(--text);">
            <div style="display:flex;align-items:center;gap:8px;">${CHECK_SVG}<span>Scramjet &amp; Ultraviolet proxy access</span></div>
            <div style="display:flex;align-items:center;gap:8px;">${CHECK_SVG}<span>Music, Games, Anime, Movies &amp; Chat</span></div>
            <div style="display:flex;align-items:center;gap:8px;">${CHECK_SVG}<span>Cross-device sync, Workspaces &amp; Split Screen</span></div>
            <div style="display:flex;align-items:center;gap:8px;">${CHECK_SVG}<span>15 Astra AI messages / day + Screen Share</span></div>
          </div>
          ${!isAdFree
            ? `<button type="button" class="btn btn-accent" id="plansPayFreeBtn" style="margin-top:auto;width:100%;height:38px;justify-content:center;">Upgrade to Astra-Plus</button>`
            : `<div style="margin-top:auto;font-size:12px;color:var(--text-muted);">You are on Astra-Plus</div>`}
        </div>

        <div class="surface-card" style="display:flex;flex-direction:column;gap:12px;border-color:color-mix(in srgb,var(--accent) 48%,transparent);background:color-mix(in srgb,var(--accent) 6%,var(--bg-1-base));">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <div style="display:flex;align-items:center;gap:7px;">
              ${STAR_SVG}
              <strong style="font-size:17px;color:var(--bright-text);">Astra-Plus</strong>
            </div>
            <span class="badge-pill ok">${isAdFree ? 'Active' : 'Recommended'}</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-muted);line-height:1.5;">
            Be Ad-free with Astra-Plus. Removes all ads everywhere and unlocks unlimited Astra AI &amp; Screen Share.
          </div>
          <div style="display:flex;flex-direction:column;gap:7px;font-size:12.5px;color:var(--text);">
            <div style="display:flex;align-items:center;gap:8px;">${CHECK_SVG}<span><strong>Zero ads</strong> across Home, Games, Media &amp; shell</span></div>
            <div style="display:flex;align-items:center;gap:8px;">${CHECK_SVG}<span><strong>Unlimited</strong> Astra AI &amp; Screen Share</span></div>
            <div style="display:flex;align-items:center;gap:8px;">${CHECK_SVG}<span>Extensions, 400% Volume Booster &amp; VIP badge</span></div>
            <div style="display:flex;align-items:center;gap:8px;">${CHECK_SVG}<span>Priority support &amp; directly funds Astra hosting</span></div>
          </div>
          ${isAdFree
            ? `<div style="margin-top:auto;font-size:12.5px;font-weight:700;color:#4ade80;">Active on @${ctx.escapeHtml(u.username || 'user')}</div>`
            : `<button type="button" class="btn btn-accent" id="plansPayPlusBtn" style="margin-top:auto;width:100%;height:38px;justify-content:center;">Get Astra-Plus</button>`}
        </div>
      </div>

      <div class="surface-card" style="margin-bottom:16px;">
        <strong style="font-size:14.5px;color:var(--bright-text);">A quick note about ads</strong>
        <p style="margin:6px 0 0;font-size:13px;line-height:1.6;color:var(--text-muted);">
          Proxy servers, music streaming, and fast bandwidth cost money to keep running 24/7.
          Free accounts keep Astra accessible to everyone so you can browse, play, and stream whatever you want.
          Ads never appear on the Clever cloak, and upgrading to <strong>Astra-Plus</strong> removes all ads instantly.
        </p>
      </div>

      <div class="surface-card" style="margin-bottom:16px;overflow-x:auto;">
        <strong style="font-size:15px;color:var(--bright-text);margin-bottom:8px;display:block;">Compare Features</strong>
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <thead>
            <tr style="border-bottom:1px solid var(--border-3);text-align:left;">
              <th style="padding:8px 10px;color:var(--text-muted);font-weight:700;">Feature</th>
              <th style="padding:8px 10px;color:var(--bright-text);font-weight:700;">Free</th>
              <th style="padding:8px 10px;color:var(--accent);font-weight:800;">Astra-Plus</th>
            </tr>
          </thead>
          <tbody>
            ${compareRows.map(([feat, freeVal, plusVal]) => `
              <tr style="border-bottom:1px solid var(--border-4);">
                <td style="padding:8px 10px;color:var(--text);">${ctx.escapeHtml(feat)}</td>
                <td style="padding:8px 10px;color:var(--text-muted);">${ctx.escapeHtml(freeVal)}</td>
                <td style="padding:8px 10px;color:var(--bright-text);font-weight:600;">${ctx.escapeHtml(plusVal)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="surface-card" style="border-color:rgba(251,113,133,0.32);">
        <strong style="font-size:15px;color:#fda4af;">Terms of Service (TOS)</strong>
        <ul style="margin:8px 0 0;padding-left:18px;font-size:13px;line-height:1.6;color:var(--text);display:flex;flex-direction:column;gap:6px;">
          <li><strong>No Leaking:</strong> If you leak this website, share private links publicly, or say anything to expose it, your account and access can be <strong>removed</strong> immediately.</li>
          <li><strong>Keep It Private:</strong> Do not share your login credentials with people outside the group.</li>
          <li><strong>No Abuse:</strong> Do not spam, DDoS, or try to break the site or other users' sessions.</li>
        </ul>
      </div>
    </div>
  `;

  const openPayModal = () => {
    ctx.openModal(`
      <div class="modal-head"><span>Upgrade to Astra-Plus</span><button type="button" class="tb-icon-btn" id="pClose">✕</button></div>
      <div style="font-size:13.5px;line-height:1.58;color:var(--text);">
        To activate <strong>Astra-Plus</strong> (100% Ad-Free + Unlimited Astra AI &amp; Screen Share) on <strong>@${ctx.escapeHtml(u.username || 'user')}</strong>:
      </div>
      <div style="padding:12px 14px;border-radius:12px;background:var(--bg-2-base);border:1px solid var(--border-3);font-size:12.5px;line-height:1.55;color:var(--text-muted);">
        1. Message <strong>coolbacon</strong> in Astra Chat to send payment (Cash App / PayPal / Venmo).<br/>
        2. Your account will be switched to <strong>Astra-Plus</strong> immediately in Admin.
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
        <button type="button" class="btn" id="pLater">Close</button>
        <button type="button" class="btn btn-accent" id="pGoChat">Message in Chat</button>
      </div>
    `, (card) => {
      card.querySelector('#pClose').onclick = ctx.closeModal;
      card.querySelector('#pLater').onclick = ctx.closeModal;
      card.querySelector('#pGoChat').onclick = () => { ctx.closeModal(); ctx.navigateRoute('/chat'); };
    });
  };

  container.querySelector('#plansPayFreeBtn')?.addEventListener('click', openPayModal);
  container.querySelector('#plansPayPlusBtn')?.addEventListener('click', openPayModal);
}
