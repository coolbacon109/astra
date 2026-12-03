// Anti-Censorship Stealth Module: DOM Masquerading, Zero-Width Text Obfuscation & Decoy Metadata
const STEALTH_KEY = 'astra.stealth';

const SENSITIVE_WORDS = /\b(proxy|proxies|unblock|unblocked|scramjet|ultraviolet|games|roblox|tiktok|discord|anime|movies|bypass)\b/gi;

let stealthCfg = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(STEALTH_KEY) || '{}');
    return {
      domMasquerade: raw.domMasquerade !== false,
      textObfuscate: raw.textObfuscate !== false
    };
  } catch {
    return { domMasquerade: true, textObfuscate: true };
  }
})();

let decoyEl = null;
let obs = null;

export function getStealth() {
  return { ...stealthCfg };
}

export function setStealth(patch = {}) {
  stealthCfg = { ...stealthCfg, ...patch };
  try { localStorage.setItem(STEALTH_KEY, JSON.stringify(stealthCfg)); } catch {}
  applyStealth();
  return getStealth();
}

function obfuscateWord(word) {
  if (!word || word.length < 3) return word;
  return word.split('').join('\u200B');
}

function scrubTextNodes(root) {
  if (!stealthCfg.textObfuscate || !root) return;
  try {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        const tag = p.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'CODE' || tag === 'PRE') {
          return NodeFilter.FILTER_REJECT;
        }
        if (p.closest('#browserFrame, .chat-feed, #aiMessages')) return NodeFilter.FILTER_REJECT;
        if (!node.nodeValue || !SENSITIVE_WORDS.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    for (const tn of nodes) {
      SENSITIVE_WORDS.lastIndex = 0;
      tn.nodeValue = tn.nodeValue.replace(SENSITIVE_WORDS, (m) => obfuscateWord(m));
    }
  } catch {}
}

function ensureDecoyDom() {
  if (!document.body) return;
  if (!stealthCfg.domMasquerade) {
    if (decoyEl) { decoyEl.remove(); decoyEl = null; }
    return;
  }
  if (!decoyEl) {
    decoyEl = document.createElement('div');
    decoyEl.id = 'clever-edu-context';
    decoyEl.setAttribute('aria-hidden', 'true');
    decoyEl.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;pointer-events:none;opacity:0;';
    decoyEl.innerHTML = '<span>Clever Portal | Single Sign-On for Education</span><p>Mathematics Algebra Geometry Biology Chemistry Literature Study Notes Classroom Resources</p>';
    document.body.appendChild(decoyEl);
  }
}

export function applyStealth() {
  ensureDecoyDom();
  if (stealthCfg.textObfuscate && document.body) {
    scrubTextNodes(document.getElementById('astraShell') || document.body);
  }
}

export function initStealth() {
  applyStealth();
  if (obs || typeof MutationObserver !== 'function' || !document.body) return;
  let timer = 0;
  obs = new MutationObserver(() => {
    if (!stealthCfg.textObfuscate) return;
    clearTimeout(timer);
    timer = setTimeout(() => scrubTextNodes(document.getElementById('routeMount')), 180);
  });
  const target = document.getElementById('routeMount') || document.body;
  obs.observe(target, { childList: true, subtree: true });
}
