// Run with `npm test` (node --test) from the repo root. The layout itself is
// only real in a browser; this is the arithmetic and what's waited for.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bandHeights, pictureInset, slidesReady, stylesSettled } from "./fit.js";

test("each band takes up to a third, the two up to half, the shorter keeping its height", () => {
  assert.deepEqual(bandHeights(50, 40, 600), { head: 50, foot: 40 });
  assert.deepEqual(bandHeights(900, 0, 600), { head: 200, foot: 0 });
  assert.deepEqual(bandHeights(900, 120, 600), { head: 180, foot: 120 });
  assert.deepEqual(bandHeights(120, 900, 600), { head: 120, foot: 180 });
  assert.deepEqual(bandHeights(900, 900, 600), { head: 150, foot: 150 });
});

test("a picture is in line with the text, or past the logo on its side", () => {
  assert.equal(pictureInset(30, 0), 40);
  assert.equal(pictureInset(68, 0), 76);
  // A header already moved the whole layout down.
  assert.equal(pictureInset(68, 60), 40);
});

test("waits for every slide to render, up to a cap", async () => {
  let rendered = false;
  const doc = { querySelector: () => null, querySelectorAll: () => [{ querySelector: () => (rendered ? {} : null) }] };
  setTimeout(() => (rendered = true), 60);
  const start = Date.now();
  await slidesReady(doc);
  assert.ok(Date.now() - start >= 50);
  rendered = false;
  // A diagram is drawn after its slide, in a shadow root; only paper waits for it.
  const diagram = { shadowRoot: { querySelector: () => null } };
  const drawing = { querySelector: () => null, querySelectorAll: (s) => (s.includes(".mermaid") ? [diagram] : [{ querySelector: () => ({}) }]) };
  setTimeout(() => (diagram.shadowRoot = { querySelector: () => ({}) }), 60);
  const drawn = Date.now();
  await slidesReady(drawing);
  assert.ok(Date.now() - drawn < 50);
  await slidesReady(drawing, 3000, true);
  assert.ok(Date.now() - drawn >= 50);
  await slidesReady(doc, 80);
  assert.ok(Date.now() - start < 3000);
});

test("measuring waits for styles that are still coming in, and not for ever", async () => {
  const styles = [{ textContent: "a" }];
  const doc = { styleSheets: [], querySelectorAll: () => styles };
  setTimeout(() => styles.push({ textContent: ".grid-cols-2{}" }), 80);
  const from = Date.now();
  await stylesSettled(doc, 150);
  assert.ok(styles.length === 2 && Date.now() - from >= 200);
  const more = setInterval(() => (styles[0].textContent += "x"), 20);
  const again = Date.now();
  await stylesSettled(doc, 150, 300);
  clearInterval(more);
  assert.ok(Date.now() - again < 600);
});
