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
const full = computed(() =>
  t('decision.label', { kind: t(label.value.key), id: label.value.id })
);
/**
 * Product/UX U1 review S2 2: the chip breaks between its words ("Human:"
 * and a name), never inside an id without spaces ("controller@scenario",
 * "delegate:spend-policy-v1"), not at its hyphens either. When the label
 * ends with such an id after a space (every language's "{kind}: {id}"),
 * the id is its own unbreakable piece; otherwise the label as it is.
 */
const split = computed(() => {
  const id = label.value.id;
  const text = full.value;
  if (!id || /\s/.test(id) || !text.endsWith(id)) return null;
  const before = text.slice(0, text.length - id.length);
  return /\s$/.test(before) ? { before: before.trimEnd(), id } : null;
});
</script>

<template>
  <Badge
    :variant="delegate ? 'agent' : 'human'"
    :dashed="delegate"
    :data-kind="label.kind"
    data-test="decider-label"
  >
    <template #icon><Icon :name="delegate ? 'shield' : 'user'" /></template>
    <span v-if="split" class="min-w-0"
      >{{ split.before }} <span class="decider-id">{{ split.id }}</span></span
    >
    <span v-else class="min-w-0 wrap-anywhere">{{ full }}</span>
  </Badge>
</template>

<style>
/* Product/UX U1 review S2 2: an id without spaces moves to a line of its
   own whole, and breaks only when it is longer than a line (G3 S10d), so
   it never pushes the page sideways at 390 px. */
.decider-id {
  display: inline-block;
  max-width: 100%;
  overflow-wrap: anywhere;
}
</style>
