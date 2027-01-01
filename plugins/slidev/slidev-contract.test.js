// Run with `npm test` (node --test) from the repo root. The facts about
// Slidev that the layer components and the sidecar rely on (sidecar.js,
// "Facts this relies on"), checked against the installed @slidev/client
// and @slidev/cli, so a Slidev upgrade that breaks one fails here instead of
// in a user's export. The CLI's dist files are hashed (`serve-<hash>.mjs`),
// so they're found by prefix. Skipped without the plugin's npm install;
// CI has it, and fails instead.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import zlib from "node:zlib";
import { DECK_LINKS_FILE, writeDeckLinks } from "./deck-links.js";
import { cliEntry, methods, slidevExportFormat, stubContent } from "./sidecar.js";

const require = createRequire(import.meta.url);
let client = null;
let cli = null;
let parser = null;
try {
  client = path.dirname(require.resolve("@slidev/client/package.json"));
  cli = path.dirname(require.resolve("@slidev/cli/package.json"));
  parser = path.dirname(require.resolve("@slidev/parser/package.json"));
} catch (err) {
  if (process.env.CI) throw err;
}
const withSlidev = {
  skip: client && cli && parser ? false : "@slidev/client, @slidev/cli or @slidev/parser isn't installed (npm ci in plugins/slidev)",
};

/** The CLI's dist chunk named `<prefix>-<hash>.mjs`. */
function dist(prefix) {
  const dir = path.join(cli, "dist");
  const names = fs.readdirSync(dir).filter((f) => new RegExp(`^${prefix}-[\\w-]+\\.mjs$`).test(f));
  assert.equal(names.length, 1, `one ${prefix}-*.mjs in @slidev/cli/dist, found ${names.join(", ") || "none"}`);
  return fs.readFileSync(path.join(dir, names[0]), "utf8");
}
const read = (...p) => fs.readFileSync(path.join(...p), "utf8");

