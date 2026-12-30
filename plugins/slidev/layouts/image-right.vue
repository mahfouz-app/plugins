<!-- The image: `image:` when set, else the slide's first image, which is
     stamped rather than moved so Vue keeps patching its own nodes. -->
<script setup>
import { onMounted, ref } from 'vue'
const props = defineProps({ image: { type: String }, class: { type: String }, backgroundSize: { type: String, default: 'cover' } })
const root = ref(null)
onMounted(() => {
  if (props.image) return
  const img = root.value?.querySelector('.mf-image-text img')
  if (img) { img.dataset.mfPane = ''; img.style.objectFit = props.backgroundSize }
})
</script>
<template>
  <div ref="root" class="mf-image mf-image--right">
    <img v-if="props.image" :src="props.image" alt="" class="mf-pane" data-mf-pane :style="{ objectFit: props.backgroundSize }">
    <div class="slidev-layout default mf-image-text" :class="props.class"><slot /></div>
  </div>
</template>
<style>
.mf-image { position: relative; width: 100%; height: 100%; }
.mf-image .mf-image-text { position: static; width: 50%; height: 100%; }
.mf-image--left .mf-image-text { margin-left: 50%; }
/* As far from the edges as the text, clear of a theme's side bar; fit.js moves it past the header, the footer and the logo. */
.mf-image img[data-mf-pane] { position: absolute; top: var(--mf-pane-top, 40px); width: calc(50% - 40px); height: calc(100% - var(--mf-pane-top, 40px) - var(--mf-pane-bottom, 40px)); max-width: none; max-height: none; margin: 0; border-radius: 0; }
.mf-image--left img[data-mf-pane] { left: 40px; }
.mf-image--right img[data-mf-pane] { left: 50%; }
</style>
