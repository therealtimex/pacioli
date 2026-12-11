<script setup lang="ts">
/**
 * #90 (the "#90 contract" §2): a journal line's donor restriction, for a
 * company on the US nonprofit pack, on an income or net assets line
 * (lib/restrictions offersRestriction). The options are the restrictions
 * that aren't retired; blank means without donor restrictions. The core's
 * refusal shows here (`<prefix>.donorRestriction`), in words.
 */
import { t } from '../lib/session';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  /** The line's field path: `lines[2]`. */
  prefix: string;
  /** The element id's stem: `je-3`. */
  idBase: string;
  modelValue?: string;
  options: string[];
  /** The words for an issue at a field, '' for none. */
  issue: (field: string) => string;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();
const field = () => `${props.prefix}.donorRestriction`;
</script>

<template>
  <div class="draft-line-restriction" :data-field="field()">
    <div class="space-y-1">
      <Label :for="`${idBase}-dr`">{{ t('draft.col.donorRestriction') }}</Label>
      <Select
        :id="`${idBase}-dr`"
        class="w-full"
        :model-value="modelValue ?? ''"
        :aria-invalid="Boolean(issue(field()))"
        :aria-describedby="issue(field()) ? `${idBase}-dr-error` : undefined"
        data-test="line-pick-restriction"
        @update:model-value="emit('update:modelValue', $event)"
      >
        <option value="">{{ t('draft.restrictionNone') }}</option>
        <option v-for="o in options" :key="o" :value="o">{{ o }}</option>
      </Select>
      <FieldError
        v-if="issue(field())"
        :id="`${idBase}-dr-error`"
        :field="field()"
        >{{ issue(field()) }}</FieldError
      >
    </div>
  </div>
</template>

<style>
/* Under the line's other fields, the whole row wide; half of it from 640 px. */
.draft-line-restriction {
  grid-column: 1 / -1;
}
@media (min-width: 640px) {
  .draft-line-restriction {
    max-width: 50%;
  }
}
</style>
