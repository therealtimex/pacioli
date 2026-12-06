<script setup lang="ts">
/** RealTimeX's EmptyState (compact): an icon, what is empty, and what to do. */
import Icon from './Icon.vue';
import type { IconName } from './types';

withDefaults(defineProps<{ icon?: IconName; compact?: boolean }>(), {
  icon: 'folder-open',
  compact: true,
});
</script>

<template>
  <div class="ui-empty" :data-compact="compact || undefined">
    <Icon :name="icon" class="ui-empty-icon" />
    <div>
      <p class="ui-empty-title"><slot /></p>
      <p v-if="$slots.description" class="ui-empty-description">
        <slot name="description" />
      </p>
    </div>
  </div>
</template>

<style>
.ui-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  text-align: center;
  overflow-wrap: anywhere;
  min-height: 420px;
  padding: 4rem 0;
}
.ui-empty[data-compact] {
  min-height: 0;
  padding: 2.5rem 0;
}
.ui-empty-icon {
  width: 2.5rem;
  height: 2.5rem;
  color: var(--color-text-muted);
}
.ui-empty-title {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-text);
}
.ui-empty-description {
  margin-top: 0.25rem;
  max-width: 28rem;
  font-size: 0.875rem;
  color: var(--color-text-muted);
}
</style>
