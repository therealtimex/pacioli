<script setup lang="ts">
/** Who decided, as recorded: "Human: Demo Approver" or "Delegate: pacioli-lead". */
import { computed } from 'vue';
import { decisionLabel } from '../lib/view';
import { t } from '../lib/session';

const props = defineProps<{
  decision: { approverKind: string; approverId: string };
}>();
const label = computed(() => decisionLabel(props.decision));
</script>

<template>
  <span
    class="
      inline-block
      rounded
      border
      px-2
      py-0.5
      text-xs
      font-semibold
      break-words
    "
    :class="
      label.kind === 'delegate'
        ? 'bg-purple-100 text-purple-900 border-purple-300'
        : 'bg-blue-50 text-blue-900 border-blue-200'
    "
    :data-kind="label.kind"
    data-test="decider-label"
    >{{ t('decision.label', { kind: t(label.key), id: label.id }) }}</span
  >
</template>
