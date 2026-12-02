// Lazy-loaded Plans & Terms of Service (/plans)
export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  const u = ctx.appState.user || {};
  const isAdFree = !!(u.adFree || u.role === 'admin');

  container.innerHTML = `
    <div class="page-wrap" style="max-width:900px;margin:0 auto;">
      <div class="page-header">
        <div>
          <h1 class="page-title">Plans &amp; TOS</h1>
          <div class="page-sub">How Astra stays fast &amp; unblocked, Ad-Free VIP access, and Terms of Service</div>
        </div>
        <span class="badge-pill ${isAdFree ? 'ok' : ''}">${isAdFree ? 'Ad-Free VIP Active ✓' : 'Free Plan (Ad-Supported)'}</span>
      </div>

      <div class="surface-card" style="margin-bottom:14px;">
        <strong style="font-size:14.5px;color:var(--bright-text);">Why Ads?</strong>
        <p style="margin:6px 0 0;font-size:13px;line-height:1.55;color:var(--text-muted);">
          Running proxy servers, music streaming, and fast unblocked bandwidth costs money every month.
          Free accounts help cover server costs with lightweight ads (never on the Clever cloak).
          Founders, VIPs, and paid supporters get a completely <strong>100% ad-free</strong> experience across the entire site.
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
            <strong style="font-size:16px;color:var(--bright-text);">Ad-Free VIP</strong>
            <span class="badge-pill ok">${isAdFree ? 'Active' : 'Paid / VIP'}</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-muted);">Zero ads anywhere in Astra — faster, cleaner, and supports hosting.</div>
          <ul style="margin:4px 0 0;padding-left:18px;font-size:12.5px;color:var(--text);display:flex;flex-direction:column;gap:5px;">
            <li><strong>Zero ads</strong> across Home, Games, Media &amp; shell</li>
            <li><strong>Unlimited</strong> Astra AI &amp; Screen Share</li>
            <li>Priority support &amp; VIP badge</li>
            <li>Everything in Free + Extensions &amp; Split Screen</li>
          </ul>
          ${isAdFree
            ? `<div style="margin-top:auto;font-size:12px;font-weight:700;color:#4ade80;">✓ Ad-Free is enabled on @${ctx.escapeHtml(u.username || 'user')}</div>`
            : `<div style="margin-top:auto;font-size:12px;color:var(--text-muted);">Message <strong>coolbacon</strong> in Chat to get Ad-Free VIP enabled on your account.</div>`}
        </div>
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
