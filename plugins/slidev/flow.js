// A PDF on paper: a part that's longer than its page goes on over the next
// ones, and `{page}` and `{total}` count pages.
//
// The part's text stays one block. It's laid out in a column as tall as a
// page's text, and each next column goes under the last one, with the margins
// between them: the browser breaks lines, rows and headings, and nothing of
// the note is copied. Under and over the text, each page has a sheet of its
// own: the page's background and decorations under it, the header, the footer
// and the logo over it. The whole is one element, as tall as its pages
// together, that printing may not split (`contain: size`), so it's cut exactly
// where the pages meet. That needs pages of whole px: `@page` gives them,
// since the size Slidev passes is rounded, a px a page.

import { fitPage } from "./fit.js";
import { layerHtml } from "./header-footer.js";

/** The most pages one part goes on over. */
export const PAGES_MAX = 1000;
const LAYERS = ":scope > :is(.mahfouz-header, .mahfouz-footer, .mahfouz-logo)";
const px = (v) => `${Math.round(v * 100) / 100}px`;

/** How many pages `height` px of stacked columns are: each is `page` tall with the gap to the next one, which the last has none of. */
export const pageCount = (height, gap, page) => Math.max(1, Math.round((height + gap) / page));

/** The page (from 0) whose text `top` to `bottom` runs past the end of, or -1. Both from the first column's top. */
export function cutPage(top, bottom, room, page, slack = 2) {
  let at = Math.max(0, Math.floor((top + slack) / page));
  // Raised above its line at a page's top, it starts in the gap before that page.
  if (top + slack > at * page + room) at++;
  return bottom > at * page + room + slack ? at : -1;
}

const layoutOf = (page) => [...page.children].find((e) => !e.matches(".mahfouz-anchor, .mahfouz-header, .mahfouz-footer, .mahfouz-logo") && (e.matches(".slidev-layout, .mf-image") || e.querySelector(".slidev-layout")));

/** Whether the first page's header, footer or logo isn't the next pages'. */
const bareFirst = (config) => !!(config.titleSlide || config.coverLogo || config.noCoverLogo);

/** The header, footer and logo a page after the first has, as slide-top.vue draws them. */
function laterLayers(doc, config) {
  const all = [];
  if (config.logo) {
    const logo = doc.createElement("img");
    logo.src = config.logo;
    logo.alt = "";
    logo.className = `mahfouz-logo mahfouz-logo--${config.logoPosition ?? "top-right"}`;
    all.push(logo);
  }
  for (const [name, cls] of [["header", "mahfouz-header"], ["footer", "mahfouz-footer"], ["headerBlocks", "mahfouz-header mahfouz-blocks"], ["footerBlocks", "mahfouz-footer mahfouz-blocks"]]) {
    const html = layerHtml(config, name, 2, 2);
    if (!html) continue;
    const band = doc.createElement("div");
    band.className = cls;
    band.innerHTML = html;
    all.push(band);
  }
  return all;
}

/** Every element of the note in `root` but forms, whose fields can stand in for any property of theirs (`<input name="style">`). */
const elements = (root) => root.querySelectorAll("*:not(form)");
/** What's drawn as one thing, and made smaller when it's taller than a page. */
const WHOLE = "svg, iframe, canvas, object, embed, .katex-display";
const INSIDE = "svg *, .katex-display *, .katex *";

