<script setup lang="ts">
/**
 * #42 P4 step 4 (lead r81): a report's cost centre and project filter (the
 * P&L and the GL). Each select: All, None set (the rows without one; the
 * views take one at a time, so choosing it on one clears it on the
 * other), or a name. Every centre is offered, in the tree's order (a group
 * takes the centres under it; disabled ones still have history), and every
 * project. Left out when the company has neither.
 */
import { computed } from 'vue';
import {
  dimensionSelectValue,
  withDimensionSelect,
  type Dim,
  type DimensionQuery,
  type filterOptions,
} from '../lib/dimensions';
import { t } from '../lib/session';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  query: DimensionQuery;
  options: ReturnType<typeof filterOptions>;
  idBase: string;
}>();
const emit = defineEmits<{ (e: 'change', q: DimensionQuery): void }>();
const pad = (depth: number) => '  '.repeat(depth);
const marks = (o: { isGroup?: boolean; disabled: boolean; status?: string }) =>
  [
    o.isGroup ? t('dims.group') : '',
    o.status === 'closed' ? t('dims.closed') : '',
    o.disabled ? t('dims.disabled') : '',
  ]
    .filter(Boolean)
    .join(', ');
const labelOf = (name: string, m: string) => (m ? `${name} (${m})` : name);
const any = computed(
  () => props.options.costCenters.length || props.options.projects.length
);
const change = (dim: Dim, value: string) =>
  emit('change', withDimensionSelect(props.query, dim, value));
</script>

<template>
  <div
    v-if="any"
    class="flex flex-wrap items-end gap-3 min-w-0 max-w-full"
    data-test="dim-filter"
  >
    <div v-if="options.costCenters.length" class="space-y-1 min-w-0 max-w-full">
      <Label :for="`${idBase}-cc`">{{ t('report.costCenter') }}</Label>
      <Select
        :id="`${idBase}-cc`"
        :model-value="dimensionSelectValue(query, 'costCenter')"
        data-test="dim-filter-cost-center"
        @update:model-value="change('costCenter', $event)"
      >
        <option value="">{{ t('report.dimAll') }}</option>
        <option value="@none">{{ t('report.dimNone') }}</option>
        <option
          v-for="c in options.costCenters"
          :key="c.name"
          :value="`=${c.name}`"
        >
          {{ pad(c.depth) + labelOf(c.name, marks(c)) }}
        </option>
      </Select>
    </div>
    <div v-if="options.projects.length" class="space-y-1 min-w-0 max-w-full">
      <Label :for="`${idBase}-pj`">{{ t('report.project') }}</Label>
      <Select
        :id="`${idBase}-pj`"
        :model-value="dimensionSelectValue(query, 'project')"
        data-test="dim-filter-project"
        @update:model-value="change('project', $event)"
      >
        <option value="">{{ t('report.dimAll') }}</option>
        <option value="@none">{{ t('report.dimNone') }}</option>
        <option
          v-for="p in options.projects"
          :key="p.name"
          :value="`=${p.name}`"
        >
          {{ labelOf(p.name, marks(p)) }}
        </option>
      </Select>
    </div>
  </div>
</template>
