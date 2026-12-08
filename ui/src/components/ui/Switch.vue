<script setup lang="ts">
/**
 * #76 S3-10: an on/off setting, as a switch (role="switch", aria-checked).
 * It shows the state it is given and says when it is pressed (`toggle`):
 * the page decides, so a setting the audit records can ask for its reason
 * and a confirmation before anything changes. Label it with a Label `for`
 * its id, or aria-labelledby.
 */
defineProps<{ checked: boolean; disabled?: boolean }>();
const emit = defineEmits<{ (e: 'toggle'): void }>();
</script>

<template>
  <button
    type="button"
    role="switch"
    class="ui-switch"
    :aria-checked="checked ? 'true' : 'false'"
    :disabled="disabled"
    @click="emit('toggle')"
  >
    <span class="ui-switch-thumb" aria-hidden="true" />
  </button>
</template>

<style>
.ui-switch {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  width: 2.75rem;
  height: 1.5rem;
  padding: 0.125rem;
  border: 1px solid var(--color-border);
  border-radius: 9999px;
  background: var(--color-chrome);
  cursor: pointer;
  transition-property: background-color, border-color;
  transition-duration: 150ms;
}
.ui-switch[aria-checked='true'] {
  border-color: var(--color-status-success-border);
  background: var(--color-status-success-fg);
}
.ui-switch:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-bg), 0 0 0 4px var(--color-focus);
}
.ui-switch:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.ui-switch-thumb {
  width: 1.125rem;
  height: 1.125rem;
  border-radius: 9999px;
  background: var(--color-secondary);
  box-shadow: var(--shadow-sm);
  transition: transform 150ms;
}
.ui-switch[aria-checked='true'] .ui-switch-thumb {
  transform: translateX(1.25rem);
}
@media (prefers-reduced-motion: reduce) {
  .ui-switch,
  .ui-switch-thumb {
    transition: none;
  }
}
</style>
