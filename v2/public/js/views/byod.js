// Lazy-loaded BYOD info page (/byod) — the basement.
//
// Two halves: the link dump people actually come here for, and the sheet that
// says what BYOD runs on, which addresses to point a domain at, and the two
// rules that keep the queue open. Copy-on-click for the values.

import { LINK_GROUPS } from './byod-links.js?v=2';

const MAX_LEN = 35;
const MAX_LABELS = 5;

// id, what the DNS panel calls it, and what it wants in the record.
const BOXES = [
  { name: 'Fern', ip: '158.69.205.200', cname: 'byod.fern.best', note: 'A record, or CNAME byod' },
  { name: 'Aether', ip: '92.38.177.45', cname: 'byod.aetheron.top', note: 'A record, or CNAME byod' },
  { name: 'Lucide', ip: '', cname: 'byod.lucideon.top', note: 'CNAME only — no address of its own' },
  { name: 'Froggie', ip: '69.164.251.210', cname: '', note: 'A record' },
  { name: 'Truffled', ip: '205.209.125.106', cname: '', note: 'A record' },
  { name: 'Bare', ip: '153.76.4.10', cname: '', note: 'A record' }
];

const initialsFor = (name) => String(name || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';

// A row should read as the thing, not the endpoint. Bucket paths win over the
// host so the six S3 spellings of one file collapse onto one name.
const labelFor = (raw) => {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./i, '');
    const segs = u.pathname.split('/').filter(Boolean);
    if (host === 'cdn.jsdelivr.net' && segs[0] === 'gh') {
      return String(segs[2] || segs[1] || host).split('@')[0];
    }
    if (/(^|\.)s3([.-]|$)/i.test(host) || /^s3[-.]/i.test(host) || host.includes('s3-website')) {
      const file = segs[segs.length - 1] || '';
      const bucket = segs.find((s) => !/\.(html?|svg)$/i.test(s));
      const name = bucket || (host.split('.')[0] === 's3' ? (host.split('.')[1] || host) : host.split('.')[0]);
      // index.html is the bucket itself; anything else is a file in it and
      // deserves its own row.
      return file && !/^index\.html?$/i.test(file) ? `${name}/${file}` : name;
    }
    if (host.endsWith('.b-cdn.net')) return host.split('.')[0];
    return host;
  } catch {
    return raw;
  }
};

const hostFor = (raw) => {
  try { return new URL(raw).hostname.replace(/^www\./i, ''); } catch { return raw; }
};

// Collapse exact repeats and same-label mirrors into one row, keeping order.
const buildGroups = () => LINK_GROUPS.map((group) => {
  const seen = new Set();
  const rows = [];
  const byLabel = new Map();
  for (const raw of group.links) {
    const url = String(raw || '').trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const label = labelFor(url);
    let row = byLabel.get(label);
    if (!row) {
      row = { label, urls: [] };
      byLabel.set(label, row);
      rows.push(row);
    }
    row.urls.push(url);
  }
  return { name: group.name, note: group.note || '', rows };
});

const GROUPS = buildGroups();
const LINK_TOTAL = GROUPS.reduce((n, g) => n + g.rows.length, 0);

