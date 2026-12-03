'use strict';

/*
 * Front door.
 *
 * Mirrors the real Linewize block page — same markup shape, same stylesheet
 * rules, same artwork — so a student who hits the domain sees the thing they
 * already know to close. The host is read from the request, so a new domain
 * needs no code change.
 *
 * "report it to your administrator" opens the bypass-code box the real filter
 * has. The code is held by start.js, not here: this page only posts to it.
 * Nothing in the markup names the app, so a view-source or a text scrape finds
 * a filter notice and nothing else.
 *
 * One origin, zero third-party requests.
 */

const USER_LABEL = 'studentMCK2024';
const POLICY_NAME = 'Malware &amp; VPNS';
const RULE_TYPE = 'Standard Filtering';
const CATEGORY = 'Proxy';
const SCHOOL_LOGO = '/static/media/broward.png';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function styles() {
  return `
@font-face{font-family:'Poppins';font-style:normal;font-weight:500;font-display:swap;
 src:url(/static/fonts/poppins-500.woff2) format('woff2')}
@font-face{font-family:'Poppins';font-style:normal;font-weight:600;font-display:swap;
 src:url(/static/fonts/poppins-600.woff2) format('woff2')}
@font-face{font-family:'Roboto';font-style:normal;font-weight:100 900;font-display:swap;
 src:url(/static/fonts/roboto-var.woff2) format('woff2')}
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
.schoolLogo{display:block;width:224px;max-width:100%;height:auto}
.title{color:#051839;font-family:Poppins,-apple-system,"Segoe UI",sans-serif;font-size:22px;
 font-weight:500;line-height:28px;margin:16px 0 8px}
.subtitle{color:#42526e;font-size:16px;line-height:22px;max-width:386px;overflow-wrap:break-word;margin:0}
.subtitleEmphasis{color:#051839;font-weight:500}
.button{align-items:center;background:#515ba5;border-radius:6px;color:#fff;cursor:pointer;display:inline-flex;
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
.hidden{display:none!important}
.backrow{margin-top:18px}
.bypassContainer{align-items:center;background:#e3f8ff;border-radius:6px;display:flex;flex-direction:column;
 height:118px;justify-content:space-evenly;margin-top:24px;width:100%}
.bypassTitle{color:#091e42;font-family:Poppins,-apple-system,"Segoe UI",sans-serif;font-size:14px;
 font-weight:500;line-height:18px}
.bypassContents{display:flex;flex-direction:column;align-items:center}
.bypassRow{display:flex;align-items:center}
.bypassInput{border:1px solid #c1c7d0;border-radius:6px;box-sizing:border-box;font-family:Roboto,sans-serif;
 font-size:13px;height:36px;margin-right:8px;padding:8px 12px;width:210px;color:#051839;background:#fff}
.bypassInputError{background-color:#fee;border:1px solid #b84c56}
.infoText{align-self:flex-start;font-size:12px;padding-top:4px;margin-left:2px}
.errorText{color:#a03b46}
.successText{color:#1b6f50}
.spinner{animation:spin 1s ease-in-out infinite;border:2px solid hsla(0,0%,100%,.3);border-radius:50%;
 border-top-color:#fff;display:inline-block;height:12px;width:12px;margin-left:6px}
@keyframes spin{to{transform:rotate(1turn)}}
`;
}

