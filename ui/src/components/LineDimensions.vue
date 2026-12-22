<script setup lang="ts">
/**
 * #42: a line's cost centre and project, each only when set, under the line
 * it belongs to (an invoice item, a journal line, a stock line, an order
 * line, a posting row). On an approval they come from the stored snapshot,
 * so they are what is approved (#42 P2: in the posting content only when
 * set). Nothing is rendered for a line with neither.
 *
 * #90 (core-dev-2 r116): a journal line's or a posting row's donor
 * restriction too, after them, signed only when set.
 *
 * Issue 265: what a cooperative's line is for, last, signed only when set.
 */
import { computed } from 'vue';
import { dimensionsOf } from '../lib/view';
import { t } from '../lib/session';

const PURPOSES = [
  'member-goods',
  'member-services',
  'member-produce',
  'member-brokering',
  'member-loan',
  'others',
  'fund',
];

const props = defineProps<{ row: Record<string, unknown> | object }>();
const dims = computed(() => dimensionsOf(props.row as Record<string, unknown>));
const anyDimension = computed(
  () => !!(dims.value.costCenter || dims.value.project)
);
/** One this build doesn't know shows as it is stored. */
const purpose = computed(() => {
  const p = dims.value.cooperativePurpose;
  if (!p) return '';
  return PURPOSES.includes(p) ? t(`dims.purpose.${p}`) : p;
});
</script>

<template>
  <span
    v-if="anyDimension || dims.donorRestriction || purpose"
    class="block text-xs text-text-muted"
    data-test="line-dimensions"
    ><span v-if="dims.costCenter" data-test="line-cost-center">{{
      t('dims.costCenter', { name: dims.costCenter })
    }}</span
    ><template v-if="dims.costCenter && dims.project">{{ ' · ' }}</template
    ><span v-if="dims.project" data-test="line-project">{{
      t('dims.project', { name: dims.project })
    }}</span
    ><template v-if="anyDimension && dims.donorRestriction">{{
      ' · '
    }}</template
    ><span v-if="dims.donorRestriction" data-test="line-donor-restriction">{{
      t('dims.donorRestriction', { name: dims.donorRestriction })
    }}</span
    ><template v-if="purpose && (anyDimension || dims.donorRestriction)">{{
      ' · '
    }}</template
    ><span v-if="purpose" data-test="line-purpose">{{ purpose }}</span></span
  >
</template>
