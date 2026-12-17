<script setup lang="ts">
/**
 * RealTimeX's Badge: a rounded label. Variants default, outline and the four
 * status colours (info, success, warning, danger); Pacioli adds the two role
 * colours (human, agent) for who decided or who speaks (docs/design.md).
 * An icon goes in the `icon` slot, before the words. `dashed` draws the border dashed: a Delegate, apart from a Human.
 */
withDefaults(
  defineProps<{
    variant?:
      | 'default'
      | 'outline'
      | 'info'
      | 'success'
      | 'warning'
      | 'danger'
      | 'human'
      | 'agent';
    size?: 'default' | 'compact';
    dashed?: boolean;
  }>(),
  { variant: 'default', size: 'default', dashed: false }
);
</script>

<template>
  <span
    class="ui-badge"
    :data-variant="variant"
    :data-size="size"
    :data-dashed="dashed || undefined"
    ><slot name="icon" /><span class="ui-badge-text"><slot /></span
  ></span>
</template>

<style>
.ui-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  max-width: 100%;
  border: 1px solid transparent;
  border-radius: 9999px;
  padding: 0.125rem 0.625rem;
  font-size: 0.75rem;
  line-height: 1rem;
  font-weight: 600;
  /* #75 task 75 v2 (S3 1): break-word, not anywhere: a word breaks only
     when it can't fit on a line of its own, so a table column takes the
     badge's longest word ("Do zafakturowania" at 1024, not "Do zafakturo /
     wania"), as Card and Dialog do for their tables. */
  overflow-wrap: break-word;
  background: var(--color-secondary);
  color: var(--color-text);
}
/* Issue 77 (task vn11): bare text can't shrink in a flex row, so a word longer
   than the line ran out of the badge (seen with Linux's wider fonts). The
   column of a table still takes the longest word. */
.ui-badge-text {
  min-width: 0;
}
.ui-badge[data-size='compact'] {
  height: 1rem;
  min-width: 1rem;
  justify-content: center;
  padding: 0 0.25rem;
  font-weight: 500;
  line-height: 1;
}
.ui-badge[data-variant='outline'] {
  border-color: var(--color-border);
  background: transparent;
}
.ui-badge[data-variant='info'] {
  border-color: var(--color-status-info-border);
  background: var(--color-status-info-surface);
  color: var(--color-status-info-fg);
}
.ui-badge[data-variant='success'] {
  border-color: var(--color-status-success-border);
  background: var(--color-status-success-surface);
  color: var(--color-status-success-fg);
}
.ui-badge[data-variant='warning'] {
  border-color: var(--color-status-warn-border);
  background: var(--color-status-warn-surface);
  color: var(--color-status-warn-fg);
}
.ui-badge[data-variant='danger'] {
  border-color: var(--color-status-danger-border);
  background: var(--color-status-danger-surface);
  color: var(--color-status-danger-fg);
}
.ui-badge[data-variant='human'] {
  border-color: var(--color-role-human-border);
  background: var(--color-role-human-surface);
  color: var(--color-role-human-fg);
}
.ui-badge[data-variant='agent'] {
  border-color: var(--color-role-agent-border);
  background: var(--color-role-agent-surface);
  color: var(--color-role-agent-fg);
}
.ui-badge[data-dashed] {
  border-style: dashed;
}
</style>