/** Makes the text able to go on over pages `room` px tall: what scrolls shows all of it, and what can't be split fits one page. Returns what undoes it, and whether anything was made smaller. */
function loosen(layout, room, scale) {
  const view = layout.ownerDocument.defaultView;
  const height = (e) => e.getBoundingClientRect().height / scale;
  const edits = [];
  let smaller = false;
  const fit = (e, over = 0) => {
    const tall = height(e);
    const most = room - over;
    if (tall <= most) return;
    smaller = true;
    // One with a shape but no size of its own takes its container's width, whatever its zoom.
    edits.push([e, e.matches("svg[viewBox]") ? { "max-height": px(most) } : { zoom: String(Math.floor((most / tall) * 1000) / 1000) }]);
  };
  // What scrolls opens up, and so does all that's around it: it has to grow as much.
  const opened = new Set();
  for (const e of elements(layout)) {
    if (e.matches(`${INSIDE}, ${WHOLE}, img, video, textarea, select, input`) || e.scrollHeight <= e.clientHeight + 1 || e.clientHeight === 0) continue;
    if (!/auto|scroll/.test(view.getComputedStyle(e).overflowY)) continue;
    for (let at = e; at !== layout && !opened.has(at); at = at.parentNode) opened.add(at);
  }
  for (const e of elements(layout)) {
    if (e.matches(INSIDE)) continue;
    // A heading stays with what's under it, so that leaves it room.
    const before = e.previousElementSibling;
    const over = before instanceof view.HTMLHeadingElement ? Math.min(room / 3, height(before) + 48) : 0;
    for (const svg of e.shadowRoot?.querySelectorAll("svg") ?? []) {
      if (height(svg) > room - over) smaller = true;
      edits.push([svg, { "max-height": px(room - over), display: "block" }]);
    }
    if (e.matches(WHOLE)) {
      const cell = e.closest("td, th");
      const around = cell ? ["paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"].reduce((n, k) => n + (parseFloat(view.getComputedStyle(cell)[k]) || 0), 0) : 0;
      fit(e, over + around);
      continue;
    }
    if (e.matches("img, video, textarea, select, input")) continue;
    const { overflowX, overflowY, display, minWidth, minHeight } = view.getComputedStyle(e);
    const edit = {};
    if (/^inline-/.test(display) && (height(e) > room || opened.has(e))) Object.assign(edit, { display: display === "inline-block" ? "flow-root" : display.slice(7), width: "fit-content" });
    const hides = !/^(visible|clip)$/.test(overflowY) || !/^(visible|clip)$/.test(overflowX);
    // One that only hides moves to the next page whole, unless it's a good part of one:
    // then `clip`, which looks the same and can be split.
    if (opened.has(e)) Object.assign(edit, { "aspect-ratio": "auto", "max-height": "none", "min-height": px(Math.min(room, height(e))), height: "auto" }, hides && { overflow: "visible" });
    else if (hides && height(e) > room / 3) edit.overflow = "clip";
    if (edit.overflow) {
      // Neither holds a box's floats in, or lets a flex item be smaller than what's in it.
      if (display === "block") edit.display = "flow-root";
      if (minWidth === "auto") edit["min-width"] = "0";
      if (minHeight === "auto" && !edit["min-height"]) edit["min-height"] = "0";
    }
    if (Object.keys(edit).length > 0) edits.push([e, edit]);
  }
  // All read before any is changed: each change would lay the document out again.
  const was = edits.map(([e]) => [e, e.getAttribute("style")]);
  for (const [e, edit] of edits) for (const [k, v] of Object.entries(edit)) e.style.setProperty(k, v, "important");
  return { smaller, undo: () => was.forEach(([e, style]) => (style === null ? e.removeAttribute("style") : e.setAttribute("style", style))) };
}

/** Puts the layout in the column, between `top` and `bottom` px of the page's ends. */
function toColumn(page, layout, { top, right, bottom, left }) {
  const H = page.clientHeight;
  const room = H - top - bottom;
  const flow = page.ownerDocument.createElement("div");
  flow.className = "mf-flow";
  Object.assign(flow.style, { top: px(top), left: px(left), width: px(page.clientWidth - left - right), columnHeight: px(room), rowGap: px(H - room) });
  flow.style.setProperty("--mf-room", px(room));
  layout.style.clipPath = "";
  layout.replaceWith(flow);
  flow.append(layout);
  page.dataset.mfFlow = "";
  let loose = null;
  const undo = () => {
    loose?.undo();
    flow.replaceWith(layout);
    delete page.dataset.mfFlow;
  };
  try {
    loose = loosen(layout, room, flow.getBoundingClientRect().width / flow.offsetWidth || 1);
  } catch (err) {
    undo();
    throw err;
  }
  return { flow, room, pages: pageCount(flow.offsetHeight, H - room, H), smaller: loose.smaller, undo };
}

/** Seen without any text in it. */
const SEEN = `img, video, audio, input, textarea, select, button, progress, meter, hr, .mermaid, ${WHOLE}`;
const painted = (style) =>
  style.backgroundImage !== "none" ||
  !/^rgba\(.*, 0\)$|^transparent$/.test(style.backgroundColor) ||
  style.boxShadow !== "none" ||
  ["Top", "Right", "Bottom", "Left"].some((s) => parseFloat(style[`border${s}Width`]) > 0);

