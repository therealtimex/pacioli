<script setup lang="ts">
/**
 * #42 P4 step 3 (lead r81): a draft line's cost centre and project, under
 * the line's other fields. Each picker offers only what a line can take
 * (lib/dimensions pickerOptions: enabled leaf centres, open and enabled
 * projects) and is left out when there is nothing to offer. Blank: the
 * cost centre is the core's default (the item's, else the account's), the
 * project none. The core's refusal shows at the field (`<prefix>.costCenter`).
 * One item can't be split between centres on one document; the form says
 * so at the item, and nothing here offers a split.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  /** The line's field path: `lines[2]`, `items[0]`. */
  prefix: string;
  /** The element ids' stem: `je-3`, `inv-0`. */
  idBase: string;
  costCenter?: string;
  project?: string;
  options: { costCenters: string[]; projects: string[] };
  /** The words for an issue at a field, '' for none. */
  issue: (field: string) => string;
  /**
   * ui r184 (issue 104 P6; Product/UX words-104 P2): show the project field
   * even with none to choose: an association's reserve spending must name
   * its component, and the refusal says "Choose it in Component".
   */
  alwaysProject?: boolean;
}>();
const showProject = computed(
  () => props.options.projects.length > 0 || !!props.alwaysProject
);
/**
 * Product/UX words-r184 Q1/Q2: under an association's Component, when
 * it's needed; with none yet, who adds them (the page can't).
 */
const projectHelp = computed(() =>
  props.alwaysProject
    ? [
        t('draft.dims.componentHelp'),
        ...(props.options.projects.length
          ? []
          : [t('draft.dims.componentsNoneYet')]),
      ]
    : []
);
const projectDescribedBy = computed(
  () =>
    [
      ...projectHelp.value.map((_, i) => `${props.idBase}-pj-help-${i}`),
      ...(props.issue(f('project')) ? [`${props.idBase}-pj-error`] : []),
    ].join(' ') || undefined
);
const emit = defineEmits<{
  (e: 'update:costCenter', v: string): void;
  (e: 'update:project', v: string): void;
}>();
const f = (name: 'costCenter' | 'project') => `${props.prefix}.${name}`;
</script>

<template>
  <div
    v-if="options.costCenters.length || showProject"
    class="draft-line-pick"
    data-test="line-pick"
  >
    <div
      v-if="options.costCenters.length"
      class="space-y-1"
      :data-field="f('costCenter')"
    >
      <Label :for="`${idBase}-cc`">{{ t('draft.col.costCenter') }}</Label>
      <Select
        :id="`${idBase}-cc`"
        class="w-full"
        :model-value="costCenter ?? ''"
        :aria-invalid="Boolean(issue(f('costCenter')))"
        data-test="line-pick-cost-center"
        @update:model-value="emit('update:costCenter', $event)"
      >
        <option value="">{{ t('draft.dims.costCenterDefault') }}</option>
        <option v-for="c in options.costCenters" :key="c" :value="c">
          {{ c }}
        </option>
      </Select>
      <FieldError v-if="issue(f('costCenter'))" :field="f('costCenter')">{{
        issue(f('costCenter'))
      }}</FieldError>
    </div>
    <div v-if="showProject" class="space-y-1" :data-field="f('project')">
      <Label :for="`${idBase}-pj`">{{ t('draft.col.project') }}</Label>
      <Select
        :id="`${idBase}-pj`"
        class="w-full"
        :model-value="project ?? ''"
        :aria-invalid="Boolean(issue(f('project')))"
        :aria-describedby="projectDescribedBy"
        data-test="line-pick-project"
        @update:model-value="emit('update:project', $event)"
      >
        <option value="">{{ t('draft.dims.projectNone') }}</option>
        <option v-for="p in options.projects" :key="p" :value="p">
          {{ p }}
        </option>
      </Select>
      <HelpText
        v-for="(line, i) in projectHelp"
        :id="`${idBase}-pj-help-${i}`"
        :key="i"
        data-test="line-pick-project-help"
        >{{ line }}</HelpText
      >
      <FieldError
        v-if="issue(f('project'))"
        :id="`${idBase}-pj-error`"
        :field="f('project')"
        >{{ issue(f('project')) }}</FieldError
      >
    </div>
  </div>
</template>

<style>
/* Under the line's other fields, the whole row wide; side by side from
   640 px of the page's content, not of the window (docs/design.md,
   Widths). */
.draft-line-pick {
  display: grid;
  gap: 0.75rem;
  grid-column: 1 / -1;
}
@container content (min-width: 640px) {
  .draft-line-pick {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}
</style>
