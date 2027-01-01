// Room for the header and footer on a slide or a page, and what still didn't
// fit. Each takes up to a third of the page, the two together up to half; the
// slide's text starts below the one and ends above the other. What's past
// that is cut off, and an export says so (global-top.vue).
//
// On paper (`margins`, in px) the header and footer sit in the margins, as
// in a Word file, and push the text only when they're taller than those.
// Safe to run again on the same page: it starts by undoing what it did.

export const BAND_MAX = 1 / 3;
export const BANDS_MAX = 1 / 2;
/** A slide's band is this far from its edge, and as far from the text as BAND_GAP. */
const EDGE = 14;
const BAND_GAP = 8;
/** What a layout keeps clear at its top and bottom by itself (Slidev's `py-10`). */
const LAYOUT_PAD = 40;
const TEXT = "p, li, h1, h2, h3, h4, h5, h6, table, pre, blockquote, details, svg, video, img:not([data-mf-pane])";

/** Whether this is `slidev export`'s print view. */
export const printing = () => typeof location !== "undefined" && /[?&]print=/.test(location.href);

const READY_CAP_MS = 15000;
/** Resolves once every slide in the print view has rendered, or at the cap; with `diagrams`, its diagrams too. */
export async function slidesReady(doc, capMs = READY_CAP_MS, diagrams = false) {
  const waiting = () =>
    doc.querySelector(".slidev-slide-loading:not(.mahfouz-assets-pending)") !== null ||
    [...doc.querySelectorAll(".slidev-page:not([data-mf-sheet])")].some((p) => !p.querySelector(".slidev-layout")) ||
    (diagrams && [...doc.querySelectorAll(".slidev-page .mermaid")].some((e) => e.shadowRoot && !e.shadowRoot.querySelector("svg")));
  for (const until = Date.now() + capMs; Date.now() < until && waiting(); ) await new Promise((r) => setTimeout(r, 30));
}

/** Waits until the document's styles have stopped coming in for `quietMs`, or after a while: UnoCSS sends the classes a slide uses (`grid-cols-2`) a moment after the slide, and text measured before that is in other places. */
export async function stylesSettled(doc, quietMs = 500, capMs = 5000) {
  const size = () => [...doc.querySelectorAll("style")].reduce((n, s) => n + s.textContent.length, doc.styleSheets.length);
  let was = size();
  let since = Date.now();
  for (const until = since + capMs; Date.now() < until && Date.now() - since < quietMs; ) {
    await new Promise((r) => setTimeout(r, 50));
    const now = size();
    if (now === was) continue;
    was = now;
    since = Date.now();
  }
}

/** The two bands' heights on a page `page` tall, given what each needs. */
export function bandHeights(head, foot, page) {
  const h = Math.min(head, page * BAND_MAX);
  const f = Math.min(foot, page * BAND_MAX);
  const over = h + f - page * BANDS_MAX;
  if (over <= 0) return { head: h, foot: f };
  // The taller gives first, down to a quarter each.
  const even = (page * BANDS_MAX) / 2;
  if (h <= even) return { head: h, foot: page * BANDS_MAX - h };
  if (f <= even) return { head: page * BANDS_MAX - f, foot: f };
  return { head: even, foot: even };
}

/** Where a picture beside the text starts, from its layout's edge on the logo's
 * side: in line with the text, or past the logo (`end` px from the page's
 * edge) when that reaches further. `pushed` is what a band moved the layout by. */
export const pictureInset = (end, pushed) => Math.max(LAYOUT_PAD, end + BAND_GAP - pushed);

const px = (v) => `${Math.round(v * 100) / 100}px`;

