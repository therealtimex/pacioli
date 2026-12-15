<script setup lang="ts">
/**
 * G3 S8 (D2): where the books are, in one band under Needs you on Home:
 * up to four facts (books closed to, bank reconciled to, the next filing,
 * the agent's last post). Each is an icon, a label, a value and a small
 * line under it.
 *
 * A fact that is behind (`warn`: "November still open") shows the warning
 * icon and its line in the warn colour, and says so in words. A normal
 * fact is never red or amber.
 *
 * Four a row from 960 px of content, two from 480, one a row below that
 * (a phone). The band is a region named "Where your books are".
 *
 * A fact may lead somewhere (`to`, with its words in `link`, task hm6):
 * Month end, the Bank page, Agent activity. One link under the fact.
 */
import type { RouteLocationRaw } from 'vue-router';
import { t } from '../../lib/session';
import Card from './Card.vue';
import Icon from './Icon.vue';
import type { IconName } from './types';

/** One fact of the band. */
export interface StatusItem {
  key: string;
  icon: IconName;
  label: string;
  /** The fact: "To 2026-10-31". */
  value: string;
  /** The small line under it: why, or what it is about. */
  note?: string;
  /** Behind: the warning icon and the line in the warn colour. */
  warn?: boolean;
  /** Where the fact leads (task hm6), and the link's words. */
  to?: RouteLocationRaw;
  link?: string;
}

withDefaults(
  defineProps<{
    items: StatusItem[];
    /** The region's name, if not "Where your books are". */
    label?: string;
  }>(),
  { label: '' }
);
</script>

<template>
  <Card
    class="ui-status-band"
    :aria-label="label || t('statusBand.label')"
    data-test="status-band"
  >
    <dl class="ui-status-band-list">
      <div
        v-for="s in items"
        :key="s.key"
        class="ui-status-item"
        :data-warn="s.warn || undefined"
        :data-key="s.key"
        data-test="status-item"
      >
        <dt class="ui-status-item-label">
          <Icon :name="s.warn ? 'warning' : s.icon" class="ui-status-icon" />
          <span>{{ s.label }}</span>
        </dt>
        <dd class="ui-status-item-value tnum">{{ s.value }}</dd>
        <dd v-if="s.note" class="ui-status-item-note">{{ s.note }}</dd>
        <dd v-if="s.to && s.link" class="ui-status-item-link">
          <router-link :to="s.to" class="link" data-test="status-item-link">{{
            s.link
          }}</router-link>
        </dd>
      </div>
    </dl>
  </Card>
</template>

<style>
.ui-status-band {
  padding: 1rem;
}
.ui-status-band-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem 1.5rem;
}
@container content (min-width: 480px) {
  .ui-status-band-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@container content (min-width: 960px) {
  .ui-status-band-list {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.ui-status-item {
  min-width: 0;
}
.ui-status-item-label {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-text-muted);
}
.ui-status-icon {
  flex: none;
  vertical-align: 0;
}
.ui-status-item-value {
  margin-top: 0.125rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.ui-status-item-note,
.ui-status-item-link {
  font-size: 0.875rem;
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
/* Behind: the icon and its line in the warn colour, with the words. */
.ui-status-item[data-warn] .ui-status-icon,
.ui-status-item[data-warn] .ui-status-item-note {
  color: var(--color-status-warn-fg);
}
</style>
