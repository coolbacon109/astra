'use strict';

/*
 * Front door.
 *
 * Mirrors the real Linewize block page — same markup shape, same stylesheet
 * rules, same artwork — so a student who hits the bare domain sees the thing
 * they already know to close. "See why it's blocked" swaps in the policy
 * table; the report link at the bottom of that table is the only way through,
 * and its target is assembled at runtime so the app path never sits in the
 * markup for a crawler or a view-source to pick up.
 *
 * One origin, zero third-party requests: no Google Fonts, no analytics, no
 * favicon fetch beyond this host. Nothing here reads as a proxy to anything
 * that looks at what the page is made of.
 */

const SCHOOL = 'BROWARDSCHOOLS';
const USER_LABEL = 'studentMCK2024';
const POLICY_NAME = 'Malware &amp; VPNS';
const RULE_TYPE = 'Standard Filtering';
const CATEGORY = 'Proxy';

const CREST = `
<svg viewBox="0 0 200 152" width="186" height="141" role="img" aria-label="School">
  <g fill="none" stroke="#1a5cb0" stroke-width="1.7" stroke-linecap="round">
    <path d="M46 120c-9-9-14-21-14-35 0-16 7-30 18-40"/>
    <path d="M55 122c-9-9-14-21-14-35 0-15 6-28 16-38"/>
    <path d="M154 120c9-9 14-21 14-35 0-16-7-30-18-40"/>
    <path d="M145 122c9-9 14-21 14-35 0-15-6-28-16-38"/>
    <path d="M42 64c-8 2-13 7-15 13 6 2 12 1 17-2"/>
    <path d="M46 78c-8 2-13 7-15 13 6 2 12 1 17-2"/>
    <path d="M49 92c-8 2-13 7-15 13 6 2 12 1 17-2"/>
    <path d="M158 64c8 2 13 7 15 13-6 2-12 1-17-2"/>
    <path d="M154 78c8 2 13 7 15 13-6 2-12 1-17-2"/>
    <path d="M151 92c8 2 13 7 15 13-6 2-12 1-17-2"/>
  </g>
  <g>
    <rect x="72" y="54" width="56" height="44" rx="3" fill="#ffffff" stroke="#1a5cb0" stroke-width="2"/>
    <path d="M100 54v44" stroke="#1a5cb0" stroke-width="2"/>
    <path d="M80 65h13M80 73h13M80 81h13M107 65h13M107 73h13M107 81h13"
          stroke="#1a5cb0" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M100 45l4 6-4 6-4-6z" fill="#1a5cb0"/>
  </g>
  <g fill="#1a5cb0">
    <path d="M56 35h88l-8 10H64z"/>
    <path d="M44 116h112l-8 10H52z"/>
  </g>
  <text x="100" y="43" text-anchor="middle" font-family="system-ui,Segoe UI,sans-serif"
        font-size="7" font-weight="700" fill="#ffffff" letter-spacing="1.4">SCHOOL</text>
  <text x="100" y="124" text-anchor="middle" font-family="system-ui,Segoe UI,sans-serif"
        font-size="7.5" font-weight="700" fill="#ffffff" letter-spacing="0">BROWARDSCHOOLS</text>
</svg>`;

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function styles() {
  // Rules lifted from the real block page stylesheet so the layout matches to
  // the pixel: same widths, same shadows, same greys, same table striping.
  return `
*{box-sizing:border-box}
body,html{font-family:Roboto,-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;margin:0;padding:0;height:100%}
.background{background-image:url(/static/media/background.svg);background-repeat:no-repeat;
 background-size:cover;height:100vh;width:100vw;overflow:hidden}
.header{align-items:center;background:#fff;box-shadow:0 18px 30px 0 #091e4308;display:flex;
 height:58px;justify-content:space-between;width:100%}
.logo{height:26px;padding-left:16px;display:block}
.logout{align-items:center;display:flex;padding-right:16px}
.usericon{width:26px;height:26px;display:block}
.username{font-size:14px;font-weight:400;padding-left:12px;color:#42526e}
.container{align-items:center;background:#fff;border-radius:8px;box-shadow:0 18px 30px rgba(9,30,67,.03);
 display:flex;flex-direction:column;justify-content:center;margin:auto;padding:32px;position:relative;
 text-align:center;top:50%;transform:translateY(-50%);width:452px;max-width:calc(100vw - 24px)}
.crest{margin:0 0 18px}
.title{color:#051839;font-family:Poppins,-apple-system,"Segoe UI",sans-serif;font-size:22px;
 font-weight:500;line-height:28px;margin:16px 0 8px}
.subtitle{color:#42526e;font-size:16px;line-height:22px;max-width:386px;overflow-wrap:break-word;margin:0}
.subtitleEmphasis{color:#051839;font-weight:500}
.button{align-items:center;background:#515ba5;border-radius:6px;color:#fff;cursor:pointer;display:flex;
 font-family:Roboto,sans-serif;font-size:12px;font-weight:500;height:32px;justify-content:center;
 padding:0 12px;text-align:center;white-space:nowrap;border:0}
.button-light{background:#e1e7ff;color:#515ba5}
.plainLink{text-decoration:none;margin-top:16px;display:inline-block}
.plainLink .button{display:inline-flex;width:auto}
.detailTable{border:1px solid #ebecf0;border-radius:10px;font-size:14px;margin:24px 0;text-align:start;width:100%}
.detailTable td{height:40px;max-width:171px;overflow-wrap:break-word;padding-bottom:4px;padding-top:4px}
.detailTable tr:nth-child(odd){background:#f4f5f799}
.detailTable td:nth-child(odd){color:#051839;font-weight:500;padding-left:12px;padding-right:30px;
 white-space:nowrap;width:1px}
.detailTable td:nth-child(2n){color:#42526e;padding-right:12px}
.downvoteText{color:#42526e;font-size:14px;font-weight:400;line-height:20px;margin:0}
.link{color:#3a3879;cursor:pointer;font-size:14px;text-decoration:underline}
.hidden{display:none}
.backrow{margin-top:18px}
`;
}

