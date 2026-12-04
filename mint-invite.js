#!/usr/bin/env node
'use strict';
/*
 * Mint a one-time entry link for Astra, from the box.
 *
 *   node mint-invite.js                 -> 10-minute single-use link
 *   node mint-invite.js "mason"         -> same, labelled
 *   node mint-invite.js --status        -> live tickets, live invites, recent hits
 *   node mint-invite.js --revoke        -> kill every ticket
 *   node mint-invite.js --revoke <id>   -> kill one (id from --status)
 *
 * Talks to the front over loopback. The front only mints invites for a request
 * that arrived on loopback with a loopback Host and no proxy headers, which is
 * exactly what this is.
 */

const http = require('http');

const CANDIDATES = [
  Number(process.env.ASTRA_FRONT_PORT) || 0,
  Number(process.env.PORT) || 0,
  6740,
  6741
].filter(Boolean);

function request(port, method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path,
      timeout: 4000,
      headers: Object.assign(
        { host: `127.0.0.1:${port}` },
        payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}
      )
    }, (res) => {
      let out = '';
      res.on('data', (c) => { out += c; if (out.length > 64 * 1024) res.destroy(); });
      res.on('end', () => resolve({ status: res.statusCode, body: out }));
    });
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function findFront() {
  for (const port of [...new Set(CANDIDATES)]) {
    try {
      const r = await request(port, 'GET', '/front-health');
      if (r.status === 200 && /astra front ok/.test(r.body)) return port;
    } catch {}
  }
  return null;
}

function die(msg) {
  console.error(msg);
  process.exit(1);
}

(async () => {
  const port = await findFront();
  if (!port) die('No Astra front answered on loopback (tried ' + [...new Set(CANDIDATES)].join(', ') + ').');

  const args = process.argv.slice(2);

  if (args.includes('--status')) {
    const r = await request(port, 'GET', '/__local/status');
    if (r.status !== 200) die('status failed: ' + r.status);
    console.log(r.body);
    return;
  }

  if (args.includes('--revoke')) {
    const idx = args.indexOf('--revoke');
    const target = args[idx + 1] && !args[idx + 1].startsWith('--') ? args[idx + 1] : 'all';
    const r = await request(port, 'POST', '/__local/revoke', { target });
    if (r.status !== 200) die('revoke failed: ' + r.status);
    console.log(r.body);
    return;
  }

  const label = args.find((a) => !a.startsWith('--')) || 'invite';
  const r = await request(port, 'POST', '/__local/invite', { label });
  if (r.status !== 200) die('invite failed: ' + r.status);
  let parsed;
  try { parsed = JSON.parse(r.body); } catch { die('bad response: ' + r.body); }
  console.log('');
  console.log('  ' + parsed.url);
  console.log('');
  console.log(`  single use, expires in ${Math.round(parsed.expiresInSec / 60)} min.`);
  console.log('');
})();
