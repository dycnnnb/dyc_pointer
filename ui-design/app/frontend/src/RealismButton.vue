<script setup>
defineProps({
  icon: {type: String, required: true},
  busy: Boolean,
  primary: Boolean,
});
</script>

<template>
  <button class="realism-button" :class="{ 'realism-primary': primary }" :aria-busy="busy || undefined">
    <span class="realism-face">
      <i class="icon" :data-icon="icon" aria-hidden="true"></i>
      <slot />
    </span>
  </button>
</template>
