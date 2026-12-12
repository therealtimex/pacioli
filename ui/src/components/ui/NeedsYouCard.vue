<script setup lang="ts">
/**
 * G3 S8 (D2, audit finding 1): one thing that needs the owner, on Home.
 * It has:
 *
 * - an icon and a short title ("1 approval waiting");
 * - one headline figure or date in the figure size (`figure`, and its
 *   `unit` beside it, smaller: "35,790,000 VND", "2026-12-20 due");
 * - one line of detail (who, since when, why);
 * - one action, the card's only link ("Review it →"). Its name for a
 *   screen reader adds the title ("Review it: 1 approval waiting"), so a
 *   list of the page's links still says which card each one is.
 *
 * The card itself is not a link. `tone="attention"` marks a date passed or
 * near with a warn edge and icon; the detail says so in words too, never
 * colour alone. NeedsYou lays out up to four of them; a page uses that.
 *
 * It has no words of its own but the action's name: the page passes them,
 * translated.
 */
import type { RouteLocationRaw } from 'vue-router';
import { t } from '../../lib/session';
import Card from './Card.vue';
import Icon from './Icon.vue';
import type { IconName } from './types';

withDefaults(
  defineProps<{
    icon: IconName;
    title: string;
    /** The one figure or date: "35,790,000", "2026-12-20". */
    figure?: string;
    /** What the figure is in or means, beside it: "VND", "open items". */
    unit?: string;
    detail: string;
    /** The action's words: "Review it". */
    action: string;
    /** Where the action goes. */
    to: RouteLocationRaw;
    tone?: 'default' | 'attention';
    /** The element: `li` inside NeedsYou's list. */
    as?: string;
  }>(),
  { figure: '', unit: '', tone: 'default', as: 'div' }
);
</script>

<template>
  <Card
    :as="as"
    class="ui-needs-card"
    :data-tone="tone === 'attention' ? 'attention' : undefined"
    data-test="needs-you-card"
  >
    <div class="ui-needs-card-top">
      <span class="ui-needs-card-icon"><Icon :name="icon" /></span>
      <h3 class="ui-needs-card-title">{{ title }}</h3>
    </div>
    <p v-if="figure" class="ui-needs-card-figure" data-test="needs-you-figure">
      <span class="ui-needs-card-amount tnum">{{ figure }}</span
      ><template v-if="unit"
        >{{ ' ' }}<span class="ui-needs-card-unit">{{ unit }}</span></template
      >
    </p>
    <p class="ui-needs-card-detail">{{ detail }}</p>
    <router-link
      :to="to"
      class="link ui-needs-card-action"
      :aria-label="t('needsYou.actionName', { action, title })"
      data-test="needs-you-action"
      >{{ action }}<span aria-hidden="true">{{ ' ' }}→</span></router-link
    >
  </Card>
</template>

<style>
.ui-needs-card {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
  padding: 1rem;
  list-style: none;
}
/* A date passed or near: a warn edge, and the icon in warn colours. */
.ui-needs-card[data-tone='attention'] {
  border-left: 4px solid var(--color-status-warn-border);
}
.ui-needs-card-top {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  margin-bottom: 0.25rem;
}
.ui-needs-card-icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: var(--radius-md);
  background: var(--color-accent-subtle);
  color: var(--color-accent-text);
}
.ui-needs-card-icon .ui-icon {
  width: 1.25rem;
  height: 1.25rem;
  vertical-align: 0;
}
.ui-needs-card[data-tone='attention'] .ui-needs-card-icon {
  background: var(--color-status-warn-surface);
  color: var(--color-status-warn-fg);
}
.ui-needs-card-title {
  min-width: 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
/* The figure size (Figures): the amount stays whole; its unit may wrap. */
.ui-needs-card-figure {
  font-size: var(--type-figure);
  font-weight: 600;
  line-height: 1.25;
}
.ui-needs-card-amount {
  white-space: nowrap;
}
.ui-needs-card-unit {
  font-size: 0.875rem;
  font-weight: 400;
  color: var(--color-text-muted);
}
.ui-needs-card-detail {
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
.ui-needs-card-action {
  align-self: flex-start;
  margin-top: auto;
  padding-top: 0.5rem;
  font-weight: 600;
}
</style>