/** What's on the column's pages (from 0): the `last` with anything to see, and those where something that couldn't be split was `lost` past the end, which is clipped there so it isn't drawn over the next page's text. */
function readColumn({ flow, room }, H) {
  const box = flow.getBoundingClientRect();
  const scale = box.width / flow.offsetWidth || 1;
  const doc = flow.ownerDocument;
  const view = doc.defaultView;
  const at = (y) => (y - box.top) / scale;
  const lost = new Set();
  const clips = [];
  // A turned or scaled element isn't where it was laid out.
  const moved = new Set();
  // What a box crops on purpose isn't lost.
  const cropped = new Set();
  let end = 0;
  for (const e of elements(flow)) {
    if (moved.has(e.parentNode)) {
      moved.add(e);
      continue;
    }
    if (e.matches(INSIDE)) continue;
    const style = view.getComputedStyle(e);
    if (style.transform !== "none" || style.scale !== "none" || style.rotate !== "none" || style.translate !== "none") moved.add(e);
    const rects = [...e.getClientRects()].filter((r) => r.height > 0);
    const marked = (p) => {
      const s = view.getComputedStyle(e, p);
      return !/^(none|normal)$/.test(s.content) && (s.content !== '""' || painted(s));
    };
    if (e.matches(SEEN) || e.shadowRoot || painted(style) || (style.display === "list-item" && style.listStyleType !== "none") || marked("::before") || marked("::after")) end = Math.max(end, ...rects.map((r) => at(r.bottom)));
    if (cropped.has(e.parentNode) || style.overflowY !== "visible") cropped.add(e);
    if (moved.has(e) || cropped.has(e.parentNode) || style.display === "inline" || e.matches(".slidev-layout, .mf-image")) continue;
    for (const r of rects) {
      const page = cutPage(at(r.top), at(r.bottom), room, H);
      if (page < 0) continue;
      lost.add(page);
      if (rects.length === 1) clips.push([e, at(r.bottom) - (page * H + room)]);
    }
  }
  const texts = doc.createTreeWalker(flow, 4 /* text */);
  const range = doc.createRange();
  for (let t = texts.nextNode(); t; t = texts.nextNode()) {
    if (!t.data.trim()) continue;
    range.selectNodeContents(t);
    const r = range.getBoundingClientRect();
    if (r.height > 0) end = Math.max(end, at(r.bottom));
  }
  for (const [e, past] of clips) e.style.clipPath = `inset(-9999px -9999px ${px(past)} -9999px)`;
  return { lost, last: moved.size > 0 ? Infinity : Math.max(0, Math.floor((end - 1) / H)) };
}

/** Resolves once the pictures in `all` are in, or after a while. */
const pictures = (all) =>
  Promise.race([
    Promise.all(all.flatMap((e) => [e, ...e.querySelectorAll("img")]).filter((e) => e.matches("img")).map((e) => e.decode().catch(() => {}))),
    new Promise((r) => setTimeout(r, 5000)),
  ]);

/** An empty copy of the page: its own backgrounds and decorations, none of its text. */
function sheetOf(page, layout, kind) {
  const sheet = page.cloneNode(false);
  sheet.removeAttribute("id");
  delete sheet.dataset.mfFlow;
  sheet.dataset.mfSheet = kind;
  if (kind === "under") {
    const shell = layout.cloneNode(false);
    const inner = layout.matches(".slidev-layout") ? null : layout.querySelector(".slidev-layout");
    if (inner) shell.append(inner.cloneNode(false));
    sheet.append(shell);
  }
  return sheet;
}

