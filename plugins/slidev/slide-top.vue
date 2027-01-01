<!--
  The note's slides template logo, header and footer, drawn on every slide
  (in the dev server and in `slidev export`). The cover logo, when the
  template has one, replaces the logo on slide 1.

  It also stamps its slide's page element (`.slidev-page`) with
  `data-layout` and `data-class` (layout-stamp.js), which a template's
  stylesheet scopes its layout sections and variants on. It stamps with or
  without a template: cheap, and the CSS contract stays uniform.
-->
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { configs, useSlideContext } from '@slidev/client'
import { fitPage, printing } from './fit.js'
import { layerHtml } from './header-footer.js'
import { deckDefaults, slideClass, slideLayout, stampPage } from './layout-stamp.js'

const { $page, $nav, $frontmatter } = useSlideContext()
const anchor = ref(null)
const layout = computed(() => slideLayout($frontmatter, deckDefaults($nav.value), $page.value))
const cls = computed(() => slideClass($frontmatter?.class))
// The page is the wrapper this component renders in; `flush: 'post'` runs
// after Vue has patched it, so a re-render can't race the stamp.
const stamp = () => stampPage(anchor.value?.closest('.slidev-page'), { layout: layout.value, cls: cls.value })
onMounted(stamp)
// Present: room for the header and footer, again whenever the slide shows
// (a hidden one has no size) or something on it changes size, such as a
// picture coming in. An export fits every page at once (global-top.vue).
const fit = () => {
  const page = anchor.value?.closest('.slidev-page')
  if (page?.clientHeight) fitPage(page, configs.mahfouz?.margins)
}
let sizes = null
onMounted(() => {
  if (!configs.mahfouz || printing() || typeof ResizeObserver === 'undefined') return
  const page = anchor.value?.closest('.slidev-page')
  if (!page) return
  sizes = new ResizeObserver(fit)
  for (const el of [page, ...page.querySelectorAll('.mahfouz-logo, .mf-band > div')]) sizes.observe(el)
})
onBeforeUnmount(() => sizes?.disconnect())
watch([layout, cls], stamp, { flush: 'post' })
const t = computed(() => configs.mahfouz ?? null)
const logo = computed(() => {
  if (!t.value) return null
  if ($page.value === 1 && t.value.coverLogo) return t.value.coverLogo
  if ($page.value === 1 && t.value.noCoverLogo) return null
  return t.value.logo ?? null
})
const position = computed(() => t.value?.logoPosition ?? 'top-right')
const total = computed(() => $nav.value?.total ?? 1)
const layer = (name) => computed(() => layerHtml(t.value, name, $page.value, total.value))
const header = layer('header')
const footer = layer('footer')
const headerBlocks = layer('headerBlocks')
const footerBlocks = layer('footerBlocks')
</script>

<template>
  <span ref="anchor" class="mahfouz-anchor" hidden />
  <img v-if="logo" :src="logo" alt="" class="mahfouz-logo" :class="`mahfouz-logo--${position}`">
  <div v-if="header" class="mahfouz-header" v-html="header" />
  <div v-if="footer" class="mahfouz-footer" v-html="footer" />
  <div v-if="headerBlocks" class="mahfouz-header mahfouz-blocks" v-html="headerBlocks" />
  <div v-if="footerBlocks" class="mahfouz-footer mahfouz-blocks" v-html="footerBlocks" />
</template>

<style>
.mahfouz-logo {
  position: absolute;
  z-index: 10;
  max-width: 160px;
  max-height: 48px;
  object-fit: contain;
  pointer-events: none;
}
.mahfouz-logo--top-left { top: 20px; left: 24px; }
.mahfouz-logo--top-right { top: 20px; right: 24px; }
.mahfouz-logo--bottom-left { bottom: 20px; left: 24px; }
.mahfouz-logo--bottom-right { bottom: 20px; right: 24px; }
.mahfouz-header {
  position: absolute;
  z-index: 10;
  left: 200px;
  right: 200px;
  top: 14px;
  text-align: center;
  font-size: 12px;
  pointer-events: none;
}
.mahfouz-footer {
  position: absolute;
  z-index: 10;
  left: 200px;
  right: 200px;
  bottom: 14px;
  text-align: center;
  font-size: 12px;
  pointer-events: none;
}
/* Slidev leaves no space between two columns, so their text can touch. This is
   the space our own layouts have; any a theme or a slide sets wins over it. */
:where(.slidev-layout.two-columns, .slidev-layout.two-cols-header) { column-gap: 1.5rem; }
/* Blocks: up to three columns, the first on the left, the last on the right.
   Nothing in one reaches past it, whatever its Markdown. */
