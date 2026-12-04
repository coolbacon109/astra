# The new way in

The gate is no longer a password. A password is a string, strings get copied,
and a copied string is a key for everyone who has it. The gate is now a ticket
that can only be minted from the box itself.

## Enter

On your machine:

```bash
ssh -L 6740:127.0.0.1:6740 root@143.110.139.222
```

Leave that open. Then in a browser:

```
http://127.0.0.1:6740/__local
```

You land on `/launch`. That's it — no code, nothing to remember, nothing that
can be typed into someone else's browser.

Why that works and nothing else does: the front mints a ticket only when the
request arrives on the loopback interface **and** the Host header names
loopback **and** there are no proxy headers. Caddy stamps every proxied request
with `X-Forwarded-For` and passes the real `Host` through, so a request from the
internet can satisfy at most one of those three. An SSH tunnel satisfies all
three.

## Invite someone

On the box, or over SSH:

```bash
cd /opt/astra
node mint-invite.js "mason"
```

It prints a link:

```
https://classnotes.space/__i/ZvhZbyV_0iv-jnD_6qLfWOP5
```

Single use, ten minutes, works from any network. Send it however you send
things. They open it once and they're in; opening it again is a 404.

Set `ASTRA_PUBLIC_HOST` if the printed host is wrong:

```bash
ASTRA_PUBLIC_HOST=classnotes.space node mint-invite.js "mason"
```

## Watch and revoke

```bash
node mint-invite.js --status     # live tickets, live invites, last 50 hits
node mint-invite.js --revoke     # kill every ticket (everyone re-enters)
node mint-invite.js --revoke f51bf26f
```

The hit log is `/var/astra-data/entry-hits.log`, one line per attempt:

```
2026-12-04T22:14:20Z | decoy-master   | 203.0.113.9 | classnotes.space | C5E6A47915 | Mozilla/5.0 ...
2026-12-04T22:14:20Z | invite-used    | 203.0.113.9 | classnotes.space | invite     | Mozilla/5.0 ...
2026-12-04T22:14:20Z | local-denied   | 203.0.113.9 | classnotes.space | /__local   | curl/8.23.0
```

`decoy-master` means someone still has the old master code. `decoy-account`
means someone has a real account password. `local-denied` means someone found
`/__local` and tried it from the internet.

## What died

| Thing | Status |
|---|---|
| `astra_gate` cookie (old name) | ignored, and cleared on every block page |
| Old master code `C5E6A47915` | accepted by the decoy, grants nothing |
| Any account password typed at the gate | accepted by the decoy, grants nothing |
| `/__entry` | still online, still answers 200, issues a dead cookie |
| `/h` typed cold | block page, same as before |
| Direct port 6742/6743 | children now bind `127.0.0.1` |
| Front on `0.0.0.0` | now defaults to `127.0.0.1` |

The kids who found a way in keep their method. It keeps saying `ok: true`. It
keeps setting a cookie called `astra_gate`. It just doesn't open anything, and
every attempt lands in the log with their address.

## Why a copied cookie doesn't travel

A ticket is `<id>.<hmac>` where the HMAC covers the ticket id and a hash of the
browser's User-Agent. It lives in a `Map` in the front process, not in a file.
So:

- copy the cookie into another browser → UA hash differs → rejected
- replay it tomorrow → 12-hour TTL → rejected
- restart the front → the per-boot secret changes → rejected
- `--revoke` → rejected immediately, no waiting for expiry

There is nothing on disk to steal. The only durable secret is the one that
mints tickets, and that one only answers on loopback.

## Deploy

```bash
git add -A && git commit -m "gate: local-only entry, signed tickets, dead old code" && git push origin main
ssh root@143.110.139.222
cd /opt/astra && git pull && pm2 restart astra
```

Then verify from your laptop:

```bash
curl -s -o /dev/null -w '%{http_code}\n' --max-time 3 http://143.110.139.222:6743/   # expect 000
curl -s -o /dev/null -w '%{http_code}\n' --max-time 3 http://143.110.139.222:6742/   # expect 000
curl -s -o /dev/null -w '%{http_code}\n' https://classnotes.space/launch              # expect 200, block page
curl -s -o /dev/null -w '%{http_code}\n' \
  -H 'Cookie: astra_gate=j7eAAHwtaUPxybMyHK7M6xlKN64zB8jsR35V-p45_-0' \
  https://classnotes.space/launch                                                     # expect 200, block page
```

And the tunnel:

```bash
ssh -L 6740:127.0.0.1:6740 root@143.110.139.222
# browser -> http://127.0.0.1:6740/__local
```

## One consequence, stated flat

After this deploys, nobody outside the box gets in until you mint them an
invite. That includes the students who were using it legitimately. If you want
them back, mint links; if you want the site dark for a while, do nothing.

## Files

- `front/gate.js` — tickets, invites, local-request test, decoy log
- `start.js` — routes `/__local`, `/__local/invite`, `/__local/status`,
  `/__local/revoke`, `/__i/:nonce`; decoy `/__entry`; children bound to loopback
- `mint-invite.js` — the CLI on the box
