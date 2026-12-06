<script setup lang="ts">
/** RealTimeX's FormHelpText: a hint under a field (point aria-describedby at it). */
</script>

<template>
  <p class="ui-help"><slot /></p>
</template>

<style>
.ui-help {
  margin-top: 0.25rem;
  font-size: 0.75rem;
  line-height: 1rem;
  font-weight: 500;
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
</style>