test("SlideTop renders inside the element carrying getSlideClass, whose first class is slidev-page", withSlidev, () => {
  const wrapper = read(client, "internals", "SlideWrapper.vue");
  const template = /<template>([\s\S]*)<\/template>/.exec(wrapper)[1];
  const open = /<div\b([^>]*)>/.exec(template);
  assert.ok(open, "the wrapper's root is a div");
  assert.match(open[1], /:class="getSlideClass\(/);
  const body = template.slice(open.index + open[0].length, template.lastIndexOf("</div>"));
  assert.match(body, /<SlideTop\s*\/>/, "SlideTop is a direct child of the page element");
  assert.doesNotMatch(body, /<div\b/, "no element between the page and SlideTop");
  assert.match(read(client, "utils.ts"), /function getSlideClass\([^)]*\)\s*\{\s*const classes = \['slidev-page'/);
});

// The layer components can't learn the layout names from `#slidev/layouts`:
// its generated module names each import `__layout_<name>`, which isn't an
// identifier for `two-cols` (a layout every deck has), so importing it fails
// the whole deck with a SyntaxError. If this starts failing, Slidev changed
// the generator; the unknown-layout mapping (layout-stamp.js) could then
// use it again.
test("#slidev/layouts can't be imported: its identifiers break on hyphenated layout names", withSlidev, () => {
  const serve = dist("serve");
  assert.match(serve, /id: "\/@slidev\/layouts"/);
  assert.match(serve, /imports\.push\(`import __layout_\$\{k\} from "\$\{toAtFS\(v\)\}"`\)/);
  assert.ok(fs.existsSync(path.join(client, "layouts", "two-cols.vue")));
});

test("no layer component imports #slidev/layouts", () => {
  for (const f of ["slide-top.vue", "global-top.vue"]) {
    assert.doesNotMatch(fs.readFileSync(new URL(f, import.meta.url), "utf8"), /#slidev\/layouts/, f);
  }
});

test("the server's layout rule: own layout, then defaults, then cover for slide 1; unknown is default", withSlidev, () => {
  const serve = dist("serve");
  assert.match(
    serve,
    /let layoutName = \(data\.slides\[index\]\?\.frontmatter\?\.layout \?\? data\.slides\[0\]\?\.frontmatter\?\.defaults\?\.layout\) \|\| \(index === 0 \? "cover" : "default"\);/
  );
  assert.match(serve, /if \(!layouts\[layoutName\]\) \{[\s\S]{0,400}?layoutName = "default";/);
});

test("the client reaches slide 1's own frontmatter defaults through $nav.slides", withSlidev, () => {
  const serve = dist("serve");
  // Each slide's frontmatter is the stub's headmatter defaults under its own.
  assert.match(serve, /function getFrontmatter\(pageNo\) \{\s*return \{\s*\.\.\.data\.headmatter\?\.defaults \|\| \{\},\s*\.\.\.data\.slides\[pageNo\]\?\.frontmatter \|\| \{\}/);
  // The slide list is data.slides, in order, each with meta.slide.frontmatter.
  assert.match(serve, /const slides = data\.slides\.map\(\(_, idx\) => \{/);
  assert.match(serve, /"  slide: \{",\s*`    \.\.\.\(\$\{JSON\.stringify\(slideBase\)\}\),`,\s*`    frontmatter,`/);
  // The context is reactive, so $nav.value.slides is the unwrapped list, in Present and print.
  assert.match(read(client, "setup", "root.ts"), /const context = reactive\(\{\s*nav: useNav\(\),/);
  assert.match(read(client, "internals", "PrintSlideClick.vue"), /provideLocal\(injectionSlidevContext, reactive\(\{\s*nav,/);
  assert.match(read(client, "composables", "useNav.ts"), /\n    slides,\n/);
});

test("changing fonts restarts the dev server; colorSchema doesn't", withSlidev, () => {
  const fields = /const CONFIG_RESTART_FIELDS = \[([^\]]*)\]/.exec(read(cli, "dist", "cli.mjs"));
  assert.ok(fields, "CONFIG_RESTART_FIELDS");
  const names = [...fields[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(names.includes("fonts"), names.join(", "));
  assert.ok(!names.includes("colorSchema"), names.join(", "));
});

test("export waits for every .slidev-slide-loading to detach, and PDF and PowerPoint both go through print", withSlidev, () => {
  const exp = dist("export");
  assert.match(exp, /const slide = no === "print" \? page\.locator\("body"\)/);
  assert.match(
    exp,
    /const elements = slide\.locator\("\.slidev-slide-loading"\);\s*const count = await elements\.count\(\);\s*for \(let index = 0; index < count; index\+\+\) await elements\.nth\(index\)\.waitFor\(\{ state: "detached" \}\);/
  );
  // PDF: one piece through print (the sidecar never passes --per-slide).
  assert.match(exp, /return perSlide \? genPagePdfPerSlide\(\) : genPagePdfOnePiece\(\);/);
  assert.match(exp, /async function genPagePdfOnePiece\(\) \{\s*await go\("print"\);/);
  // PowerPoint: the sidecar asks for pptx-editable, which hands `go` to the
  // pptx chunk, whose export starts by going to print.
  assert.equal(slidevExportFormat("pptx"), "pptx-editable");
  assert.match(exp, /else if \(format === "pptx-editable"\) await genPagePptxEditable\(\);/);
  assert.match(exp, /await exportPptxEditable\(\{[^}]*\bgo\b[^}]*\}, output\)/);
  assert.match(dist("pptx"), /async function exportPptxEditable\(ctx, output\) \{\s*await ctx\.go\("print"\);/);
});

// ---- a deck of several notes, and its wikilinks ------------------------------------

test("each part's importer frontmatter reaches every slide of its note; a hidden slide is dropped", withSlidev, async () => {
  const { load } = await import(pathToFileURL(path.join(parser, "dist", "fs.mjs")).href);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mahfouz-slidev-parts-")));
  try {
    fs.writeFileSync(path.join(root, "a.md"), "---\ntitle: A\n---\n\n# A1\n\n---\n\n# A2\n");
    fs.writeFileSync(path.join(root, "b.md"), "# B1\n\n---\nhide: true\n---\n\n# hidden\n\n---\n\n# B3\n");
    fs.writeFileSync(path.join(root, "deck.md"), stubContent(["./a.md", "./b.md"], null, undefined, "v", "r1"));
    const data = await load({ userRoot: root, roots: [root], allowedRoots: [root] }, path.join(root, "deck.md"));
    assert.deepEqual(
      data.slides.map((s) => [s.content.trim(), s.frontmatter.mahfouzPart, s.frontmatter.mahfouzLinksRev]),
      [
        ["# A1", 0, "r1"],
        ["# A2", 0, "r1"],
        ["# B1", 1, "r1"],
        ["# B3", 1, "r1"],
      ]
    );
    // The headmatter is still the first part's importer: the vault rides there.
    assert.equal(data.headmatter.mahfouzVault, "v");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("setup/transformers.ts is loaded from each root; a pre transformer gets the slide's content and frontmatter", withSlidev, () => {
  const serve = dist("serve");
  assert.match(serve, /const returns = await loadSetups\(roots, "transformers\.ts", \[\]\);/);
  assert.match(serve, /if \(r\.pre\) result\.pre\.push\(\.\.\.r\.pre\);/);
  assert.match(serve, /const extras = await setupTransformers\(options\.roots\);\s*const transformers = \[\s*\.\.\.extras\.pre,/);
  assert.match(serve, /const s = new MagicString\(code\);[\s\S]{0,80}const ctx = \{\s*s,\s*slide: options\.data\.slides\[\+match\[1\] - 1\],\s*options\s*\};/);
  // A slide's Markdown module is its content alone, without frontmatter.
  assert.match(serve, /if \(type === "md"\) return \{\s*code: slide\.content,/);
  assert.match(serve, /^import MagicString from "magic-string-stack";$/m);
  // The project root (this plugin's directory, the entry's) is one of the roots.
  assert.match(serve, /const roots = uniq\(\[\s*\.\.\.themeRoots,\s*\.\.\.addonRoots,\s*rootsInfo\.userRoot\s*\]\);/);
});

test("components/ in the project root is auto-registered, and useNav gives slides and isPrintMode", withSlidev, () => {
  assert.match(dist("serve"), /dirs: \[join\(clientRoot, "builtin"\), \.\.\.roots\.map\(\(i\) => join\(i, "components"\)\)\]/);
  assert.match(read(client, "index.ts"), /export \{ useNav \} from '\.\/composables\/useNav'/);
  const nav = read(client, "composables", "useNav.ts");
  assert.match(nav, /\n    slides,\n/);
  assert.match(nav, /\n    isPrintMode,\n/);
});

test("the transformer, loaded as Slidev loads it, rewrites the Present stub's slides only", withSlidev, async () => {
  const cliRequire = createRequire(path.join(cli, "package.json"));
  const { createJiti } = await import(pathToFileURL(cliRequire.resolve("jiti")).href);
  const { default: MagicString } = await import(pathToFileURL(cliRequire.resolve("magic-string-stack")).href);
  const setup = fileURLToPath(new URL("./setup/transformers.ts", import.meta.url));
  const { default: transformers } = await createJiti(import.meta.url, { moduleCache: false }).import(setup);
  const [pre] = transformers().pre;
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "mahfouz-slidev-transform-"));
  try {
    writeDeckLinks(ws, { rev: "r1", parts: ["a.md", "b.md"], links: { b: { path: "b.md", title: "Bee" }, c: null } });
    const run = (entry, code) => {
      const ctx = { s: new MagicString(code), slide: { frontmatter: { mahfouzLinksRev: "r1" } }, options: { entry: path.join(ws, entry) } };
      pre(ctx);
      return ctx.s.toString();
    };
    const md = "See [[b]] and [[c]] `[[b]]`";
    assert.equal(
      run("deck.md", md),
      'See <MahfouzLink :part="1"><span v-pre>Bee</span></MahfouzLink> and <span v-pre>c</span> `[[b]]`'
    );
    assert.equal(run("export-1.md", md), "See <span v-pre>b</span> and <span v-pre>c</span> `[[b]]`");
    assert.ok(fs.existsSync(path.join(ws, DECK_LINKS_FILE)));
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});

// The whole path, on a real dev server: the stub's parts, the links file, the
// transformer and the component. Each slide's Markdown module is compiled to
// a render function that calls MahfouzLink with the other part's index.
test("Present serves a deck of two notes whose wikilinks jump between them", { ...withSlidev, timeout: 180_000 }, async () => {
  const vault = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mahfouz-slidev-deck-")));
  fs.mkdirSync(path.join(vault, "talk"));
  fs.writeFileSync(path.join(vault, "talk", "talk.md"), "---\ntitle: Talk\n---\n\n# Talk\n\nGo to [[Child]] or [[Nope]].\n");
  fs.writeFileSync(path.join(vault, "talk", "child.md"), "# Child\n\nBack to [[Talk|the start]].\n");
  const { methods } = await import("./sidecar.js");
  const ws = path.dirname(fileURLToPath(import.meta.url));
  try {
    const { url } = await methods.start({
      vaultPath: vault,
      relPath: "talk/talk.md",
      template: null,
      parts: ["talk/talk.md", "talk/child.md"],
      links: { Child: { path: "talk/child.md", title: "Child" }, Nope: null, "Talk|the start": { path: "talk/talk.md", title: "Talk" } },
    });
    const id = /vaults\/([0-9a-f]+)\//.exec(fs.readFileSync(path.join(ws, "deck.md"), "utf8"))[1];
    const slide = async (file, n) => (await fetch(`${url}@fs${ws}/vaults/${id}/${file}__slidev_${n}.md?import`)).text();
    const one = await slide("talk/talk.md", 1);
    assert.match(one, /_createVNode\(_component_MahfouzLink, \{ part: 1 \}/);
    assert.match(one, /_createElementVNode\("span", null, "Nope"/);
    assert.match(await slide("talk/child.md", 2), /_createVNode\(_component_MahfouzLink, \{ part: 0 \}/);
    assert.equal((await fetch(`${url}components/MahfouzLink.vue`)).status, 200);
  } finally {
    methods.stop();
    for (const f of ["deck.md", DECK_LINKS_FILE, "vaults"]) fs.rmSync(path.join(ws, f), { recursive: true, force: true });
    fs.rmSync(vault, { recursive: true, force: true });
  }
});

// The template preview (sidecar.js `preview`) reads its PNGs back by name:
// without --with-clicks (PNG's default) and --per-slide (never passed), each
// slide is `<n>.png`, n its unpadded number. The real export below needs
// Chromium; this reads the CLI's source, so CI checks it too.
test("a PNG export names each slide <n>.png, unpadded, by default", withSlidev, () => {
  const exp = dist("export");
  const onePiece = /async function genPagePngOnePiece\(writeToDisk\) \{([\s\S]*?)\n\t\}\n/.exec(exp);
  assert.ok(onePiece, "genPagePngOnePiece");
  assert.match(onePiece[1], /const slideNo = \+id\.split\("-"\)\[0\];/);
  assert.match(onePiece[1], /const filename = `\$\{withClicks \? id : slideNo\}\.png`;/);
  assert.match(onePiece[1], /await fs\.writeFile\(path\.join\(writeToDisk, filename\), buffer\);/);
  assert.match(exp, /return perSlide \? genPagePngPerSlide\(writeToDisk\) : genPagePngOnePiece\(writeToDisk\);/);
  assert.match(exp, /withClicks: withClicks \?\? !!format\?\.startsWith\("pptx"\)/);
  assert.match(exp, /perSlide: perSlide \|\| false/);
});

// The template preview (sidecar.js `preview`) reads `slidev export --format
// png --output <dir>`'s files back as slides by their names: one `<n>.png`
// per slide, numbered from 1 and not zero-padded (one piece through print,
// without clicks; `--per-slide` would pad them). A real export, so it also
// needs the headless Chromium playwright downloads in its postinstall, which
// CI's `npm ci --ignore-scripts` skips: skipped there too.
let chromium = null;
try {
  const path_ = require("playwright-chromium").chromium.executablePath();
  if (fs.existsSync(path_)) chromium = path_;
} catch {
  // not installed
}
const withChromium = {
  skip: !(client && cli)
    ? "@slidev/cli isn't installed (npm ci in plugins/slidev)"
    : chromium
      ? false
      : "playwright's Chromium isn't installed (npm ci in plugins/slidev, with scripts)",
  timeout: 240_000,
};

test("a PNG export of a two-slide deck writes 1.png and 2.png", withChromium, async () => {
  const workspace = path.dirname(fileURLToPath(import.meta.url));
  // Slidev's project root is the entry's directory, where its theme is installed.
  const entry = path.join(workspace, `contract-png-${randomUUID()}.md`);
  const output = fs.mkdtempSync(path.join(os.tmpdir(), "mahfouz-slidev-contract-png-"));
  fs.writeFileSync(entry, "---\ntitle: Contract\n---\n\n# One\n\n---\n\n# Two\n");
  try {
    const log = [];
    const child = spawn(process.execPath, [cliEntry(workspace), "export", entry, "--output", output, "--format", "png"], {
      cwd: workspace,
      env: { ...process.env, NO_COLOR: "1", CI: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.setEncoding("utf8").on("data", (d) => log.push(d));
    child.stderr.setEncoding("utf8").on("data", (d) => log.push(d));
    const code = await new Promise((resolve) => child.on("exit", (c, signal) => resolve(signal ?? c)));
    assert.equal(code, 0, log.join(""));
    assert.deepEqual(fs.readdirSync(output).sort(), ["1.png", "2.png"]);
    for (const name of ["1.png", "2.png"]) {
      const bytes = fs.readFileSync(path.join(output, name));
      assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${name} is a PNG`);
    }
  } finally {
    fs.rmSync(entry, { force: true });
    fs.rmSync(output, { recursive: true, force: true });
  }
});

// ---- paper: a part goes on over several pages (flow.js) ----------------------------

test("a PDF takes its page's size from the stylesheet, and a part is one container", withSlidev, () => {
  const onePiece = dist("export").split("async function genPagePdfOnePiece()")[1];
  assert.match(onePiece, /preferCSSPageSize: true/);
  assert.match(read(client, "internals", "PrintSlideClick.vue"), /class="print-slide-container"/);
  assert.match(read(client, "builtin", "Mermaid.vue"), /<ShadowRoot [^>]*class="mermaid"/);
});

test("on paper a long part goes on over pages of the exact size, and nothing is cut", withChromium, async () => {
  const { PDFDocument } = require("pdf-lib");
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "mahfouz-slidev-contract-flow-"));
  const text = (n) => "One line of a note that is as long as it needs to be.\n\n".repeat(n);
  // Two parts that go on, one that fits, a tall diagram, a picture taller than a page, a form whose field
  // is named like a method, and lines no list of elements names.
  fs.writeFileSync(
    path.join(vault, "long.md"),
    `# Long\n\n<form><input name="matches"></form>\n\n${text(60)}\n<svg width="90" height="2600"><rect width="90" height="2600"/></svg>\n\n${text(5)}\n---\n\n# Short\n\n---\n\n<div>${"raw<br>".repeat(90)}</div>\n\n---\n\n\`\`\`mermaid\ngraph TD\n${Array.from({ length: 30 }, (_, i) => ` N${i} --> N${i + 1}`).join("\n")}\n\`\`\`\n`
  );
  const template = { stylesheet: "", footerBlocks: ["{page} of {total}"], paper: { width: 794, height: 1123, margins: { top: 94, right: 94, bottom: 94, left: 94 } } };
  try {
    const { path: file, cut } = await methods.export({ vaultPath: vault, relPath: "long.md", orientation: "portrait", template, format: "pdf", report: true });
    const pdf = await PDFDocument.load(fs.readFileSync(file));
    fs.rmSync(file, { force: true });
    assert.deepEqual(cut, []);
    const pages = pdf.getPages();
    assert.ok(pages.length >= 9 && pages.length <= 11, `${pages.length} pages`);
    for (const page of pages) assert.deepEqual([Math.round(page.getWidth()), Math.round(page.getHeight())], [596, 842]);
    // The same note as slides keeps a slide to a part, and says what was cut.
    const slides = await methods.export({ vaultPath: vault, relPath: "long.md", orientation: "landscape", template: { ...template, paper: undefined }, format: "pdf", report: true });
    assert.equal((await PDFDocument.load(fs.readFileSync(slides.path))).getPageCount(), 4);
    fs.rmSync(slides.path, { force: true });
    assert.ok(slides.cut.some((c) => c.page === 1 && c.what.includes("text")));
  } finally {
    fs.rmSync(vault, { recursive: true, force: true });
  }
});

/** Lays parts of HTML out on paper in Chromium, as the print view does, and says where each `data-t` is. */
async function layOut(parts, config = {}, breakPart = null) {
  const workspace = path.dirname(fileURLToPath(import.meta.url));
  const css = /<style>([\s\S]*)<\/style>/.exec(read(workspace, "slide-top.vue"))[1];
  const browser = await require("playwright-chromium").chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("http://plugin.test/**", (route) => {
      const name = new URL(route.request().url()).pathname.slice(1);
      if (/^[\w-]+\.js$/.test(name)) return route.fulfill({ contentType: "text/javascript", body: read(workspace, name) });
      const html = parts.map((p) => `<div class="print-slide-container"><div class="slidev-page"><div class="slidev-layout">${p}</div><div class="mahfouz-footer mahfouz-blocks">{page}</div></div></div>`).join("");
      return route.fulfill({ contentType: "text/html", body: `<!doctype html><style>*{box-sizing:border-box}body{margin:0;font:15px/20px sans-serif}p{margin:0 0 20px}.print-slide-container{position:relative;overflow:hidden;width:600px;height:800px}.slidev-page{position:absolute;inset:0}.slidev-layout{height:100%}${css}</style>${html}` });
    });
    await page.goto("http://plugin.test/");
    return await page.evaluate(
      async ([config, breakPart]) => {
        const { flowPages } = await import("/flow.js");
        if (breakPart !== null) document.querySelectorAll(".slidev-layout")[breakPart].querySelector("*").matches = () => { throw new Error("broken"); };
        const cut = await flowPages(document, { margins: { top: 50, right: 50, bottom: 50, left: 50 }, footerBlocks: "{page} of {total}", ...config });
        const boxes = [...document.querySelectorAll(".print-slide-container")];
        const at = {};
        for (const e of document.querySelectorAll("[data-t]")) {
          const r = e.getBoundingClientRect();
          const box = e.closest(".print-slide-container").getBoundingClientRect();
          at[e.dataset.t] = { page: Math.floor((r.top - box.top + 10) / 800), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), top: r.top, bottom: r.bottom, clip: getComputedStyle(e).clipPath };
        }
        return { cut, pages: boxes.map((b) => b.clientHeight / 800), at, numbers: [...document.querySelectorAll(".mahfouz-footer")].filter((e) => e.offsetHeight > 0).map((e) => e.textContent) };
      },
      [config, breakPart]
    );
  } finally {
    await browser.close();
  }
}
const lines = (n) => "<p>line</p>".repeat(n); // 17 a page

test("in a long part, boxes keep what's in them and what can't split fits a page", withChromium, async () => {
  const { at, cut, pages } = await layOut([
    `${lines(10)}<div data-t="floats" style="overflow:hidden"><div style="float:left;width:45%">a<br>b<br>c</div></div>` +
      `<div style="display:flex"><div style="flex:1;overflow:hidden;white-space:nowrap">${"a long name ".repeat(40)}</div><div data-t="side" style="flex:1">side</div></div>` +
      `<div style="display:flex"><div data-t="card" style="min-width:200px;overflow:hidden">card</div><div>${"long text ".repeat(60)}</div></div>` +
      `<div style="height:140px;display:flex;flex-direction:column"><div style="height:40px"></div><div data-t="crop" style="flex:1;overflow:hidden"><svg width="90" height="600"></svg></div></div>` +
      `<div data-t="nested" style="height:120px;overflow:hidden;border-radius:9px"><div style="height:100%;overflow-y:auto">${lines(10)}</div></div><p data-t="after">after</p>` +
      `<div data-t="bar" style="height:30px;overflow:hidden;background:red"></div><div data-t="scroller" style="height:60px;overflow:auto">${lines(6)}</div>` +
      `<svg data-t="shape" viewBox="0 0 200 800"></svg><svg data-t="sized" width="100" height="2600"></svg>${lines(20)}`,
  ]);
  assert.deepEqual(cut, []);
  assert.ok(pages[0] > 3);
  assert.ok(at.floats.height >= 60, "floats are held in");
  assert.ok(at.side.left >= 290 && at.side.left < 320, `the flex row keeps its halves: ${at.side.left}`);
  assert.equal(at.bar.height, 30);
  assert.ok(at.nested.height >= 400, "what's around a scroller opens with it");
  assert.ok(at.after.top >= at.nested.bottom, "and what follows is under it");
  assert.equal(at.card.width, 200, "a box keeps its own least width");
  assert.equal(at.crop.height, 100, "a cropped picture stays in its card");
  assert.ok(at.scroller.height >= 200, "what scrolled is all there");
  assert.ok(at.shape.height <= 700 && at.sized.height <= 700);
});

test("two columns have space between them, unless a theme or a slide sets its own", withChromium, async () => {
  const gap = async (html, sel) => {
    const workspace = path.dirname(fileURLToPath(import.meta.url));
    const css = /<style>([\s\S]*)<\/style>/.exec(read(workspace, "slide-top.vue"))[1];
    const browser = await require("playwright-chromium").chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent(`<style>.wide{column-gap:90px}</style><style>${css}</style>${html}`);
      return await page.evaluate((s) => getComputedStyle(document.querySelector(s)).columnGap, sel);
    } finally {
      await browser.close();
    }
  };
  assert.equal(await gap('<div class="slidev-layout two-columns" style="display:grid"></div>', ".two-columns"), "24px");
  assert.equal(await gap('<div class="slidev-layout two-cols-header" style="display:grid"></div>', ".two-cols-header"), "24px");
  assert.equal(await gap('<div class="slidev-layout two-columns wide" style="display:grid"></div>', ".wide"), "90px");
});

test("a last page goes only when there's nothing on it", withChromium, async () => {
  // The space runs onto page 2, and what follows it is on page 3.
  const fill = `${lines(17)}<div style="height:30px"></div><div style="break-before:column"></div>`;
  const count = async (html) => (await layOut([fill + html])).pages[0];
  assert.equal(await count("<div style='height:200px'></div><br>"), 1);
  assert.equal(await count("<style>.c::after{content:'';display:table}</style><div class='c'><br></div><ul style='list-style:none'><li></li></ul>"), 1);
  for (const html of ["<p>x</p>", "<div style='border-top:2px solid;width:90px'></div>", "<style>.s::after{content:'x'}</style><div class='s'></div>", "<progress></progress>", "<div style='height:90px;box-shadow:0 0 0 2px red'></div>"]) assert.equal(await count(html), 3, html);
});

test("text raised at a page's top isn't clipped, and a bare first page's later pages have the header", withChromium, async () => {
  const raised = await layOut([`${lines(17)}<div style="break-before:column"></div><div data-t="up" style="position:relative;top:-6px">up</div>`]);
  assert.deepEqual([raised.cut, raised.at.up.clip], [[], "none"]);
  const bare = await layOut([lines(40), "<p>two</p>"], { titleSlide: true });
  assert.deepEqual(bare.numbers.slice(-3), ["2 of 4", "3 of 4", "4 of 4"]);
});

test("a part that can't be laid out is cut and reported alone", withChromium, async () => {
  const { pages, cut } = await layOut([lines(40), `<div>x</div>${lines(40)}`, lines(40)], {}, 1);
  assert.deepEqual(pages, [3, 1, 3]);
  assert.deepEqual(cut, [{ page: 4, what: ["text"] }]);
});

// ---- each run serves its own vault's /files/ (vault-files.js) ----------------
//
// The bug this guards: one `public/files` link, repointed by every run, so
// Present for vault A and a preview of vault B served each other's files.
// Both vaults hold `files/probe.png`, red in A and blue in B; Present's dev
// server must answer A's, and B's preview must render blue, at the same time.
// The preview's slide shows the file as a Markdown image, which the Vue
// compiler turns into an import: blue also means that import resolved.

/** A 1×1 RGB PNG of one colour. */
function solidPng([r, g, b]) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(Buffer.from([0, r, g, b]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The RGB of the pixel at the centre of an 8-bit, non-interlaced RGB or
 * RGBA PNG (what Chromium's screenshots are). */
function centrePixel(png) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (pos < png.length) {
    const len = png.readUInt32BE(pos);
    const type = png.toString("latin1", pos + 4, pos + 8);
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8, "8-bit");
      assert.equal(data[12], 0, "not interlaced");
      channels = { 2: 3, 6: 4 }[data[9]];
      assert.ok(channels, `colour type ${data[9]}`);
    } else if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  let prev = Buffer.alloc(stride);
  const row = Math.floor(height / 2);
  for (let y = 0; y <= row; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      line[i] = (line[i] + [0, a, b, (a + b) >> 1, paeth][filter]) & 0xff;
    }
    prev = line;
  }
  const x = Math.floor(width / 2) * channels;
  return [prev[x], prev[x + 1], prev[x + 2]];
}

const RED = [255, 0, 0];
const BLUE = [0, 0, 255];
const FULL_SLIDE_IMAGE = `![probe](/files/probe.png)

<style>
img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
</style>
`;

test("Present for one vault and a preview of another each resolve their own /files/", withChromium, async () => {
  const vaults = {};
  for (const [name, colour] of [
    ["a", RED],
    ["b", BLUE],
  ]) {
    const vault = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `mahfouz-slidev-files-${name}-`)));
    fs.mkdirSync(path.join(vault, "files"));
    fs.writeFileSync(path.join(vault, "files", "probe.png"), solidPng(colour));
    fs.writeFileSync(path.join(vault, "talk.md"), `# Talk\n\n${FULL_SLIDE_IMAGE}`);
    vaults[name] = vault;
  }
  const { methods } = await import("./sidecar.js");
  const probe = async (url) => Buffer.from(await (await fetch(`${url}files/probe.png`)).arrayBuffer());
  try {
    const { url } = await methods.start({ vaultPath: vaults.a, relPath: "talk.md", template: null });
    assert.deepEqual(await probe(url), solidPng(RED), "Present serves A's file");

    const preview = methods.preview({ vaultPath: vaults.b, markdown: FULL_SLIDE_IMAGE, template: null });
    // Present keeps serving A's while B's preview runs.
    const during = await probe(url);
    const { slides } = await preview;
    assert.deepEqual(during, solidPng(RED), "Present still serves A's file while B's preview runs");
    assert.deepEqual(centrePixel(Buffer.from(slides[0].png, "base64")), BLUE, "the preview rendered B's file");
    assert.deepEqual(await probe(url), solidPng(RED), "and after it");
    assert.equal(fs.existsSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "public", "files")), false);
  } finally {
    methods.stop();
    const ws = path.dirname(fileURLToPath(import.meta.url));
    fs.rmSync(path.join(ws, "deck.md"), { force: true });
    fs.rmSync(path.join(ws, DECK_LINKS_FILE), { force: true });
    fs.rmSync(path.join(ws, "vaults"), { recursive: true, force: true });
    for (const vault of Object.values(vaults)) fs.rmSync(vault, { recursive: true, force: true });
  }
});
