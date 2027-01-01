// Run with `npm test` (node --test) from the repo root. The layout itself is
// only real in a browser (slidev-contract.test.js exports one); this is the
// arithmetic and the numbering.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cutPage, numberPages, pageCount } from "./flow.js";

test("stacked columns are counted as pages, the last without a gap after it", () => {
  assert.equal(pageCount(935, 188, 1123), 1);
  assert.equal(pageCount(935 + 1123, 188, 1123), 2);
  assert.equal(pageCount(935 + 795 * 1123, 188, 1123), 796);
  assert.equal(pageCount(0, 188, 1123), 1);
});

test("what runs past the end of its column is cut on that page", () => {
  assert.equal(cutPage(0, 935, 935, 1123), -1);
  assert.equal(cutPage(900, 960, 935, 1123), 0);
  assert.equal(cutPage(1123, 1123 + 935, 935, 1123), -1);
  // A px early from rounding is still the next page's.
  assert.equal(cutPage(1122, 1123 + 936, 935, 1123), -1);
  assert.equal(cutPage(2 * 1123 + 10, 2 * 1123 + 1000, 935, 1123), 2);
  // Raised above the first line of a later page: in the gap, and still that page's.
  assert.equal(cutPage(1123 - 6, 1123 + 20, 935, 1123), -1);
  assert.equal(cutPage(1123 - 6, 1123 + 960, 935, 1123), 1);
  // Ink just above the first line.
  assert.equal(cutPage(-6, 20, 935, 1123), -1);
});

test("pages are numbered as they come, each band measured once all are written", () => {
  const order = [];
  const band = (i, tall) => ({
    set innerHTML(v) { order.push(`write ${i}`); this.html = v; },
    get scrollHeight() { order.push(`read ${i}`); return tall ? 40 : 10; },
    clientHeight: 10,
  });
  const bands = [band(0, false), band(1, true), band(2, true)];
  const pages = bands.map((b, i) => ({ layers: { querySelector: (s) => (s.includes("footer.mahfouz-blocks") ? b : null) }, cut: i === 2 ? ["footer"] : [] }));
  numberPages(pages, { footerBlocks: "{page} of {total}" });
  assert.deepEqual(bands.map((b) => b.html), ["1 of 3", "2 of 3", "3 of 3"]);
  assert.deepEqual(pages.map((p) => p.cut), [[], ["footer"], ["footer"]]);
  assert.deepEqual(order, ["write 0", "write 1", "write 2", "read 0", "read 1"]);
});
