# Astra V2 / AstraOS — Security Audit

Target: `https://classnotes.space`, `https://os.classnotes.space`, origin `143.110.139.222`
Code: `/opt/astra` (live), local checkout `C:\Users\cheli\source\repos\astra`
Date: 2026-12-04
Method: black-box probing of the live host + white-box read of `start.js`, `v2/server.js`, `os/server.js`, `os/proxyfetch.js`, `os/cookievault.js`, `front/*`.

---

## TL;DR

The gate is decorative. Every control the front page implements is bypassable by
talking to the origin ports directly, and the gate credential itself is a static
value that can be copied out of one browser and pasted into another.

Ordered by what an attacker does first:

| # | Finding | Severity | Reached by |
|---|---------|----------|-----------|
| 1 | Origin ports 6742/6743 open to the internet, no firewall | Critical | `curl http://143.110.139.222:6743/` |
| 2 | AstraOS `OPEN_ACCESS` on by default → free guest session | Critical | same request, no credentials |
| 3 | Gate cookie is a static, copyable, unbound token | Critical | copy `astra_gate` from any browser |
| 4 | V2 session tokens are stateless and non-revocable | High | copy `astra_session` |
| 5 | Login rate limit keyed on spoofable `X-Forwarded-For` | High | header rotation |
| 6 | Full forward proxy + AI reachable by anonymous guests | High | guest cookie |
| 7 | `/api/proxy/config` hands out the AstraOS partner token | High | any V2 login |
| 8 | Malformed cookie throws inside the request path | Medium | `Cookie: x=%` |
| 9 | `SameSite=None` on V2 session, Origin-only CSRF guard | Medium | cross-site POST |
| 10 | Open redirect via `next=/\evil.com` | Medium | `/__entry` |
| 11 | Data files world-readable, OpenRouter key in plaintext | Medium | local read |
| 12 | No lockout on the gate code, 30-day cookie | Medium | brute force |

---

## 1. Origin ports bypass the gate entirely — Critical

`start.js` spawns both children with `HOST=0.0.0.0`:

```js
// start.js — child spawn
env: { ...process.env, PORT: '6742', HOST: '0.0.0.0' }   // v2
env: { ...process.env, PORT: '6743', HOST: '0.0.0.0' }   // os
```

Caddy is the only thing that should reach them. It listens on `*:80/*:443` and
proxies to `127.0.0.1:6740`. But `ufw` is inactive, and the host firewall from
the provider is not filtering 6742/6743.

Evidence:

```
$ curl -s -o /dev/null -w '%{http_code}' http://143.110.139.222:6743/
200
$ curl -s http://143.110.139.222:6743/api/me
{"user":{"name":"Guest-eaa185","admin":false}}
$ curl -s -o /dev/null -w '%{http_code}' http://143.110.139.222:6742/api/health
200
```

The 6743 response is the complete AstraOS shell. No gate, no PoW, no entry
code, no cookie. The same is true of 6742.

**Impact:** every gate control — the LineWize block page, the PoW challenge,
the entry code, the rate limits — is bypassed by changing the port. A student
who finds the IP (DNS history, a shared link, a certificate search, a browser
error page) has the whole product.

**Fix:**
- Bind children to `127.0.0.1` in `start.js` (`HOST: '127.0.0.1'`).
- Enable `ufw`, default deny incoming, allow 22/80/443 only.
- Add a startup assertion that refuses to spawn if `HOST` is not loopback.

---

## 2. AstraOS auto-creates guest accounts for anyone — Critical

`os/server.js`:

```js
const OPEN_ACCESS = process.env.OPEN_ACCESS !== "0";
function identify(req, res) {
  const me = auth(req);
  if (me || !OPEN_ACCESS) return me;
  limit("guest:" + clientIp(req), 30, 3600000);
  let id;
  do id = "guest_" + crypto.randomBytes(3).toString("hex"); while (has(db.users, id));
  db.users[id] = { name: "Guest-" + id.slice(6), guest: true, created: Date.now() };
  ...
}
```

`OPEN_ACCESS` is unset on the live box (verified in `/proc/67174/environ`), so
the default applies and the default is **on**. Every browser that asks for
`/api/me` gets a persisted guest user and a 30-day session cookie.

Verified live: `GET /api/me` → `200 {"user":{"name":"Guest-eaa185","admin":false}}`,
then with the returned cookie: `/api/config` 200, `/api/ai/models` 200,
`/api/proxy/cookies` 200, `/api/usage` 200.

**Impact:** the OS is a public application. Guests reach the AI endpoint, the
proxy, chat, and every data route. Combined with finding 6 this is a free
residential-style egress proxy and a free LLM endpoint, billed to the owner.

**Fix:** set `OPEN_ACCESS=0` in the unit env and require an account or invite.
Do not rely on the default.

---

## 3. The gate cookie is a static, copyable token — Critical

`start.js`:

```js
const ENTRY_TOKEN = crypto.createHmac('sha256', GATE_SECRET)
  .update(String(ENTRY_CODE)).digest('base64url');
```