export async function mount(container, ctx) {
  ctx.ensureCssLoaded('/css/byod.css');
  const esc = ctx.escapeHtml;

  const copyText = async (text) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      ctx.showToast('Copied ' + text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        ctx.showToast('Copied ' + text);
      } catch {
        ctx.showToast('Copy failed — select it by hand');
      }
      ta.remove();
    }
  };

  container.innerHTML = `
    <div class="page-wrap byod-wrap">
      <div class="page-header">
        <div class="byod-title-row">
          <span class="byod-bar"></span>
          <div>
            <h1 class="page-title">The Basement</h1>
            <div class="page-sub">Everything BYOD runs on. Point a domain at a box, then use it.</div>
          </div>
        </div>
        <span class="byod-chip">${BOXES.length} boxes &middot; ${LINK_TOTAL} links &middot; ${MAX_LEN} chars &middot; ${MAX_LABELS} portions</span>
      </div>

      <section class="byod-section byod-links-section">
        <div class="byod-section-head">
          <h2>Links</h2>
          <span class="byod-hint">Click a row to open it in Astra. The box on the right copies the URL.</span>
        </div>
        <div class="byod-filter">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input id="byodFilter" type="search" placeholder="Filter links &mdash; name, host, group..." autocomplete="off" spellcheck="false" />
          <span class="byod-filter-count" id="byodFilterCount"></span>
        </div>
        <div class="byod-groups" id="byodGroups"></div>
      </section>

      <section class="byod-section">
        <div class="byod-section-head">
          <h2>Boxes</h2>
          <span class="byod-hint">Click any address to copy it.</span>
        </div>
        <div class="byod-boxes">
          ${BOXES.map((b) => `
            <div class="byod-box">
              <div class="byod-box-head">
                <span class="byod-box-mark">${esc(initialsFor(b.name))}</span>
                <span class="byod-box-name">${esc(b.name)}</span>
              </div>
              <div class="byod-box-rows">
                ${b.ip ? `<div class="byod-box-row"><span class="byod-tag">A</span><code data-copy="${esc(b.ip)}">${esc(b.ip)}</code></div>` : ''}
                ${b.cname ? `<div class="byod-box-row"><span class="byod-tag">CNAME</span><code data-copy="${esc(b.cname)}">${esc(b.cname)}</code></div>` : ''}
              </div>
              <div class="byod-box-note">${esc(b.note)}</div>
            </div>
          `).join('')}
        </div>
      </section>

      <section class="byod-section">
        <div class="byod-section-head">
          <h2>Rules</h2>
          <span class="byod-hint">Both are checked before a domain is accepted.</span>
        </div>
        <div class="byod-panel">
          <ol class="byod-rules">
            <li>
              <b>${MAX_LEN} characters max.</b>
              <code>498.yourfrogiesarcadelink.com</code> is 29 &mdash; fine.
              <code>asdf4t546yhfghfghdfdhfd.yourfrogiesarcadelink.com</code> is 49 &mdash; rejected.
            </li>
            <li>
              <b>${MAX_LABELS} portions max.</b>
              <code>hi.frogiesarcade.net</code> is 3 &mdash; fine.
              <code>hi.guys.wsg.yap.frogiesarcade.net</code> is 6 &mdash; rejected.
            </li>
          </ol>
        </div>
      </section>

      <section class="byod-section">
        <div class="byod-section-head">
          <h2>Why</h2>
        </div>
        <div class="byod-panel">
          <p class="byod-text">Bots built to pen-test random hosts hammer frogie's arcade URLs and clog the BYOD queue, so real people cannot get a link. Long, deep hosts are exactly what they generate &mdash; so both limits are enforced up front.</p>
        </div>
      </section>

      <section class="byod-section">
        <div class="byod-section-head">
          <h2>How it works</h2>
        </div>
        <div class="byod-panel">
          <ol class="byod-steps">
            <li><b>Pick a box.</b> Any one. They all run the same Astra.</li>
            <li><b>Point the domain at it.</b> An <b>A</b> record to the box address, or a <b>CNAME</b> where one is listed. Grey cloud at Cloudflare, never proxied &mdash; a proxied record hides the address and the box stops answering. Propagation runs 1&ndash;30 minutes.</li>
            <li><b>Check it.</b> Open <code>https://your-host/api/byod/ping</code> in any browser. Astra answers with its own name and the host it saw. No answer means DNS or TLS, not the link.</li>
            <li><b>Use it.</b> Every link is <code>https://your-host/scramjet/&lt;encoded url&gt;</code> &mdash; that is the whole trick.</li>
          </ol>
        </div>
      </section>

      <div class="byod-foot">Astra BYOD &middot; ${BOXES.length} boxes &middot; nothing stored on this page</div>
    </div>
  `;

  const groupsEl = container.querySelector('#byodGroups');
  const filterEl = container.querySelector('#byodFilter');
  const countEl = container.querySelector('#byodFilterCount');

  const rowHtml = (row) => {
    const primary = row.urls[0];
    const mirrors = row.urls.slice(1);
    return `
      <div class="byod-link">
        <div class="byod-link-top">
          <button type="button" class="byod-link-main" data-open="${esc(primary)}" data-name="${esc(row.label)}">
            <span class="byod-link-mark">${esc(initialsFor(row.label))}</span>
            <span class="byod-link-body">
              <span class="byod-link-name">${esc(row.label)}</span>
              <span class="byod-link-host">${esc(hostFor(primary))}${row.urls.length > 1 ? ` &middot; ${row.urls.length} routes` : ''}</span>
            </span>
            <span class="byod-link-go">&rarr;</span>
          </button>
          <button type="button" class="byod-link-copy" data-copy="${esc(primary)}" title="Copy URL" aria-label="Copy ${esc(row.label)}">&#10697;</button>
        </div>
        ${mirrors.length ? `<div class="byod-mirrors">${mirrors.map((u) => `<button type="button" class="byod-mirror" data-open="${esc(u)}" data-name="${esc(row.label)}" title="${esc(u)}">${esc(hostFor(u))}</button>`).join('')}</div>` : ''}
      </div>
    `;
  };

  const renderLinks = () => {
    const q = (filterEl.value || '').trim().toLowerCase();
    let shown = 0;
    const html = GROUPS.map((g) => {
      const rows = g.rows.filter((r) => !q || `${g.name} ${r.label} ${r.urls.join(' ')}`.toLowerCase().includes(q));
      shown += rows.length;
      if (!rows.length) return '';
      return `
        <div class="byod-group">
          <div class="byod-group-head">
            <h3>${esc(g.name)}</h3>
            <span class="byod-group-count">${rows.length}</span>
            ${g.note ? `<span class="byod-group-note">${esc(g.note)}</span>` : ''}
          </div>
          <div class="byod-rows">${rows.map(rowHtml).join('')}</div>
        </div>
      `;
    }).join('');
    groupsEl.innerHTML = html || '<div class="byod-empty">Nothing matches that.</div>';
    countEl.textContent = `${shown} of ${LINK_TOTAL}`;
  };

  renderLinks();
  filterEl.addEventListener('input', renderLinks);

  const ac = new AbortController();
  container.addEventListener('click', (e) => {
    const openEl = e.target.closest('[data-open]');
    if (openEl) {
      const url = openEl.dataset.open;
      if (url) ctx.openExternalUrl(url, { title: openEl.dataset.name || url, engineOverride: 'scramjet' });
      return;
    }
    const el = e.target.closest('[data-copy]');
    if (el) copyText(el.dataset.copy || '');
  }, { signal: ac.signal });

  return () => ac.abort();
}
