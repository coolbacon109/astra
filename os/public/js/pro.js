// The Pro page: what each plan includes, how much of today's limit is used, and how to upgrade.
// No card details are ever typed here. Payment happens on the payment link the person running the server sets up.
import { h, api, icon } from "./util.js";

const ROWS = [
  ["Assistant messages", "200 a day", "Unlimited"],
  ["Ads", "None", "None"],
  ["Early access to new features", "", "Yes"],
  ["Web proxy, Music, Games, Notes", "Yes", "Yes"],
];

export function pro(body, session) {
  const root = h("div", { class: "pro" });
  const mark = (v) => v === "Yes" ? h("span", { class: "pro-yes", "aria-label": "Included" }, icon("check")) : v ? h("span", {}, v) : h("span", { class: "muted", "aria-label": "Not included" }, "Not included");
  async function draw() {
    let u = null;
    try { u = await api("usage"); } catch {}
    const isPro = u?.plan === "pro";
    const pct = !u || isPro ? 0 : Math.min(100, Math.round((u.used / u.limit) * 100));
    const buy = h("button", { type: "button", class: "pro-buy", disabled: isPro,
      onclick: () => { if (u?.payUrl) window.open(u.payUrl, "_blank", "noopener,noreferrer"); } }, isPro ? "You have Pro" : u?.payUrl ? `Get Pro, ${u.price}` : "Payments aren't set up yet");
    root.replaceChildren(...[
      h("div", { class: "pro-hero" },
        h("span", { class: "pro-badge" }, icon("pro")),
        h("h2", {}, "AstraOS Pro"),
        h("p", { class: "muted" }, "Ask the Assistant as much as you want, with early access to what's next.")),
      h("div", { class: "pro-price" }, h("b", {}, u?.price || "$5 a month"), h("small", { class: "muted" }, "Cancel any time. No ads on any plan.")),
      h("div", { class: "pro-table", role: "table" },
        h("div", { class: "pro-row head", role: "row" }, h("span", {}), h("span", {}, "Free"), h("span", { class: "on" }, "Pro")),
        ...ROWS.map(([name, free, p]) => h("div", { class: "pro-row", role: "row" }, h("span", {}, name), mark(free), h("span", { class: "on" }, mark(p))))),
      u && !isPro ? h("div", { class: "pro-use" }, h("div", { class: "ai-bar" + (pct >= 90 ? " hot" : "") }, h("i", { style: `width:${Math.max(2, pct)}%` })),
        h("small", { class: "muted" }, `${u.used} of ${u.limit} messages used today, ${u.remaining} left. They come back at midnight.`)) : null,
      buy,
      !isPro ? h("small", { class: "muted pro-note" }, u?.payUrl
        ? "You pay on the payment page. Once it goes through, the person running AstraOS switches your account to Pro, and this page updates."
        : "The person running AstraOS hasn't added a payment link yet. Ask them to upgrade your account.") : null,
      session.user?.admin ? h("small", { class: "muted pro-note" }, "Admin: set PAYMENT_URL in .env to a payment link from your payment provider (it must start with https://). Switch people to Pro in Settings.") : null].filter(Boolean));
  }
  draw();
  body.append(root);
  return {};
}