`ENTRY_TOKEN` depends only on the entry code. It is the same string for every
browser, forever, until the code changes. It is set as:

```
Set-Cookie: astra_gate=<token>; HttpOnly; SameSite=Lax; Max-Age=2592000;
            Domain=classnotes.space
```

Verified live for the current code (`C5E6A47915`):
`astra_gate=j7eAAHwtaUPxybMyHK7M6xlKN64zB8jsR35V-p45_-0`

**Exploit:** open the gate once, copy the cookie out of DevTools, paste it into
any other browser or any `curl`. That browser is inside. No code typed, no PoW
solved. A copied link is not enough by itself, but a copied cookie is, and the
cookie travels with the "remember me" session for 30 days.

**Impact:** the "entry key" is a shared password with a 30-day lifetime and no
per-user identity. It cannot be revoked without rotating the code for everyone.

**Fix:**
- Replace the static token with a signed per-browser token:
  `HMAC(secret, nonce | issuedAt | ua-hash | ip-prefix)` stored in a
  server-side set so it can be revoked.
- Shorten the TTL to hours, not 30 days, and refresh on activity.
- Bind to a stable fingerprint and invalidate on mismatch.
- Keep a server-side revocation list so a leaked cookie can be killed.

---

## 4. V2 session tokens cannot be revoked — High

`v2/server.js`:

```js
function signSessionToken(username) {
  const exp = Date.now() + SESSION_TTL;
  const payload = `${username}|${exp}`;
  return `${payload}|${crypto.createHmac('sha256', serverConfig.sessionSecret)
    .update(payload).digest('base64url')}`;
}
```

There is no session store. `getSessionUser()` verifies the HMAC and the `exp`
and trusts the username. Logout sends `astra_session=; Max-Age=0` and nothing
else — the token remains valid until it expires.

**Impact:** a copied `astra_session` cookie is a working login for its full
lifetime (up to 7 days with `remember`). Logging out does not kick the copy.
There is no "log out all devices" and no way to invalidate a stolen token.

**Fix:** add a `sessions` map (`jti -> {user, exp, ua, created}`), include the
`jti` in the token, check it on every request, and delete on logout. Keep the
HMAC as an integrity check, not as the whole auth decision.

---

## 5. Login rate limit keyed on a spoofable header — High

`v2/server.js`:

```js
const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
  .split(',')[0].trim();
```

`TRUST_PROXY=1` and the code takes the **leftmost** entry of
`X-Forwarded-For`, which is whatever the client sent. Rotating the header
defeats the 20-attempts-per-5-minutes limit entirely.

Same pattern in `os/server.js` (`clientIp`) and in the front's rate limiter.

**Impact:** unbounded password guessing against 8 known usernames
(`getChatMembersList()` publishes them all), and unbounded `scryptSync` work
per attempt — a CPU exhaustion vector on the same core that serves the site.

**Fix:** take the **rightmost** untrusted hop, or the socket address, and trust
`X-Forwarded-For` only from the loopback Caddy address. Add a global limiter
keyed on the socket, independent of headers. Move `scryptSync` off the request
thread (`crypto.scrypt` with a callback) or cap concurrency.

---

## 6. Anonymous guests get a full forward proxy and AI — High

With a guest cookie from finding 2:

```
GET /api/proxy/cookies   200
GET /api/ai/models       200
```

`os/proxyfetch.js` implements a full forward proxy for the caller's session,
with SSRF guards (`net.BlockList`, custom DNS lookup) — the guards are good,
but the caller should never have been anonymous.

**Impact:** free bandwidth, free egress, and AI spend on the owner's
`OPENROUTER_API_KEY` (`sk-or-v1-…` present in the OS process env). A single
script can burn the quota and the IP reputation.

**Fix:** gate `/api/proxy/*` and `/api/ai/*` on a real account. Add per-user
quotas. Keep the SSRF guards.

---

## 7. `/api/proxy/config` leaks the AstraOS partner token — High

`v2/server.js`:

```js
if (pathname === '/api/proxy/config') {
  if (!sessionUser) return sendJson(res, 401, ...);
  const cfg = getProxyBackendConfig();
  ...
  return sendJson(res, 200, { ok: true, backend: 'astraos', base: cfg.base, token: cfg.token });
}
```

Any logged-in V2 user receives the shared `ASTRAOS_TOKEN` in the response body.
Currently `backend=local` so it returns `{backend:'local'}` and the token is
not exposed — this is a latent bug that fires the moment the backend is
switched to `astraos`.

**Fix:** never return the token. The service worker should get a short-lived
per-user token minted server-side, or the proxy call should be made
server-to-server.

---

## 8. Malformed cookie throws inside the request path — Medium

`v2/server.js` `parseCookies` calls `decodeURIComponent` on each value with no
guard. `%` alone throws `URIError`.

Verified live:

```
$ curl -s -o /dev/null --max-time 3 -w '%{http_code} %{time_total}' \
       -H 'Cookie: x=%' http://143.110.139.222:6742/h
000 3.013306
```

