'use strict';

/*
 * Entry challenge.
 *
 * A code is not proof of a browser. A script that finds the code posts it the
 * same way a student does, so entry also needs a solved challenge and a set of
 * signals only a real rendering engine produces.
 *
 * The hash is deliberately cheap: this is not a proof of work worth mining, it
 * is proof that something executed JavaScript and can run a loop. The real
 * filter is `signalsOk`, which asks for a canvas that painted, a GPU renderer
 * that is not a software rasteriser, a screen, languages, and at least one
 * input event from the person typing the code.
 *
 * A wrong code and a failed check must be indistinguishable from the outside,
 * so both answer 401 {"ok":false} at the call site.
 */

const crypto = require('crypto');

const SECRET = crypto.randomBytes(32);
const BITS = 16;                      // ~65k hashes, tens of milliseconds
const TTL_MS = 10 * 60 * 1000;
const MAX_SOLUTION = 5e7;

/* Same 32-bit hash on both sides of the wire. djb2 alone avalanches badly in
 * the high bits, which made a 16-bit target cost millions of iterations
 * instead of thousands; the murmur finaliser spreads it properly. The browser
 * copy in front/blocked.js must stay byte-for-byte identical. */
function hash32(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function sign(nonce) {
  return crypto.createHmac('sha256', SECRET).update(nonce).digest('base64url');
}

function issue() {
  const nonce = `${Date.now().toString(36)}.${crypto.randomBytes(9).toString('base64url')}`;
  return { nonce, bits: BITS, sig: sign(nonce) };
}

function verifyPow(pow) {
  if (!pow || typeof pow !== 'object') return false;
  const nonce = String(pow.nonce || '');
  const sig = String(pow.sig || '');
  const solution = Number(pow.solution);
  if (!nonce || nonce.length > 64 || !sig) return false;
  if (!Number.isInteger(solution) || solution < 0 || solution > MAX_SOLUTION) return false;

  const a = Buffer.from(sig);
  const b = Buffer.from(sign(nonce));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  const issued = parseInt(nonce.split('.')[0], 36);
  if (!Number.isFinite(issued) || Date.now() - issued > TTL_MS) return false;

  return hash32(`${nonce}:${solution}`) < Math.pow(2, 32 - BITS);
}

/*
 * The must-pass set is things every real phone, Chromebook and desktop has.
 * `plugins` is deliberately absent: modern Chrome reports an empty plugin
 * array on some builds, and locking a student out mid-lesson is worse than
 * letting a bot through.
 *
 * `moves` counts pointer movement and touch, not clicks: a script can call
 * element.click() without ever moving a cursor, and a person who clicks a link
 * always produces a pointermove or a touchstart on the way. Keyboard-only
 * navigation is covered by `keys`.
 */
function signalsOk(sig) {
  if (!sig || typeof sig !== 'object') return false;
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const gl = String(sig.gl || '');

  const must = [
    sig.webdriver !== true,
    num(sig.canvas) > 100,
    gl.length > 0 && !/swiftshader|llvmpipe|software|mesa offscreen|angle \(google/i.test(gl),
    num(sig.langs) > 0,
    num(sig.screen) >= 320,
    num(sig.keys) > 0 || num(sig.moves) > 0,
  ];
  if (must.some((v) => !v)) return false;

  let score = 0;
  if (num(sig.hc) >= 2) score++;
  if (num(sig.ms) >= 250) score++;
  if (sig.chrome !== false) score++;
  return score >= 2;
}

module.exports = { hash32, issue, verifyPow, signalsOk, BITS };
