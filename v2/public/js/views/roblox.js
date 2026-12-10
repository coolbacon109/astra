// Roblox (/roblox): page retained with access disabled.
import { ICONS } from '/js/icons.js';

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/views.css');
  container.innerHTML = `
    <div class="view-page" style="display:flex;align-items:center;justify-content:center;min-height:70vh;">
      <div class="surface-card" style="max-width:460px;width:100%;text-align:center;padding:32px 26px;display:flex;flex-direction:column;align-items:center;gap:14px;">
        <div class="rbx-icon-tile">${ICONS.roblox}</div>
        <h1 class="rbx-title" style="margin:0;">Roblox Unavailable</h1>
        <p class="rbx-body" style="margin:0;">Roblox access has been disabled on Astra.</p>
        <div style="margin-top:6px;">
          <button type="button" class="rbx-cta" id="rbxBackHomeBtn">Back to Home</button>
        </div>
      </div>
    </div>
  `;
  const btn = container.querySelector('#rbxBackHomeBtn');
  if (btn) btn.onclick = () => ctx.navigateRoute('/h');
}
