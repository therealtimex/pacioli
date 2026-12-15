<script setup lang="ts">
/**
 * G3 S8 (D2): what needs the owner, at the top of Home: the heading
 * "Needs you", then up to four NeedsYouCards, most urgent first (the
 * page orders them; a fifth and later are left out). Two a row from
 * 640 px of content (2×2 at 1280), one a row below that.
 *
 * With nothing to show, one plain line ("Nothing needs you right now.")
 * and no empty grid; never while a read failed (`incomplete`, task hm6):
 * Pacioli doesn't know then. The default slot goes under the cards: the
 * page's "couldn't check" line, a notice about this section.
 *
 * Issue 168 (task cur2, Product/UX cur2 ask 2): the `first` slot goes under
 * the heading, before the cards: an attention about the whole company. While
 * it shows something, "Nothing needs you right now." doesn't: it does.
 */
import { Comment, computed, useSlots } from 'vue';
import type { VNode } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import { t } from '../../lib/session';
import Icon from './Icon.vue';
import NeedsYouCard from './NeedsYouCard.vue';
import type { IconName } from './types';

/** One card: NeedsYouCard's props, and a key. */
export interface NeedsYouItem {
  key: string;
  icon: IconName;
  title: string;
  figure?: string;
  unit?: string;
  detail: string;
  action: string;
  to: RouteLocationRaw;
  tone?: 'default' | 'attention';
}

const props = withDefaults(
  defineProps<{
    items: NeedsYouItem[];
    /** The heading's id (one strip a page). */
    headingId?: string;
    /** A read failed: no "Nothing needs you" line (task hm6). */
    incomplete?: boolean;
  }>(),
  { headingId: 'needs-you-heading', incomplete: false }
);
const shown = computed(() => props.items.slice(0, 4));
const slots = useSlots();
/** The `first` slot renders something (not only a v-if's placeholder). */
const firstShown = () =>
  (slots.first?.() ?? []).some((v: VNode) => v.type !== Comment);
</script>

<template>
  <section
    class="ui-needs-you"
    :aria-labelledby="headingId"
    data-test="needs-you"
  >
    <h2 :id="headingId" class="ui-needs-you-heading" tabindex="-1">
      {{ t('needsYou.heading') }}
    </h2>
    <slot name="first" />
    <ul v-if="shown.length" class="ui-needs-you-grid" role="list">
      <NeedsYouCard
        v-for="n in shown"
        :key="n.key"
        :data-key="n.key"
        as="li"
        :icon="n.icon"
        :title="n.title"
        :figure="n.figure"
        :unit="n.unit"
        :detail="n.detail"
        :action="n.action"
        :to="n.to"
        :tone="n.tone"
      />
    </ul>
    <p
      v-else-if="!incomplete && !firstShown()"
      class="ui-needs-you-none"
      data-test="needs-you-none"
    >
      <Icon name="check-circle" class="ui-needs-you-none-icon" />
      <span>{{ t('needsYou.none') }}</span>
    </p>
    <slot />
  </section>
</template>

<style>
.ui-needs-you {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.ui-needs-you-heading {
  font-size: var(--type-section);
  font-weight: 600;
}
.ui-needs-you-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.75rem;
}
@container content (min-width: 640px) {
  .ui-needs-you-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.ui-needs-you-none {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
}
.ui-needs-you-none-icon {
  flex: none;
  margin-top: 0.25rem;
  color: var(--color-status-success-fg);
}
</style>
