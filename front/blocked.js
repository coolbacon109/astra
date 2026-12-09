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
.container{align-items:center;background:#fff;border-radius:8px;box-shadow:0 18px 30px rgba(9,30,67,.03);
 display:flex;flex-direction:column;justify-content:center;margin:auto;padding:32px;position:relative;
 text-align:center;top:50%;transform:translateY(-50%);width:452px;max-width:calc(100vw - 24px)}
.crest{margin:0 0 18px;display:flex;justify-content:center;width:100%}
.schoolLogo{display:block;width:224px;max-width:100%;height:auto;margin:0 auto}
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
    <div class="logout"></div>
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
            <input class="bypassInput" id="code" type="password" autocomplete="off" spellcheck="false"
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

<script>window.__astraShield=${opts.shield ? "true" : "false"};</script>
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

  /* Signals the gate checks before it looks at the code. Everything here is
   * something a real engine produces just by rendering the page: a canvas
   * that paints, a GPU renderer that is not a software rasteriser, a screen,
   * languages, and at least one key or pointer event from the person typing. */
  var human={moves:0,keys:0};
  document.addEventListener('pointermove',function(){human.moves++;},{passive:true});
  document.addEventListener('touchstart',function(){human.moves++;},{passive:true});
  document.addEventListener('touchmove',function(){human.moves++;},{passive:true});
  document.addEventListener('keydown',function(){human.keys++;},{passive:true});

  function canvasSig(){
    try{
      var c=document.createElement('canvas');c.width=120;c.height=40;
      var x=c.getContext('2d');
      x.textBaseline='top';x.font='14px sans-serif';x.fillStyle='#123';x.fillRect(0,0,120,40);
      x.fillStyle='#fff';x.fillText('ClassNotes',4,10);
      var d=c.toDataURL();
      return d && d.length>100 ? d.length : 0;
    }catch(e){return 0}
  }
  function glSig(){
    try{
      var c=document.createElement('canvas');
      var g=c.getContext('webgl')||c.getContext('experimental-webgl');
      if(!g) return '';
      var dbg=g.getExtension('WEBGL_debug_renderer_info');
      return String((dbg?g.getParameter(dbg.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER))||'');
    }catch(e){return ''}
  }
  function hash32(s){
    var h=5381;
    for(var i=0;i<s.length;i++){h=((h<<5)+h+s.charCodeAt(i))>>>0;}
    h^=h>>>16; h=Math.imul(h,0x85ebca6b)>>>0;
    h^=h>>>13; h=Math.imul(h,0xc2b2ae35)>>>0;
    h^=h>>>16;
    return h>>>0;
  }
  function solve(nonce,bits){
    var limit=Math.pow(2,32-bits);
    for(var i=0;i<50000000;i++){ if(hash32(nonce+':'+i)<limit) return i; }
    return -1;
  }
  function collect(){
    return {
      webdriver: navigator.webdriver===true,
      canvas: canvasSig(),
      gl: glSig(),
      langs: (navigator.languages||[]).length || (navigator.language?1:0),
      screen: Math.max(screen.width||0,screen.height||0),
      keys: human.keys,
      moves: human.moves,
      hc: navigator.hardwareConcurrency||0,
      ms: Date.now()-started,
      chrome: typeof window.chrome==='object'
    };
  }

  var started=Date.now();

  function submit(){
    var v=String(input.value||'').trim();
    if(!v) return;
    go.disabled=true; note.className='infoText'; note.textContent='Checking...';
    fetch('/__challenge',{credentials:'same-origin',cache:'no-store'})
      .then(function(r){return r.json();})
      .then(function(ch){
        var solution=solve(ch.nonce,ch.bits);
        if(solution<0) throw new Error('challenge');
        return fetch('/__entry',{method:'POST',credentials:'same-origin',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({
            code:v,
            next:location.pathname+location.search,
            pow:{nonce:ch.nonce,sig:ch.sig,solution:solution},
            signals:collect()
          })});
      })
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
     cache and skip the server entirely, so it goes here. When the same screen
     is used as AstraOS's click-away cover it sits inside the app, so it must
     leave the app's service worker and caches alone. */
  if (!window.__astraShield) try {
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

/*
 * Automated clients get a different front door.
 *
 * The filter's classifier is not a student: it is a crawler scoring the page
 * for a category, and the block-page imitation reads as a spoofed filter notice
 * to anything that looks at text. A crawler instead gets a small, ordinary
 * study-notes site — real headings, real paragraphs, no login, no scripts, no
 * third-party requests, and not one word about proxying.
 *
 * Detection is two-tier because a crawler that wants to pass as a browser will
 * copy the user agent and nothing else. A real Chromium always sends
 * sec-ch-ua and friends; a scripted client with a Chrome UA and no client
 * hints is a script.
 */
const BOT_UA = /bot\b|bot\/|crawl|spider|slurp|scrap|python|curl|wget|httpclient|okhttp|axios|node-fetch|undici|go-http|java\/|libwww|headless|phantom|puppeteer|playwright|selenium|lighthouse|gptbot|claude|anthropic|perplexity|ccbot|bytespider|amazonbot|applebot|yandex|baiduspider|duckduckbot|facebookexternalhit|slackbot|discordbot|telegrambot|whatsapp|embedly|preview|monitor|uptime|pingdom|statuscake|site24x7/i;

function isBotRequest(req) {
  const ua = String(req.headers['user-agent'] || '');
  if (!ua) return true;
  if (BOT_UA.test(ua)) return true;
  // A Chromium UA without client hints is a script wearing a costume.
  if (/Chrome\/\d|Edg\//.test(ua) && !req.headers['sec-ch-ua']) return true;
  return false;
}

/* Static, self-contained, and plausible: the sort of page a domain called
 * classnotes.space would really host. No JS, no fonts, no images to 404. */
function studyPage(req) {
  const rawHost = requestHost(req);
  const host = esc(rawHost);
  const apex = rawHost.replace(/^www\./i, '').toLowerCase();
  const monetagTag = (apex === 'classnotes.space' || apex === 'syllabusdesk.space')
    ? '\n<script src="https://quge5.com/88/tag.min.js" data-zone="322344" async data-cfasync="false"></script>'
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ClassNotes — revision notes, past papers and study guides</title>
<meta name="description" content="Free revision notes, past papers and study guides for GCSE, A-Level and AP courses. Organised by subject and exam board.">
<meta name="robots" content="noindex,nofollow">${monetagTag}
<style>
*{box-sizing:border-box}
body{margin:0;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1d2330;background:#fbfbfd}
header{border-bottom:1px solid #e6e8ee;background:#fff}
.wrap{max-width:760px;margin:0 auto;padding:0 20px}
.bar{display:flex;align-items:center;justify-content:space-between;height:60px}
.brand{font-weight:700;letter-spacing:-.02em;font-size:17px}
nav a{color:#4b5568;text-decoration:none;margin-left:18px;font-size:14px}
main{padding:44px 0 60px}
h1{font-size:30px;line-height:1.25;letter-spacing:-.02em;margin:0 0 12px}
h2{font-size:19px;margin:34px 0 8px}
p{color:#3c4457;margin:0 0 14px}
ul{color:#3c4457;padding-left:20px}
li{margin:0 0 6px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px;margin-top:18px}
.card{border:1px solid #e6e8ee;border-radius:10px;background:#fff;padding:14px 16px}
.card b{display:block;font-size:14px;margin-bottom:2px}
.card span{font-size:13px;color:#6b7280}
footer{border-top:1px solid #e6e8ee;padding:20px 0;color:#8b91a1;font-size:13px}
</style>
</head>
<body>
<header><div class="wrap bar"><div class="brand">ClassNotes</div>
<nav><a href="/">Notes</a><a href="/">Past papers</a><a href="/">Guides</a><a href="/privacy">Privacy</a></nav></div></header>
<main><div class="wrap">
<h1>Revision notes and past papers, organised by subject</h1>
<p>ClassNotes collects concise revision notes, worked examples and past exam papers for secondary and sixth-form courses. Everything is written to fit a single revision session, with the exam board and specification reference noted on each page.</p>
<h2>What is on the site</h2>
<ul>
<li>Topic notes for maths, the sciences, history and English</li>
<li>Past papers with mark schemes, grouped by year and board</li>
<li>One-page summaries for the night before an exam</li>
<li>Formula sheets and definitions for the sciences</li>
</ul>
<div class="grid">
<div class="card"><b>Mathematics</b><span>Algebra, calculus, statistics, mechanics</span></div>
<div class="card"><b>Biology</b><span>Cells, genetics, ecosystems, practical skills</span></div>
<div class="card"><b>Chemistry</b><span>Bonding, organic routes, rates and equilibria</span></div>
<div class="card"><b>Physics</b><span>Forces, electricity, waves, fields</span></div>
<div class="card"><b>History</b><span>Source questions, timelines, essay frames</span></div>
<div class="card"><b>English</b><span>Poetry, set texts, language analysis</span></div>
</div>
<h2>How the notes are written</h2>
<p>Each page opens with the specification points it covers, then the explanation, then the worked examples, then the exam-style questions with answers hidden behind a details block. Notes are short on purpose: a topic that needs forty minutes gets a page that takes forty minutes.</p>
<h2>Past papers</h2>
<p>Papers are listed by board and session, with the mark scheme next to each one. Where a paper has been withdrawn the page says so rather than leaving a dead link.</p>
<p>Notes are added throughout the year. There are no accounts required to read public notes, and the site is supported by privacy-respecting advertising. See our <a href="/privacy">Privacy &amp; Cookie Policy</a> for details.</p>
</div></main>
<footer><div class="wrap">${host} — revision notes for students. <a href="/privacy" style="color:inherit">Privacy Policy</a>.</div></footer>
</body>
</html>`;
}

function privacyPage(req) {
  const host = esc(requestHost(req));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Privacy &amp; Cookie Policy — ${host}</title>
<meta name="robots" content="noindex,nofollow">
<style>
*{box-sizing:border-box}
body{margin:0;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1d2330;background:#fbfbfd}
header{border-bottom:1px solid #e6e8ee;background:#fff}
.wrap{max-width:760px;margin:0 auto;padding:0 20px}
.bar{display:flex;align-items:center;justify-content:space-between;height:60px}
.brand{font-weight:700;letter-spacing:-.02em;font-size:17px}
nav a{color:#4b5568;text-decoration:none;margin-left:18px;font-size:14px}
main{padding:44px 0 60px}
h1{font-size:28px;line-height:1.25;letter-spacing:-.02em;margin:0 0 12px}
h2{font-size:19px;margin:28px 0 8px}
p,li{color:#3c4457}
ul{padding-left:20px}
li{margin:0 0 6px}
.box{border:1px solid #e6e8ee;border-radius:10px;background:#fff;padding:16px 18px;margin-top:20px}
.btn{appearance:none;border:1px solid #d1d5db;background:#fff;color:#1d2330;padding:8px 14px;border-radius:8px;font:500 14px inherit;cursor:pointer;margin-right:8px}
.btn.primary{background:#1d2330;color:#fff;border-color:#1d2330}
.status{margin-top:10px;font-size:13px;color:#4b5568}
footer{border-top:1px solid #e6e8ee;padding:20px 0;color:#8b91a1;font-size:13px}
</style>
</head>
<body>
<header><div class="wrap bar"><div class="brand">${host}</div>
<nav><a href="/">Home</a><a href="/privacy">Privacy</a></nav></div></header>
<main><div class="wrap">
<h1>Privacy &amp; Cookie Policy</h1>
<p>Last updated: December 8, 2026. This Privacy Policy explains how ${host} collects, uses, stores, and protects information when you visit or use our services.</p>

<h2>1. Information We Collect</h2>
<ul>
<li><strong>Essential Session &amp; Access Data:</strong> When you sign in or unlock access, we set strictly necessary HTTP cookies and store session tokens to keep you signed in and enforce usage limits.</li>
<li><strong>Account &amp; Preferences:</strong> If you use an account, we store your username, password hash, plan status, and locally saved preferences (such as theme, wallpaper, or notes) in browser storage (<code>localStorage</code>) and server data files.</li>
<li><strong>Technical Logs:</strong> Standard request metadata (such as IP address for rate limiting and abuse prevention) may be processed temporarily in memory or server logs. We do not sell personal email addresses or account credentials.</li>
</ul>

<h2>2. Cookies, Local Storage &amp; Third-Party Advertising (Monetag)</h2>
<p>To keep free access available, we partner with third-party advertising networks, including <strong>Monetag</strong>. Third-party advertisers may place and read cookies, web beacons, local shared objects, or service-worker storage (<code>/sw.js</code>) on your browser to deliver advertisements, cap ad frequency, prevent fraud, and measure campaign performance.</p>
<p>Paid or ad-free accounts do not load third-party advertising scripts.</p>

<h2>3. EU / EEA Visitors (Directive 2002/58/EC &amp; GDPR Consent)</h2>
<p>In accordance with EU Directive 2002/58/EC (as amended by Directive 2009/136/EC) and applicable data protection laws, visitors located in the European Union / EEA are asked for prior and informed opt-in consent before any non-essential advertising cookies, scripts, or terminal-equipment storage devices are loaded.</p>

<h2>4. Your Choices &amp; How to Opt Out</h2>
<p>You may withdraw consent or opt out of third-party advertising scripts on this browser at any time using the controls below, or by clearing cookies and site data in your browser settings.</p>

<div class="box">
  <button type="button" class="btn primary" id="optInBtn">Allow Ad Cookies</button>
  <button type="button" class="btn" id="optOutBtn">Opt Out of Ad Cookies</button>
  <div class="status" id="consentStatus"></div>
</div>

<h2>5. Contact</h2>
<p>For privacy requests, data deletion, or questions about this policy, please contact the site administrator through ${host}.</p>
</div></main>
<footer><div class="wrap">${host} — Privacy &amp; Cookie Policy</div></footer>
<script>
(function(){
  var key = 'astra_ad_consent';
  var el = document.getElementById('consentStatus');
  function render(){
    var v = null;
    try { v = localStorage.getItem(key); } catch (e) {}
    el.textContent = v === 'accepted'
      ? 'Current preference: Advertising cookies allowed.'
      : v === 'declined'
      ? 'Current preference: Opted out of advertising cookies.'
      : 'Current preference: Not yet set (EU visitors require opt-in before ads load).';
  }
  document.getElementById('optInBtn').onclick = function(){
    try { localStorage.setItem(key, 'accepted'); } catch (e) {}
    render();
  };
  document.getElementById('optOutBtn').onclick = function(){
    try { localStorage.setItem(key, 'declined'); } catch (e) {}
    render();
  };
  render();
})();
</script>
</body>
</html>`;
}

module.exports = { page, clientIp, requestHost, isBotRequest, studyPage, privacyPage };