/** Fits a paper page, over as many pages as its text needs, and returns them: `{ layers, cut }` each, the element its header and footer are in and what was cut off. */
export async function flowPage(page, config, first) {
  const doc = page.ownerDocument;
  const css = (e, k) => parseFloat(doc.defaultView.getComputedStyle(e)[k]) || 0;
  const cut = fitPage(page, config.margins);
  const layout = layoutOf(page);
  const bands = cut.filter((c) => c !== "text");
  const alone = [{ layers: page, cut: bands }];
  if (!layout || !(cut.includes("text") || layout.scrollHeight > layout.clientHeight + 2)) return alone;

  const H = page.clientHeight;
  // Each page draws the layout's own border, so the text stays inside it.
  const sides = () => Object.fromEntries(["Top", "Right", "Bottom", "Left"].map((s) => [s.toLowerCase(), css(page, `padding${s}`) + css(layout, `border${s}Width`)]));
  const layers = () => [...page.querySelectorAll(LAYERS)];
  const copies = (all) => all.map((e) => e.cloneNode(true));
  const swap = (next) => {
    for (const e of layers()) e.remove();
    page.append(...next);
  };
  const own = layers();
  let room = sides();
  const firstLayers = copies(own);
  const firstPadding = page.style.padding;
  let column = null;
  try {
    column = toColumn(page, layout, room);
    if (column.pages === 1 && !column.smaller && !cut.includes("text")) {
      column.undo();
      return alone;
    }

    let nextLayers = firstLayers;
    let nextPadding = firstPadding;
    let nextBands = bands;
    if (first && column.pages > 1 && bareFirst(config)) {
      // The pages after the first have more on them: one height serves them all.
      column.undo();
      column = null;
      const later = laterLayers(doc, config);
      swap(later);
      await pictures(later);
      nextBands = fitPage(page, config.margins).filter((c) => c !== "text");
      nextLayers = copies(later);
      nextPadding = page.style.padding;
      const more = sides();
      room = { ...room, top: Math.max(room.top, more.top), bottom: Math.max(room.bottom, more.bottom) };
      column = toColumn(page, layout, room);
    }

    const { lost, last } = readColumn(column, H);
    // Blank lines at the end don't make a page.
    const needed = Math.min(column.pages, last + 1);
    const count = Math.min(needed, PAGES_MAX);
    if (needed > count) lost.add(count - 1);

    const box = page.closest(".print-slide-container") ?? page.parentElement;
    const step = box.clientHeight;
    const inFront = Number(doc.defaultView.getComputedStyle(page, "::after").zIndex) >= 0;
    const under = [];
    const over = [];
    const pages = [];
    for (let i = 0; i < count; i++) {
      const place = { top: px(i * step), bottom: "auto", height: px(H), padding: i === 0 ? firstPadding : nextPadding };
      for (const [kind, list] of [["under", under], ["over", over]]) {
        const sheet = sheetOf(page, layout, kind);
        Object.assign(sheet.style, place);
        if (inFront) sheet.dataset.mfFront = "";
        list.push(sheet);
      }
      over[i].append(...copies(i === 0 ? firstLayers : nextLayers));
      pages.push({ layers: over[i], cut: [...(i === 0 ? bands : nextBands), ...(lost.has(i) ? ["text"] : [])] });
    }
    // Zoomed or not, Slidev scales a page, and a scale is a layer too (slide-top.vue).
    if (doc.defaultView.getComputedStyle(page).scale === "1") page.style.scale = "none";
    for (const e of layers()) e.style.display = "none";
    Object.assign(box.style, { height: px(count * step), contain: "size layout paint" });
    page.before(...under);
    page.after(...over);
    return pages;
  } catch (err) {
    // This part is cut as a slide is; the rest of the file isn't touched by it.
    console.error("laying out a long part failed", err);
    column?.undo();
    swap(own);
    return [{ layers: page, cut: fitPage(page, config.margins) }];
  }
}

/** Writes each page's number in its header and footer, and adds to `cut` one that no longer fits. */
export function numberPages(pages, config) {
  const bands = [];
  pages.forEach(({ layers, cut }, i) => {
    for (const side of ["header", "footer"]) {
      for (const [name, blocks] of [[side, false], [`${side}Blocks`, true]]) {
        const band = layers.querySelector(`:scope > .mahfouz-${side}${blocks ? ".mahfouz-blocks" : ":not(.mahfouz-blocks)"}`);
        // Written again only for a number in it: a picture in it would load again too.
        const html = band && /\{(page|total)\}/i.test(config[name]) && layerHtml(config, name, i + 1, pages.length);
        if (!html) continue;
        band.innerHTML = html;
        if (blocks) bands.push({ band, side, cut });
      }
    }
  });
  // Measured once they're all written: each one would lay the document out again.
  for (const { band, side, cut } of bands) if (!cut.includes(side) && band.scrollHeight > band.clientHeight + 1) cut.push(side);
}

/** Fits every part of the print view on paper. Returns what was cut off, by page (from 1). */
export async function flowPages(doc, config) {
  const parts = [...doc.querySelectorAll(".slidev-page")];
  if (parts.length === 0) return [];
  const box = parts[0].closest(".print-slide-container") ?? parts[0];
  const size = doc.createElement("style");
  size.textContent = `@page { size: ${box.clientWidth}px ${box.clientHeight}px; margin: 0; }`;
  doc.head.append(size);
  const pages = [];
  for (const [i, part] of parts.entries()) pages.push(...(await flowPage(part, config, i === 0)));
  numberPages(pages, config);
  await pictures(pages.flatMap((p) => [...p.layers.querySelectorAll(LAYERS)]));
  return pages.flatMap(({ cut }, i) => (cut.length > 0 ? [{ page: i + 1, what: cut }] : []));
}
