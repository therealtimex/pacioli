<script setup lang="ts">
/**
 * Who decided, as recorded: "Human: Demo Approver" or "Delegate:
 * pacioli-lead". The two must differ at a glance, not by the word alone:
 * a Human is the human role (accent, solid border, a person); a Delegate is
 * the machine role (violet, dashed border, a shield). docs/design.md, "Roles".
 */
import { computed } from 'vue';
import { decisionLabel } from '../lib/view';
import { t } from '../lib/session';
import Badge from './ui/Badge.vue';
import Icon from './ui/Icon.vue';

const props = defineProps<{
  decision: { approverKind: string; approverId: string };
}>();
const label = computed(() => decisionLabel(props.decision));
const delegate = computed(() => label.value.kind === 'delegate');
</script>

<template>
  <Badge
    :variant="delegate ? 'agent' : 'human'"
    :dashed="delegate"
    :data-kind="label.kind"
    data-test="decider-label"
  >
    <Icon :name="delegate ? 'shield' : 'user'" />
    <span>{{ t('decision.label', { kind: t(label.key), id: label.id }) }}</span>
  </Badge>
</template>
