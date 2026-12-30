<script setup>
const props = defineProps({ class: { type: String } })
</script>
<template>
  <div class="slidev-layout mf-cols" :class="props.class">
    <div v-if="$slots.default" class="mf-cols-head"><slot /></div>
    <div class="mf-cols-body" style="grid-template-columns: 1fr 1fr 1fr">
      <div class="col-left"><slot name="left" /></div>
      <div class="col-middle"><slot name="middle" /></div>
      <div class="col-right"><slot name="right" /></div>
    </div>
  </div>
</template>
<style>
.mf-cols-body { display: grid; gap: 1.5rem; }
.mf-cols-body > div { min-width: 0; }
</style>
