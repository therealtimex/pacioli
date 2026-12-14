<script setup lang="ts">
/**
 * G3 S1: a list's filters, in one place and one way. The filters are the
 * page's own controls in the slot (PeriodPicker, a search Input, Selects),
 * each with its label; the page keeps their values in the address.
 *
 * - Wide (the page's content 640 px and up): the filters in one row that
 *   wraps.
 * - Narrow (content under 640 px: a phone, the 560 px panel): a "Filters" button, with how many
 *   are set, opens and closes them in place (aria-expanded), so the list
 *   starts on the first screen.
 * - "Clear filters" shows only while a filter is set (`active` > 0) and
 *   emits `clear`: the page resets its filters (and its page).
 * - `expanded` (task gp1, issue 149, Product/UX ga2 S4-4): while it is
 *   true, narrow, the filters open themselves, because a filter is the
 *   way out (an empty period: "pick another period"). The Filters button
 *   still closes them; they open again the next time it turns true.
 *
 * Filter dates are the page's PeriodPicker or DateField, in the session's
 * date format (lib/format.ts).
 */
import { ref, watch } from 'vue';
import { num } from '../../lib/format';
import { t, tn } from '../../lib/session';
import Badge from './Badge.vue';
import Button from './Button.vue';

const props = withDefaults(
  defineProps<{
    /** How many filters are set (not at their "any" value). */
    active?: number;
    /** Prefix for the ids (two bars on a page need two). */
    idBase?: string;
    /** Narrow: open the filters while this is true (a filter is the way
     * out of what the page shows, e.g. an empty period). */
    expanded?: boolean;
  }>(),
  { active: 0, idBase: 'filters', expanded: false }
);
const emit = defineEmits<{ (e: 'clear'): void }>();
const open = ref(props.expanded);
watch(
  () => props.expanded,
  (now) => {
    if (now) open.value = true;
  }
);
</script>

<template>
  <div class="ui-filter-bar" data-test="filter-bar">
    <Button
      class="ui-filter-bar-toggle"
      variant="outline"
      size="sm"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="`${idBase}-fields`"
      data-test="filters-toggle"
      @click="open = !open"
      >{{ t('filters.toggle')
      }}<template v-if="active"
        >{{ ' '
        }}<Badge size="compact" aria-hidden="true">{{ num(active) }}</Badge
        ><span class="sr-only"
          >{{ ' ' }}{{ tn('filters.set', active) }}</span
        ></template
      ></Button
    >
    <div
      :id="`${idBase}-fields`"
      class="ui-filter-bar-fields"
      role="group"
      :aria-label="t('filters.toggle')"
      :data-open="open || undefined"
      data-test="filters-fields"
    >
      <slot />
      <Button
        v-if="active"
        class="ui-filter-bar-clear"
        variant="link"
        size="sm"
        data-test="filters-clear"
        @click="emit('clear')"
        >{{ t('gl.clear') }}</Button
      >
    </div>
  </div>
</template>

<style>
.ui-filter-bar {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.75rem;
  min-width: 0;
}
.ui-filter-bar > .ui-filter-bar-toggle {
  display: none;
}
.ui-filter-bar-fields {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.75rem 1rem;
  min-width: 0;
  max-width: 100%;
}
/* By the page's content width, not the window's (docs/design.md, Widths). */
@container content (max-width: 639px) {
  .ui-filter-bar > .ui-filter-bar-toggle {
    display: inline-flex;
  }
  /* One column, single-line: a wrapping column would size its line to
     the widest control (a select's longest option) and push it past the
     page. */
  .ui-filter-bar-fields {
    flex-direction: column;
    flex-wrap: nowrap;
    align-items: stretch;
    width: 100%;
  }
  .ui-filter-bar-fields:not([data-open]) {
    display: none;
  }
  .ui-filter-bar-clear {
    align-self: flex-start;
  }
}
</style>