The request never completes — the throw escapes the handler and the global
`uncaughtException` hook swallows it, leaving the socket hanging. Repeated, it
pins connections.

**Fix:**

```js
function decodeCookie(v) {
  try { return decodeURIComponent(v); } catch { return v; }
}
```

Apply everywhere a cookie value is decoded, in both servers.

---

## 9. `SameSite=None` on the V2 session, Origin-only CSRF guard — Medium

```js
const sameSitePart = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
```

On HTTPS the session cookie is sent on cross-site requests. CSRF protection is
an `Origin`/`Referer` comparison on state-changing routes; any route that
forgets the check is CSRF-able from an attacker page. `Origin` can also be
absent on some legacy/form posts.

**Fix:** `SameSite=Lax` unless a real cross-site flow needs otherwise, plus a
per-session CSRF token on all mutations, checked in one middleware rather than
per-route.

---

## 10. Open redirect through `next` — Medium

`/__entry` accepts `next` and redirects to it. `next=/\evil.com` is treated by
browsers as protocol-relative (`//evil.com`) and lands off-site.

**Fix:** allow only same-origin paths: reject anything not starting with a
single `/`, reject `//` and `/\`, and resolve against a fixed origin.

---

## 11. World-readable data, plaintext API key — Medium

```
644 /var/astra-data/v2/astra-server-config.json   (contains openrouterApiKey)
644 /var/astra-data/v2/auth-store.json            (salt + scrypt hash per user)
644 /var/astra-data/v2/chat-messages.json
```

The config carries the OpenRouter key and the session secret in plaintext with
mode 644. Any local user, any process running as non-root, any backup agent
that copies the tree, gets both.

**Fix:** `chmod 600`, `chown root:root`, and move secrets to the unit
environment or a 600 `.env`. Rotate the OpenRouter key.

---

## 12. No gate lockout, 30-day cookie — Medium

The entry code has no attempt counter that survives a restart, and the cookie
is valid for 30 days. A 10-character hex code is 40 bits — not brute-forceable
online at human speed, but there is no cost to trying, and one success is
permanent for that browser.

**Fix:** per-IP and global attempt counters with backoff, short cookie TTL,
server-side revocation.

---

## What is already solid

- `os/serveFile` path containment is correct — no traversal.
- Chat uploads restrict extensions and set `X-Content-Type-Options: nosniff`.
- `os/cookievault.js` uses AES-256-GCM with a key file outside the repo.
- `os/proxyfetch.js` blocks private ranges and rebinding via a custom DNS lookup.
- V2 chat rendering escapes before formatting (`escapeHtml` covers `& < > " '`).
- OS chat is built with a DOM helper (`h()`), not string HTML.
- V2 admin ad-slot `innerHTML` is admin-only config, not user input.
- Both servers have `uncaughtException`/`unhandledRejection` handlers.
- Scrypt hashes are per-user salted with `timingSafeEqual` comparison.

---

## Fix order

1. Bind 6742/6743 to `127.0.0.1`, enable `ufw`. (kills findings 1, 2 reachability)
2. `OPEN_ACCESS=0`, require accounts. (kills 2, 6)
3. Replace the static gate token with a signed, revocable, short-lived one. (3, 12)
4. Add a V2 session store with `jti` and real logout. (4)
5. Fix `X-Forwarded-For` trust on both servers. (5)
6. Stop returning `ASTRAOS_TOKEN`. (7)
7. Guard `decodeURIComponent`. (8)
8. `SameSite=Lax` + CSRF tokens. (9)
9. Same-origin-only `next`. (10)
10. `chmod 600` the data dir, rotate the OpenRouter key. (11)

## Verification after the fix

```bash
# 1 — ports closed from outside
curl -s -o /dev/null -w '%{http_code}\n' --max-time 3 http://143.110.139.222:6743/   # expect 000
curl -s -o /dev/null -w '%{http_code}\n' --max-time 3 http://143.110.139.222:6742/   # expect 000

# 2 — no guest session
curl -s -o /dev/null -w '%{http_code}\n' https://os.classnotes.space/api/me          # expect 401

# 3 — copied cookie rejected
curl -s -o /dev/null -w '%{http_code}\n' \
  -H 'Cookie: astra_gate=j7eAAHwtaUPxybMyHK7M6xlKN64zB8jsR35V-p45_-0' \
  https://classnotes.space/launch                                                     # expect 401/403

# 4 — logout revokes
# log in, copy astra_session, log out, replay the cookie -> expect 401

# 5 — header rotation does not reset the limiter
for i in $(seq 1 30); do
  curl -s -o /dev/null -H "X-Forwarded-For: 10.0.0.$i" \
    -X POST https://classnotes.space/api/auth/login \
    -H 'Content-Type: application/json' -d '{"username":"x","password":"y"}'
done                                                                                  # expect 429 by attempt ~20

# 8 — malformed cookie completes
curl -s -o /dev/null -w '%{http_code}\n' --max-time 3 -H 'Cookie: x=%' \
  https://classnotes.space/h                                                          # expect 400/200, not a hang
```
