<script setup lang="ts">
/**
 * #42: a line's cost centre and project, each only when set, under the line
 * it belongs to (an invoice item, a journal line, a stock line, an order
 * line, a posting row). On an approval they come from the stored snapshot,
 * so they are what is approved (#42 P2: in the posting content only when
 * set). Nothing is rendered for a line with neither.
 */
import { computed } from 'vue';
import { dimensionsOf } from '../lib/view';
import { t } from '../lib/session';

const props = defineProps<{ row: Record<string, unknown> | object }>();
const dims = computed(() => dimensionsOf(props.row as Record<string, unknown>));
</script>

<template>
  <span
    v-if="dims.costCenter || dims.project"
    class="block text-xs text-text-muted"
    data-test="line-dimensions"
    ><span v-if="dims.costCenter" data-test="line-cost-center">{{
      t('dims.costCenter', { name: dims.costCenter })
    }}</span
    ><template v-if="dims.costCenter && dims.project">{{ ' · ' }}</template
    ><span v-if="dims.project" data-test="line-project">{{
      t('dims.project', { name: dims.project })
    }}</span></span
  >
</template>
