// Real app icons: a colored, glossy rounded tile with the app's symbol on top.
// CSS paints the tile, so one icon costs one span and one small SVG.
import { h, icon } from "./util.js";

export const appIcon = (id, size) => h("span", { class: "aic aic-" + id, style: size ? `--s:${size}px` : null, "aria-hidden": "true" }, icon(id));
