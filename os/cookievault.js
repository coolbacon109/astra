// Keeps each person's website logins (the proxy's cookies) on the server, so they follow the account to any computer.
// They are encrypted on disk with a key kept in its own file, so the database file alone doesn't reveal them.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function vault(dataDir) {
  const file = path.join(dataDir, "cookie.key");
  let key;
  if (process.env.COOKIE_KEY) key = crypto.createHash("sha256").update(process.env.COOKIE_KEY).digest();
  else {
    try { key = Buffer.from(fs.readFileSync(file, "utf8").trim(), "hex"); } catch {}
    if (!key || key.length !== 32) { key = crypto.randomBytes(32); fs.writeFileSync(file, key.toString("hex"), { mode: 0o600 }); }
  }
  return {
    seal(value) {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv);
      const data = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
      return { iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
    },
    open(box) {
      try {
        const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"));
        d.setAuthTag(Buffer.from(box.tag, "base64"));
        return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, "base64")), d.final()]).toString("utf8"));
      } catch { return null; }
    },
  };
}
