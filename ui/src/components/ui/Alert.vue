<script setup lang="ts">
/**
 * RealTimeX's Alert: a bordered box in a status colour, with its icon.
 * Pacioli's tones: error (danger), warn (warning), info, ok (success).
 * Errors and warnings are announced (role alert); the rest are a status.
 */
import { computed } from 'vue';
import Icon from './Icon.vue';
import type { IconName } from './types';

const props = defineProps<{ tone: 'error' | 'warn' | 'info' | 'ok' }>();
const ICON: Record<typeof props.tone, IconName> = {
  error: 'warning-circle',
  warn: 'warning',
  info: 'info',
  ok: 'check-circle',
};
const icon = computed(() => ICON[props.tone]);
</script>

<template>
  <div
    class="ui-alert"
    :role="tone === 'error' || tone === 'warn' ? 'alert' : 'status'"
    :data-tone="tone"
  >
    <Icon :name="icon" class="ui-alert-icon" />
    <div class="ui-alert-body"><slot /></div>
  </div>
</template>

<style>
.ui-alert {
  position: relative;
  width: 100%;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: 1rem;
  font-size: 0.875rem;
  line-height: 1.25rem;
  background: var(--color-bg);
  color: var(--color-text);
}
.ui-alert-icon {
  position: absolute;
  left: 1rem;
  top: 1.125rem;
}
.ui-alert-body {
  padding-left: 1.75rem;
  min-width: 0;
  overflow-wrap: break-word;
}
.ui-alert[data-tone='info'] {
  border-color: var(--color-status-info-border);
  background: var(--color-status-info-surface);
  color: var(--color-status-info-fg);
}
.ui-alert[data-tone='ok'] {
  border-color: var(--color-status-success-border);
  background: var(--color-status-success-surface);
  color: var(--color-status-success-fg);
}
.ui-alert[data-tone='warn'] {
  border-color: var(--color-status-warn-border);
  background: var(--color-status-warn-surface);
  color: var(--color-status-warn-fg);
}
.ui-alert[data-tone='error'] {
  border-color: var(--color-status-danger-border);
  background: var(--color-status-danger-surface);
  color: var(--color-status-danger-fg);
}
</style>