/** Fits `page` (a `.slidev-page`) and returns what was cut off: "header", "footer", "text". */
export function fitPage(page, margins) {
  const H = page.clientHeight; // In layout px: a print view and Present both scale it.
  const child = (cls) => page.querySelector(`:scope > .${cls}`);
  const bands = { header: child("mahfouz-header"), footer: child("mahfouz-footer") };
  const logo = child("mahfouz-logo");
  const layout = [...page.children].find((e) => !e.matches(".mahfouz-header, .mahfouz-footer, .mahfouz-logo") && (e.matches(".slidev-layout, .mf-image") || e.querySelector(".slidev-layout")));
  const blocks = (b) => b?.classList.contains("mahfouz-blocks");

  page.style.padding = "";
  if (layout) layout.style.clipPath = "";
  if (margins) page.dataset.paper = "";
  const edge = { header: margins ? margins.top / 2 : EDGE, footer: margins ? margins.bottom / 2 : EDGE };

  const logoRight = logo?.className.includes("-right") ?? false;
  const logoAt = logo?.className.includes("--top") ? "header" : "footer";
  if (logo && margins) {
    logo.style[logoRight ? "right" : "left"] = px(logoRight ? margins.right : margins.left);
    logo.style[logoAt === "header" ? "top" : "bottom"] = px(edge[logoAt]);
  }
  const need = { header: 0, footer: 0 };
  for (const [name, b] of Object.entries(bands)) {
    if (!b) continue;
    if (margins) Object.assign(b.style, { left: px(margins.left), right: px(margins.right), [name === "header" ? "top" : "bottom"]: px(edge[name]) });
    // An older app's single line keeps its place on a slide, clear of a logo by itself.
    if (!blocks(b)) {
      if (margins) need[name] = b.offsetHeight + edge[name];
      continue;
    }
    // The logo shares the band's row, so the band's text stops before it.
    const beside = logo && logoAt === name ? px(logo.offsetWidth + 16) : "";
    b.style.paddingLeft = logoRight ? "" : beside;
    b.style.paddingRight = logoRight ? beside : "";
    b.style.maxHeight = "none";
    need[name] = b.scrollHeight + edge[name];
  }

  // On paper the logo is part of the header, as in a Word file: the text starts below it too.
  if (logo && margins) need[logoAt] = Math.max(need[logoAt], logo.offsetHeight + edge[logoAt]);

  const { head, foot } = bandHeights(need.header, need.footer, H);
  const cut = [];
  for (const [name, b] of Object.entries(bands)) {
    if (!blocks(b)) continue;
    b.style.maxHeight = px((name === "header" ? head : foot) - edge[name]);
    if (b.scrollHeight > b.clientHeight + 1) cut.push(name);
  }

  // Where the text may be, from the page's top and bottom.
  const room = (band, margin) => Math.max(margin, band > 0 ? band + BAND_GAP : 0);
  if (margins) page.style.padding = [room(head, margins.top), margins.right, room(foot, margins.bottom), margins.left].map(px).join(" ");
  else {
    const push = (band) => Math.max(0, band > 0 ? band + BAND_GAP - LAYOUT_PAD : 0);
    // A logo at the top left is where a title starts, so the slide starts below it too.
    const top = Math.max(push(head), logo && !logoRight && logoAt === "header" ? push(logo.offsetTop + logo.offsetHeight) : 0);
    page.style.paddingTop = top ? px(top) : "";
    page.style.paddingBottom = push(foot) ? px(push(foot)) : "";
    // A picture on the logo's side stays clear of it too.
    if (layout?.matches(".mf-image")) {
      const under = logo && layout.matches(logoRight ? ".mf-image--right" : ".mf-image--left");
      const from = logo && (logoAt === "header" ? logo.offsetTop : H - logo.offsetTop - logo.offsetHeight) + logo.offsetHeight;
      for (const [name, side, band] of [["header", "top", head], ["footer", "bottom", foot]]) {
        if (under && logoAt === name) layout.style.setProperty(`--mf-pane-${side}`, px(pictureInset(from, side === "top" ? top : push(band))));
        else layout.style.removeProperty(`--mf-pane-${side}`);
      }
    }
  }
  if (!layout) return cut;

  const box = page.getBoundingClientRect();
  const scale = box.height / H || 1;
  const floor = box.top + (H - (margins ? room(foot, margins.bottom) : foot)) * scale;
  let end = 0;
  for (const e of layout.querySelectorAll(TEXT)) end = Math.max(end, e.getBoundingClientRect().bottom);
  if (end > floor + 1.5 * scale) {
    cut.push("text");
    // Cut above the footer, or it would run through it.
    layout.style.clipPath = `inset(-9999px -9999px ${px((layout.getBoundingClientRect().bottom - floor) / scale)} -9999px)`;
  }
  return cut;
}
