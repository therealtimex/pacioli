<script setup lang="ts">
/**
 * G3 S4 (D5): how much a message asks of the owner, said one of three ways
 * (docs/design.md, Notices). Alert stays the box; Notice picks the level.
 *
 * - `stop`: the owner can't go on, or data is at risk. Alert's error tone,
 *   announced as Alert announces it (role alert). It leads the page,
 *   directly under PageHeader, and a page has at most one.
 * - `attention`: something to do soon. Alert's warn tone, announced the
 *   same way, at the item it concerns (in its card or section), never at
 *   the top of the page.
 * - `note`: a fact that explains what is shown. One muted line with the
 *   info icon and no box; plain text, not announced.
 *
 * The `action` slot holds the one link or button that deals with it.
 *
 * Task ga8 (issue 169, Product/UX ga8 ask 1 Q2): the `title` slot, with
 * the `title` prop as its fallback, so a title can keep its values whole
 * (WholeText) as body text can. A title given as the prop is drawn by the
 * line that always drew it, so every existing use renders as before.
 */
import Alert from './Alert.vue';
import Icon from './Icon.vue';

defineProps<{
  level: 'stop' | 'attention' | 'note';
  /** A stop's or an attention's first line, in bold. */
  title?: string;
}>();
</script>

<template>
  <Alert
    v-if="level !== 'note'"
    :tone="level === 'stop' ? 'error' : 'warn'"
    class="ui-notice"
    :data-level="level"
  >
    <p v-if="$slots.title" class="ui-notice-title"><slot name="title" /></p>
    <p v-else-if="title" class="ui-notice-title">{{ title }}</p>
    <slot />
    <div v-if="$slots.action" class="ui-notice-action">
      <slot name="action" />
    </div>
  </Alert>
  <p v-else class="ui-notice-note" data-level="note">
    <Icon name="info" class="ui-notice-note-icon" />
    <span class="ui-notice-note-text"
      ><slot /><template v-if="$slots.action"
        >{{ ' ' }}<slot name="action" /></template
    ></span>
  </p>
</template>

<style>
.ui-notice-title {
  font-weight: 600;
}
.ui-notice-action {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.75rem;
}
.ui-notice-note {
  display: flex;
  align-items: flex-start;
  gap: 0.375rem;
  font-size: 0.875rem;
  line-height: 1.25rem;
  color: var(--color-text-muted);
}
.ui-notice-note-icon {
  margin-top: 0.125rem;
}
.ui-notice-note-text {
  min-width: 0;
  overflow-wrap: break-word;
}
</style>
