// A plain calculator. It works through each step as you press keys, like a pocket one.
import { h } from "./util.js";

const KEYS = ["c", "±", "%", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "0", ".", "⌫", "="];
const SHOW = (n) => (Number.isFinite(n) ? String(+n.toPrecision(12)) : "error");

export function calculator(body) {
  let cur = "0", acc = null, op = null, fresh = true;
  const out = h("div", { class: "cl-out", "aria-live": "polite" }, "0");
  const trail = h("small", { class: "cl-trail" }, "");
  const run = (a, b, o) => (o === "+" ? a + b : o === "−" ? a - b : o === "×" ? a * b : o === "÷" ? (b === 0 ? NaN : a / b) : b);
  const draw = () => {
    out.textContent = cur.length > 14 && !isNaN(+cur) ? SHOW(+cur) : cur;
    out.style.fontSize = out.textContent.length > 11 ? "28px" : out.textContent.length > 8 ? "38px" : "";
    trail.textContent = acc !== null && op ? `${SHOW(acc)} ${op}` : "";
  };
  function press(k) {
    if (cur === "error" && k !== "c") return;
    if (/^\d$/.test(k)) { cur = fresh || cur === "0" ? k : cur.length < 15 ? cur + k : cur; fresh = false; }
    else if (k === ".") { if (fresh) { cur = "0."; fresh = false; } else if (!cur.includes(".")) cur += "."; }
    else if (k === "c") { cur = "0"; acc = null; op = null; fresh = true; }
    else if (k === "⌫") { cur = fresh || cur.length <= 1 || cur === "error" ? "0" : cur.slice(0, -1); if (cur === "-") cur = "0"; }
    else if (k === "±") { if (cur !== "0") cur = cur.startsWith("-") ? cur.slice(1) : "-" + cur; }
    else if (k === "%") { cur = SHOW(+cur / 100); fresh = true; }
    else if (k === "=") { if (op && acc !== null) { cur = SHOW(run(acc, +cur, op)); acc = null; op = null; fresh = true; } }
    else { // + − × ÷
      if (op && acc !== null && !fresh) { acc = run(acc, +cur, op); cur = SHOW(acc); } else acc = +cur;
      op = k; fresh = true;
      if (!Number.isFinite(acc)) { cur = "error"; acc = null; op = null; }
    }
    draw();
  }
  const MAP = { "*": "×", "/": "÷", "-": "−", Enter: "=", Backspace: "⌫", Escape: "c", Delete: "c", ",": "." };
  const root = h("div", { class: "calc", tabindex: "0", "aria-label": "Calculator",
    onkeydown: (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = MAP[e.key] || e.key;
      if (KEYS.includes(k)) { e.preventDefault(); press(k); }
    } },
  h("div", { class: "cl-screen" }, trail, out),
  h("div", { class: "cl-keys" }, KEYS.map((k) => h("button", { class: "cl-k" + (/[÷×−+=]/.test(k) ? " op" : /[c±%⌫]/.test(k) ? " fn" : "") + (k === "0" ? " zero" : ""), onclick: () => { press(k); root.focus(); }, "aria-label": k === "c" ? "clear" : k === "⌫" ? "backspace" : k }, k))));
  body.append(root);
  setTimeout(() => root.focus(), 50);
  return {};
}