function page(opts) {
  opts = opts || {};
  const host = esc(opts.host || 'dxastxra.rest');
  const ip = esc(opts.ip || '\u2014');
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
      <div class="crest"><img src="${SCHOOL_LOGO}" class="schoolLogo" alt="Broward County Public Schools"></div>
      <img src="/static/media/blocked.svg" alt="Blocked" width="180" height="138">
      <h1 class="title">Content Blocked</h1>
      <div class="subtitle">Access to <span class="subtitleEmphasis">${host}</span> has been blocked</div>
      <a class="plainLink" id="why"><div class="button button-light">See why it&#39;s blocked</div></a>
    </div>

    <div id="view-detail" class="hidden">
      <div class="crest"><img src="${SCHOOL_LOGO}" class="schoolLogo" alt="Broward County Public Schools"></div>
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
      <div class="downvoteText" id="reportRow">If you believe this site has been incorrectly blocked,<br>
        you can <span class="link" id="report">report it to your administrator</span></div>

      <div class="bypassContainer hidden" id="bypass">
        <div class="bypassTitle">Enter bypass code</div>
        <div class="bypassContents">
          <div class="bypassRow">
            <input class="bypassInput" id="code" type="text" autocomplete="off" spellcheck="false"
                   inputmode="latin" maxlength="32" placeholder="Bypass code">
            <button class="button" id="go">Unblock</button>
          </div>
          <div class="infoText" id="note"></div>
        </div>
      </div>

      <div class="backrow"><div class="button button-light" id="back">Back</div></div>
    </div>
  </div>
</div>

<script>
(function(){
  var home=document.getElementById('view-home'),detail=document.getElementById('view-detail');
  document.getElementById('why').addEventListener('click',function(){home.className='hidden';detail.className='';});
  document.getElementById('back').addEventListener('click',function(){
    detail.className='hidden';home.className='';
    document.getElementById('bypass').className='bypassContainer hidden';
    document.getElementById('reportRow').className='downvoteText';
    document.getElementById('note').textContent='';
  });

  var input=document.getElementById('code'),note=document.getElementById('note'),go=document.getElementById('go');
  document.getElementById('report').addEventListener('click',function(){
    document.getElementById('reportRow').className='hidden';
    document.getElementById('bypass').className='bypassContainer';
    input.focus();
  });

  function submit(){
    var v=String(input.value||'').trim();
    if(!v) return;
    go.disabled=true; note.className='infoText'; note.textContent='Checking...';
    fetch('/__entry',{method:'POST',credentials:'same-origin',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({code:v})})
      .then(function(r){return r.ok?r.json().then(function(j){return {ok:true,j:j};})
                                  :r.json().catch(function(){return {};}).then(function(j){return {ok:false,j:j};});})
      .then(function(res){
        if(res.ok){
          note.className='infoText successText'; note.textContent='Code accepted.';
          setTimeout(function(){ location.replace(res.j && res.j.next ? res.j.next : '/'); },300);
        } else {
          input.className='bypassInput bypassInputError';
          note.className='infoText errorText'; note.textContent='The code you entered is invalid.';
          go.disabled=false;
        }
      })
      .catch(function(){
        note.className='infoText errorText'; note.textContent='Try again.';
        go.disabled=false;
      });
  }
  go.addEventListener('click',submit);
  input.addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); submit(); } });
  input.addEventListener('input',function(){ input.className='bypassInput'; });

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

  /* A block page has no business running an app's service worker. If one is
     registered from an earlier visit it can answer a typed /h out of its own
     cache and skip the server entirely, so it goes here. */
  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(function(list){
        for (var i=0;i<list.length;i++){ try { list[i].unregister(); } catch(e){} }
      }).catch(function(){});
    }
    if ('caches' in window) {
      caches.keys().then(function(keys){
        for (var i=0;i<keys.length;i++){ try { caches.delete(keys[i]); } catch(e){} }
      }).catch(function(){});
    }
  } catch(e) {}

  /* No devtools size heuristic. It fired on ordinary windows twice — a wiped
     page for a real visitor is a worse failure than a curious one with an
     inspector open, and a page cannot actually close devtools anyway. The
     shortcut and context-menu blocks above are the honest ceiling. */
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
  return raw.replace(/^::ffff:/, '') || '\u2014';
}

/* Whatever host the request arrived on. A new domain needs no code change. */
function requestHost(req) {
  const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return h.replace(/:\d+$/, '') || 'dxastxra.rest';
}

module.exports = { page, clientIp, requestHost };
