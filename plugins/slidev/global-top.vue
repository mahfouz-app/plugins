<!--
  The note's slides template CSS, from the entry's `mahfouz:` headmatter:
  the app's `stylesheet`, or templateCss in sidecar.js for an app that
  predates it. Injected as a text node (Vue sets `textContent`), so a
  `</style>` inside the template's raw css can't break out of the element.
  Nothing renders without a template.

  While the template's fonts (`fontFamilies`) load and the page's images
  decode, it renders a hidden `.slidev-slide-loading` marker, which
  `slidev export` waits to detach before it renders (PDF and PowerPoint
  both export through the print view, where the export's locator is
  `body`; `--per-slide` would scope it to one slide, and the sidecar never
  passes it). In print this component renders once per slide, so there is
  one marker and one style element per printed slide, each waiting on its
  own. The wait is capped (asset-wait.js), so an offline export finishes
  with the fallback fonts. The marker renders at mount: the export only
  waits on markers already in the DOM when it looks.
-->
<script setup>
import { computed, onMounted, ref } from 'vue'
import { configs } from '@slidev/client'
import { waitForAssets } from './asset-wait.js'
import { fitPage, printing, slidesReady, stylesSettled } from './fit.js'
import { flowPages } from './flow.js'

const css = computed(() => configs.mahfouz?.css ?? '')
const families = Array.isArray(configs.mahfouz?.fontFamilies) ? configs.mahfouz.fontFamilies : []
const pending = ref(Boolean(configs.mahfouz))

// An export: each page gets room for its header and footer, and what still
// didn't fit is told to the server (harden.js), which prints it for the
// sidecar. One GET a page, since the server refuses writes. This runs once
// for every printed slide, so a page already done is passed over.
const report = ({ page, what }) => fetch(`/__mahfouz/cut?page=${page}&what=${what.join(',')}`)
async function fitPages() {
  // On paper a part goes on over the pages it needs, so all of them are done
  // together, by the first of these components that gets here.
  if (configs.mahfouz?.flow) {
    window.__mahfouzFlow ??= flowPages(document, configs.mahfouz).then((cut) => Promise.all(cut.map(report)))
    return window.__mahfouzFlow
  }
  for (const page of document.querySelectorAll('.slidev-page')) {
    if (page.dataset.mfFit !== undefined) continue
    page.dataset.mfFit = ''
    const cut = fitPage(page, configs.mahfouz?.margins)
    if (cut.length) await report({ page: page.dataset.slidevNo, what: cut })
  }
}

onMounted(async () => {
  if (!pending.value) return
  try {
    // Slides load one by one: measured too early, a page is empty.
    if (printing()) await slidesReady(document, undefined, !!configs.mahfouz.flow)
    await Promise.all([
      waitForAssets({ fonts: document.fonts, families, images: document.images, text: document.body?.innerText || ' ' }),
      printing() && configs.mahfouz.flow ? (window.__mahfouzStyles ??= stylesSettled(document)) : null,
    ])
  } finally {
    try {
      if (printing()) await fitPages()
    } catch (err) {
      console.error('fitting the pages failed', err)
    }
    pending.value = false
  }
})
</script>

<template>
  <component :is="'style'" v-if="css">{{ css }}</component>
  <div v-if="pending" class="slidev-slide-loading mahfouz-assets-pending" aria-hidden="true" style="display:none" />
</template>