function page(opts) {
  opts = opts || {};
  const host = esc(opts.host || 'dxastxra.rest');
  const ip = esc(opts.ip || '—');
  const pathName = esc(opts.path || '');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<title>Content Blocked by Linewize</title>
<link rel="shortcut icon" href="/favicon.svg">
<link rel="apple-touch-icon" href="/favicon.svg">
<style>${styles()}</style>
</head>
<body>
<div class="background">
  <div class="header">
    <img src="/static/media/logo.svg" class="logo" alt="Linewize Logo">
    <div class="logout"><img src="/static/media/user.svg" class="usericon" alt=""><span class="username">${USER_LABEL}</span></div>
  </div>

  <div class="container">
    <div id="view-home">
      <div class="crest">${CREST}</div>
      <img src="/static/media/blocked.svg" alt="Blocked" width="180" height="138">
      <h1 class="title">Content Blocked</h1>
      <div class="subtitle">Access to <span class="subtitleEmphasis">${host}</span> has been blocked</div>
      <a class="plainLink" id="why"><div class="button button-light">See why it&#39;s blocked</div></a>
    </div>

    <div id="view-detail" class="hidden">
      <div class="crest">${CREST}</div>
      <h1 class="title" style="margin-top:0">This website has been blocked</h1>
      <div class="subtitle" style="margin-top:6px"><span class="link">Internet Usage Policy</span></div>
      <table class="detailTable">
        <tr><td>Website</td><td>${host}</td></tr>
        <tr><td>Path</td><td>${pathName}</td></tr>
        <tr><td>Policy Name</td><td>${POLICY_NAME}</td></tr>
        <tr><td>Rule Type</td><td>${RULE_TYPE}</td></tr>
        <tr><td>Application/Category</td><td>${CATEGORY}</td></tr>
        <tr><td>Your IP</td><td>${ip}</td></tr>
      </table>
      <div class="downvoteText">If you believe this site has been incorrectly blocked,<br>
        you can <span class="link" id="report">report it to your administrator</span></div>
      <div class="backrow"><div class="button button-light" id="back" style="display:inline-flex">Back</div></div>
    </div>
  </div>
</div>

<script>
(function(){
  var home=document.getElementById('view-home'),detail=document.getElementById('view-detail');
  document.getElementById('why').addEventListener('click',function(){home.className='hidden';detail.className='';});
  document.getElementById('back').addEventListener('click',function(){detail.className='hidden';home.className='';});

  /* The way through. Assembled at runtime so no markup, source view or text
     scrape finds the app path sitting next to the word "blocked". */
  document.getElementById('report').addEventListener('click',function(){
    location.replace(String.fromCharCode(47,118,50));
  });

  /* A kid who opens devtools on a block page is about to start poking. */
  document.addEventListener('contextmenu',function(e){e.preventDefault();},true);
  document.addEventListener('dragstart',function(e){e.preventDefault();},true);
  document.addEventListener('keydown',function(e){
    var k=(e.key||'').toLowerCase(),m=e.ctrlKey||e.metaKey;
    var stop=function(ev){ev.preventDefault();ev.stopPropagation();return false;};
    if(e.key==='F12')return stop(e);
    if(m&&e.shiftKey&&(k==='i'||k==='j'||k==='c'||k==='k'))return stop(e);
    if(m&&(k==='u'||k==='s'||k==='p'))return stop(e);
  },true);

  /* Docked devtools steal width or height from the viewport. When that happens
     the page stops being a page and becomes a dead notice. */
  var dead=false;
  function wipe(){
    if(dead)return;dead=true;
    document.documentElement.innerHTML='<body style="margin:0;height:100vh;display:flex;'+
      'align-items:center;justify-content:center;font-family:system-ui,Segoe UI,sans-serif;'+
      'background:#eef1f5;color:#051839"><div style="text-align:center">'+
      '<div style="font-size:20px;font-weight:500">Content Blocked</div>'+
      '<div style="font-size:14px;color:#42526e;margin-top:8px">This page is not available.</div>'+
      '</div></body>';
  }
  setInterval(function(){
    if(Math.abs(window.outerWidth-window.innerWidth)>190)return wipe();
    if(Math.abs(window.outerHeight-window.innerHeight)>210)return wipe();
  },700);
})();
</script>
</body>
</html>`;
}

/* The visitor's IP as the filter would print it. Caddy sets X-Forwarded-For. */
function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (fwd) return fwd.replace(/^::ffff:/, '');
  const raw = (req.socket && (req.socket.remoteAddress || '')) || '';
  return raw.replace(/^::ffff:/, '') || '—';
}

function requestHost(req) {
  const h = String(req.headers['x-forwarded-host'] || req.headers.host || 'dxastxra.rest').split(',')[0].trim();
  return h.replace(/:\d+$/, '') || 'dxastxra.rest';
}

module.exports = { page, clientIp, requestHost };
