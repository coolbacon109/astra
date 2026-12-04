import { h, api, avatar } from "./util.js";
import { session } from "./apps.js";
import { topId } from "./wm.js";
import { burst } from "./ui.js";

let source, channels = [], members = [], current = "general", view = null;
const unread = {};
const typing = new Map(); // user -> { channel, until }
const watching = (id) => view && current === id && topId() === "chat" && !document.hidden;
const time = (at) => new Date(at).toLocaleString([], new Date(at).toDateString() === new Date().toDateString()
  ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function badge() { chat.onBadge(Object.values(unread).reduce((a, b) => a + b, 0)); }
function drawChannels() {
  if (!view) return;
  view.channels.replaceChildren(h("h4", {}, "Channels"), ...channels.map((c) =>
    h("button", { class: "chan" + (c.id === current ? " on" : ""), onclick: () => select(c.id) }, "#", h("span", {}, c.name), unread[c.id] ? h("em", {}, String(unread[c.id])) : null)),
    ...(session.user.admin ? [h("input", { class: "field", style: "width:100%;margin-top:8px", placeholder: "+ new channel", "aria-label": "New channel name", maxlength: "24",
      onkeydown: async (e) => {
        if (e.key !== "Enter") return;
        const input = e.target;
        try { const { channel } = await api("channels", { name: input.value }); input.value = ""; select(channel.id); }
        catch (ex) { view && (view.status.textContent = ex.message); }
      } })] : []));
}
function drawMembers() {
  if (!view) return;
  const sorted = [...members].sort((a, b) => b.online - a.online || a.name.localeCompare(b.name));
  view.members.replaceChildren(h("h4", {}, `Online: ${members.filter((m) => m.online).length}`),
    ...sorted.map((m) => h("div", { class: "member" + (m.online ? "" : " off") }, avatar(m.name), h("span", {}, m.name + (m.admin ? " (admin)" : "")))));
}
function drawTyping() {
  if (!view) return;
  const who = [...typing].filter(([, t]) => t.channel === current && t.until > Date.now()).map(([u]) => u);
  view.status.replaceChildren(...(who.length ? [h("span", { class: "dots" }, h("i"), h("i"), h("i")), `${who.slice(0, 3).join(", ")} ${who.length > 1 ? "are" : "is"} typing`] : []));
}
function append(msg, fresh) {
  const last = view.log.lastElementChild;
  const first = !last || last.dataset.user !== msg.user || msg.at - last.dataset.at > 300000;
  const row = h("div", { class: "msg" + (first ? " first" : "") + (fresh ? " new" : "") });
  Object.assign(row.dataset, { id: msg.id, user: msg.user, at: msg.at });
  if (first) row.append(avatar(msg.user), h("header", {}, msg.user, h("small", {}, time(msg.at))));
  row.append(h("p", {}, msg.text));
  if (msg.user === session.user.name || session.user.admin)
    row.append(h("button", { class: "del", onclick: () => api("messages", { channel: msg.channel, id: msg.id }, "DELETE").catch(() => {}) }, "Delete"));
  view.log.querySelector(".empty")?.remove();
  const day = new Date(msg.at).toDateString(), prev = view.log.querySelector(".msg:last-of-type");
  if (!prev || new Date(+prev.dataset.at).toDateString() !== day) {
    view.log.append(h("div", { class: "day" }, day === new Date().toDateString() ? "Today" : new Date(msg.at).toLocaleDateString([], { month: "long", day: "numeric" })));
    if (!first) row.prepend(avatar(msg.user), h("header", {}, msg.user, h("small", {}, time(msg.at))));
    row.classList.add("first");
  }
  if (/^\p{Extended_Pictographic}(\uFE0F)?$/u.test(msg.text)) row.classList.add("jumbo");
  view.log.append(row);
}
let loadRun = 0;
async function select(id) {
  current = id;
  delete unread[id];
  badge();
  drawChannels();
  if (!view) return;
  const c = channels.find((x) => x.id === id);
  view.title.replaceChildren("# " + (c?.name || ""), h("small", {}, c?.topic || ""));
  view.input.placeholder = `Message #${c?.name || ""}`;
  const run = ++loadRun;
  try {
    const { messages } = await api("messages?channel=" + encodeURIComponent(id));
    if (run !== loadRun || !view) return;
    view.log.replaceChildren();
    for (const m of messages) append(m);
    if (!messages.length) view.log.append(h("p", { class: "muted empty" }, "Quiet in here. Say the first thing."));
    view.log.scrollTop = view.log.scrollHeight;
    drawTyping();
  } catch (ex) { if (view) view.status.textContent = ex.message; }
}
async function loadChannels() {
  try { channels = (await api("channels")).channels; } catch { return; }
  drawChannels();
  if (view) select(current);
}

export const chat = {
  onBadge() {},
  onNotify() {},
  start() {
    source = new EventSource("/api/events");
    const on = (type, fn) => source.addEventListener(type, (e) => fn(JSON.parse(e.data)));
    source.onopen = loadChannels; // also catches up after a reconnect
    source.onerror = () => api("me").catch((e) => { if (e.status === 401) location.reload(); });
    on("presence", (list) => { members = list; drawMembers(); });
    on("channel", (c) => { if (!channels.some((x) => x.id === c.id)) channels.push(c); drawChannels(); });
    on("message", (m) => {
      typing.delete(m.user);
      if (view && m.channel === current && !view.log.querySelector(`[data-id="${m.id}"]`)) {
        const stick = view.log.scrollHeight - view.log.scrollTop - view.log.clientHeight < 80;
        append(m, true);
        if (stick || m.user === session.user.name) view.log.scrollTop = view.log.scrollHeight;
        drawTyping();
      }
      if (m.user !== session.user.name && !watching(m.channel)) {
        unread[m.channel] = (unread[m.channel] || 0) + 1;
        badge();
        drawChannels();
        const c = channels.find((x) => x.id === m.channel);
        if (c) chat.onNotify(m, c);
      }
    });
    on("delete", ({ channel, id }) => {
      if (!view || channel !== current) return;
      view.log.querySelector(`[data-id="${Number(id)}"]`)?.remove();
      select(current); // regroup names and avatars
    });
    on("typing", ({ channel, user }) => {
      if (user === session.user.name) return;
      typing.set(user, { channel, until: Date.now() + 3000 });
      drawTyping();
      setTimeout(drawTyping, 3100);
    });
  },
  stop() { source?.close(); },
  // Opening or focusing the chat window clears the current channel's badge.
  seen() { if (watching(current) && unread[current]) { delete unread[current]; badge(); drawChannels(); } },
  mount(body, channelId) {
    let lastTyping = 0;
    const input = h("textarea", { class: "field", maxlength: "2000", "aria-label": "Message" });
    const send = async () => {
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      try { await api("messages", { channel: current, text }); }
      catch (ex) { if (!input.value) input.value = text; view && (view.status.textContent = ex.message); }
    };
    input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
    input.oninput = () => {
      if (input.value && Date.now() - lastTyping > 2000) { lastTyping = Date.now(); api("typing", { channel: current }).catch(() => {}); }
    };
    view = { channels: h("nav", { class: "side" }), members: h("aside", { class: "side members" }), title: h("div", { class: "room-hd" }),
      log: h("div", { class: "log", "aria-live": "polite" }), status: h("div", { class: "typing" }), input };
    body.append(h("div", { class: "chat" }, view.channels,
      h("div", { class: "room" }, view.title, view.log, view.status, h("div", { class: "compose" }, input, h("button", { class: "btn", onclick: send }, "Send"))),
      view.members));
    drawChannels();
    drawMembers();
    select(channelId || current);
    return { open: select, close: () => (view = null) };
  },
};