.mahfouz-blocks {
  left: 24px;
  right: 24px;
  box-sizing: border-box;
  overflow: hidden;
  contain: layout paint;
  text-align: left;
  line-height: 1.4;
}
.mf-band { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; gap: 16px; }
.mf-band > div { min-width: 0; overflow-wrap: anywhere; }
.mf-band > :last-child:not(:first-child) { text-align: right; }
.mf-band-3 > :nth-child(2) { text-align: center; }
.mf-band :is(p, ul, ol, blockquote, pre, table, h1, h2, h3, h4, h5, h6) { margin: 0 0 0.35em; line-height: 1.4; }
.mf-band > div > :last-child { margin-bottom: 0; }
.mf-band :is(h1, h2) { font-size: 1.4em; font-weight: 600; }
.mf-band :is(h3, h4, h5, h6) { font-size: 1.1em; font-weight: 600; }
.mf-band :is(ul, ol) { padding-left: 1.4em; text-align: left; }
.mf-band ul { list-style: disc; }
.mf-band ol { list-style: decimal; }
.mf-band :is(th, td) { padding: 0 0.6em 0 0; }
.mf-band pre { white-space: pre-wrap; }
/* A part that goes on over several pages of paper (flow.js). */
.mf-flow { position: absolute; column-count: 1; column-fill: auto; column-wrap: wrap; column-gap: 0; }
.mf-flow > *, .mf-flow .slidev-layout { height: auto !important; min-height: 0 !important; overflow: visible !important; background: none !important; border: 0 !important; box-shadow: none !important; outline: 0 !important; }
/* Placed or turned by a theme, it would leave its column. */
.mf-flow .slidev-layout { position: static !important; transform: none !important; translate: none !important; rotate: none !important; scale: none !important; }
/* A table or formula that's too wide doesn't stretch the text around it. */
.mf-flow .slidev-layout > * { min-width: 0; }
/* No layer of its own: printing would draw all of it again for every page. So
   what a theme puts behind the text stays over the sheets, which are further back. */
.slidev-page[data-mf-flow] { isolation: auto !important; background: none !important; }
.slidev-page[data-mf-sheet="under"] { z-index: -9999; }
.slidev-page[data-mf-flow]::before, .slidev-page[data-mf-flow]::after, .mf-flow > ::before, .mf-flow > ::after, .mf-flow .slidev-layout::before, .mf-flow .slidev-layout::after { content: none !important; }
.slidev-page[data-mf-sheet] { overflow: hidden; }
.slidev-page[data-mf-sheet="over"] { background: none !important; }
.slidev-page[data-mf-sheet="over"]::before, .slidev-page[data-mf-sheet="under"][data-mf-front]::after, .slidev-page[data-mf-sheet="over"]:not([data-mf-front])::after { content: none !important; }
.mf-flow :is(h1, h2, h3, h4, h5, h6) { break-after: avoid; break-inside: avoid; }
.mf-flow :is(p, li, blockquote, pre) { orphans: 2; widows: 2; }
.mf-flow :is(blockquote > p, .markdown-alert-title, summary):first-child:not(:last-child) { break-after: avoid; }
.mf-flow :is(img, video, tr, .mermaid, .katex-display) { break-inside: avoid; }
.mf-flow thead { display: table-header-group; break-inside: avoid; }
.mf-flow :is(pre, pre code) { white-space: pre-wrap !important; overflow-wrap: anywhere; }
.slidev-page .mf-flow :is(img, video) { max-height: var(--mf-room) !important; object-fit: contain; }
.slidev-page .mf-flow :is(h1, h2, h3, h4, h5, h6) + :is(p, figure, div) > img:first-child { max-height: calc(var(--mf-room) - 120px) !important; }
/* On paper the margins are the page's, so a layout keeps none of its own. */
.slidev-page[data-paper] .slidev-layout { padding: 0; }
.slidev-page[data-paper] .mf-image .mf-image-text { width: calc(50% - 12px); }
.slidev-page[data-paper] .mf-image--left .mf-image-text { margin-left: calc(50% + 12px); }
.slidev-page[data-paper] .mf-image img[data-mf-pane] { top: 0; width: calc(50% - 12px); height: auto; max-height: 100%; object-fit: contain !important; }
.slidev-page[data-paper] .mf-image--left img[data-mf-pane] { left: 0; }
.slidev-page[data-paper] .mf-image--right img[data-mf-pane] { left: calc(50% + 12px); }
.mahfouz-header img, .mahfouz-footer img { display: inline-block; height: 1.2em; vertical-align: middle; }
.mahfouz-blocks img { height: auto; max-width: 100%; max-height: 72px; }
</style>
