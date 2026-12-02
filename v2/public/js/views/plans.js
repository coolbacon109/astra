// Lazy-loaded Astra-Plus Plans, Feature Comparison & Terms of Service (/plans)
export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  const u = ctx.appState.user || {};
  const isAdFree = !!(u.adFree || u.role === 'admin');

  const compareRows = [
    ['Price', '$0 / mo', 'Paid / VIP'],
    ['Ads', 'Ad-supported', '100% Ad-Free'],
    ['Astra AI & Screen Share', '15 messages / day', '∞ Unlimited'],
    ['Scramjet & Ultraviolet Proxy', '✓ Included', '✓ Included'],
    ['Music, Games, Anime & Movies', '✓ Included', '✓ Included'],
    ['Extensions & Volume Booster (400%)', '✓ Included', '✓ Included'],
    ['Workspaces, Split Screen & Sync', '✓ Included', '✓ Included'],
    ['VIP Badge & Priority Access', '—', '✓ Included']
  ];

  container.innerHTML = `
    <div class="page-wrap" style="max-width:920px;margin:0 auto;">
      <div class="page-header">
        <div>
          <h1 class="page-title">Astra-Plus &amp; TOS</h1>
          <div class="page-sub">Compare Free vs Astra-Plus, learn why ads run, and read our Terms of Service</div>
        </div>
        <span class="badge-pill ${isAdFree ? 'ok' : ''}">${isAdFree ? 'Astra-Plus Active ✓' : 'Free Plan'}</span>
      </div>

      <div class="surface-card" style="margin-bottom:14px;">
        <strong style="font-size:14.5px;color:var(--bright-text);">A quick note about ads</strong>
        <p style="margin:6px 0 0;font-size:13px;line-height:1.58;color:var(--text-muted);">
          Ads help cover hosting, proxy bandwidth, and streaming costs so you can browse, play games, watch media, and do whatever you want on Astra for free.
          Want a completely clean, zero-ad experience with unlimited AI? <strong>Be Ad-free with Astra-Plus.</strong>
        </p>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin-bottom:16px;">
        <div class="surface-card" style="display:flex;flex-direction:column;gap:10px;${!isAdFree ? 'border-color:color-mix(in srgb,var(--accent) 45%,transparent);' : ''}">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <strong style="font-size:16px;color:var(--bright-text);">Free</strong>
            <span class="badge-pill">$0 / mo</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-muted);">Full access to Astra proxy, games, music, chat, and Roblox.</div>
          <ul style="margin:4px 0 0;padding-left:18px;font-size:12.5px;color:var(--text);display:flex;flex-direction:column;gap:5px;">
            <li>Scramjet &amp; Ultraviolet proxy access</li>
            <li>Music, Games, Anime, Movies &amp; Chat</li>
            <li>Cross-device sync &amp; Workspaces</li>
            <li>15 Astra AI messages / day (with Screen Share)</li>
            <li style="color:var(--text-muted);">Ad-supported inside Astra</li>
          </ul>
        </div>

        <div class="surface-card" style="display:flex;flex-direction:column;gap:10px;${isAdFree ? 'border-color:color-mix(in srgb,var(--accent) 55%,transparent);' : ''}">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <strong style="font-size:16px;color:var(--bright-text);">Astra-Plus</strong>
            <span class="badge-pill ok">${isAdFree ? 'Active' : 'Be Ad-Free'}</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-muted);">Zero ads anywhere in Astra — faster, cleaner, and unlimited AI.</div>
          <ul style="margin:4px 0 0;padding-left:18px;font-size:12.5px;color:var(--text);display:flex;flex-direction:column;gap:5px;">
            <li><strong>Zero ads</strong> across Home, Games, Media &amp; shell</li>
            <li><strong>Unlimited</strong> Astra AI &amp; Screen Share</li>
            <li>Priority support &amp; VIP badge</li>
            <li>Everything in Free + Extensions &amp; Split Screen</li>
          </ul>
          ${isAdFree
            ? `<div style="margin-top:auto;font-size:12px;font-weight:700;color:#4ade80;">✓ Astra-Plus is active on @${ctx.escapeHtml(u.username || 'user')}</div>`
            : `<div style="margin-top:auto;font-size:12px;color:var(--text-muted);">Message <strong>coolbacon</strong> in Chat to upgrade to Astra-Plus.</div>`}
        </div>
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
}
