<template>
  <!-- Shared maps for wide cards, narrow courses and the dock. Only the backdrop is displaced. -->
  <svg v-if="lenses.length" width="0" height="0" class="absolute pointer-events-none" aria-hidden="true">
    <defs>
      <filter
        v-for="lens in lenses"
        :id="lens.id"
        :key="lens.id"
        x="0%" y="0%" width="100%" height="100%"
        color-interpolation-filters="sRGB"
      >
        <feImage :href="lens.map" preserveAspectRatio="none" width="100%" height="100%" result="normals" />
        <feDisplacementMap in="SourceGraphic" in2="normals" :scale="lens.scale" xChannelSelector="R" yChannelSelector="G" />
        <feColorMatrix type="saturate" values="1.35" />
      </filter>
    </defs>
  </svg>
</template>

<script setup>
import { onMounted, onBeforeUnmount } from 'vue'

// Sample towards the centre along the rounded edge normal. The centre is neutral
// (R=G=128) so that moving wallpaper stays aligned underneath the glass.
function lens(id, w, h, radius, rim, scale) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const pixels = ctx.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = Math.min(w - radius, Math.max(radius, x)) - x
      const dy = Math.min(h - radius, Math.max(radius, y)) - y
      const length = Math.hypot(dx, dy)
      const depth = Math.max(0, radius - length)
      const bend = 127 * Math.max(0, 1 - depth / rim) ** 2 / (length || 1)
      const i = (y * w + x) * 4
      pixels.data[i] = 128 + dx * bend
      pixels.data[i + 1] = 128 + dy * bend
      pixels.data[i + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  return { id, scale, map: canvas.toDataURL() }
}

// SVG backdrop references work in Chromium / Android WebView. Safari uses CSS blur.
const lenses = []
if (window.chrome || /Chrome\//.test(navigator.userAgent)) {
  try {
    lenses.push(lens('glass-wide', 360, 84, 22, 11, 32),
      lens('glass-tall', 56, 88, 13, 7, 19),
      lens('glass-pill', 286, 54, 27, 9, 26))
  } catch {
    // Canvas can be unavailable in restricted WebViews.
  }
}

onMounted(() => {
  for (const { id } of lenses) document.documentElement.style.setProperty('--' + id, 'url("#' + id + '")')
})
onBeforeUnmount(() => {
  for (const { id } of lenses) document.documentElement.style.removeProperty('--' + id)
})
</script>
