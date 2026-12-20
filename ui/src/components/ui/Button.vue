<script setup lang="ts">
/**
 * RealTimeX's Button: variants primary (the default), destructive, outline,
 * secondary, ghost and link; sizes default (40 px), sm (36), lg (44) and
 * icon. Disabled looks the same in every variant. `loading` keeps focus on
 * the button while blocking activation and showing a spinner. With `to` it is a
 * router link that looks like a button.
 */
import type { RouteLocationRaw } from 'vue-router';
import Icon from './Icon.vue';

const props = withDefaults(
  defineProps<{
    variant?:
      | 'primary'
      | 'destructive'
      | 'outline'
      | 'secondary'
      | 'ghost'
      | 'link';
    size?: 'default' | 'sm' | 'lg' | 'icon';
    type?: 'button' | 'submit';
    disabled?: boolean;
    loading?: boolean;
    to?: RouteLocationRaw;
  }>(),
  {
    variant: 'primary',
    size: 'default',
    type: 'button',
    disabled: false,
    loading: false,
    to: undefined,
  }
);

function onClick(event: MouseEvent) {
  if (!props.loading) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}
</script>

<template>
  <router-link
    v-if="to !== undefined"
    :to="to"
    class="ui-btn"
    :data-variant="variant"
    :data-size="size"
    ><slot
  /></router-link>
  <button
    v-else
    :type="type"
    class="ui-btn"
    :data-variant="variant"
    :data-size="size"
    :disabled="disabled"
    :aria-disabled="loading || undefined"
    :aria-busy="loading || undefined"
    :data-loading="loading || undefined"
    v-on="loading ? { click: onClick } : {}"
  >
    <Icon v-if="loading" name="spinner" />
    <slot />
  </button>
</template>

<style>
.ui-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  /* Task gp3 (Product/UX confirm-nowrap S4): one line while the words fit
     the Button's container; wider than it (a phone at 200% zoom), they wrap
     between words, never mid-word, and the page doesn't scroll sideways.
     It never shrinks beside other controls in a row (flex-shrink 0), so
     a tight row keeps it on one line as before: only `max-width: 100%`
     makes it wrap. The heights are minimums: two lines grow it. */
  white-space: normal;
  overflow-wrap: normal;
  text-align: center;
  max-width: 100%;
  flex-shrink: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  font-size: 0.875rem;
  line-height: 1.25rem;
  font-weight: 500;
  min-height: 2.5rem;
  padding: 0.5rem 1rem;
  cursor: pointer;
  text-decoration: none;
  transition-property: color, background-color, border-color;
  transition-duration: 150ms;
  background: var(--color-accent);
  color: var(--color-accent-fg);
}
/* Task gp3 (the sweep): in a table cell a column's width comes from its
   content's narrowest, so a Button there would be squeezed onto two lines
   at normal sizes. It keeps one line, as before; a table wider than its box
   scrolls inside it. Where the table becomes cards (styles.css, each
   tbl-cards class), its cells are blocks and the Button wraps again. */
:is(td, th) .ui-btn {
  white-space: nowrap;
}
.ui-btn:hover {
  background: var(--color-accent-hover);
}
.ui-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-bg), 0 0 0 4px var(--color-focus);
}
.ui-btn[data-size='sm'] {
  min-height: 2.25rem;
  padding: 0.25rem 0.75rem;
}
.ui-btn[data-size='lg'] {
  min-height: 2.75rem;
  padding: 0.25rem 2rem;
}
.ui-btn[data-size='icon'] {
  width: 2.5rem;
  height: 2.5rem;
  padding: 0;
}
.ui-btn[data-variant='destructive'] {
  background: var(--color-destructive);
  color: var(--color-destructive-fg);
}
.ui-btn[data-variant='destructive']:hover {
  background: color-mix(in srgb, var(--color-destructive) 90%, transparent);
}
.ui-btn[data-variant='outline'] {
  border-color: var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
}
.ui-btn[data-variant='outline']:hover,
.ui-btn[data-variant='ghost']:hover {
  background: var(--color-chrome-hover);
  color: var(--color-text);
}
.ui-btn[data-variant='secondary'] {
  background: var(--color-secondary);
  color: var(--color-text);
}
.ui-btn[data-variant='secondary']:hover {
  background: color-mix(in srgb, var(--color-secondary) 80%, transparent);
}
.ui-btn[data-variant='ghost'] {
  background: transparent;
  color: var(--color-text-muted);
}
.ui-btn[data-variant='link'] {
  background: transparent;
  color: var(--color-accent-text);
  text-underline-offset: 4px;
}
.ui-btn[data-variant='link']:hover {
  background: transparent;
  text-decoration: underline;
}
.ui-btn:disabled,
.ui-btn:disabled:hover,
.ui-btn[aria-disabled='true'],
.ui-btn[aria-disabled='true']:hover {
  cursor: not-allowed;
  border-color: var(--color-border);
  background: var(--color-bg);
  color: var(--color-text-muted);
}
</style>
