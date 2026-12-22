<script setup lang="ts">
/**
 * Task 70b (#70 S2-5): a cancel request. A danger panel says what approving
 * does; the invoice cancelled and the replacement the agent names (read
 * live, unsigned) side by side, each linked, one under the other when
 * narrow. No replacement named: said so.
 *
 * v2 (Product/UX S2 on v1): the invoice's card is headed by where the
 * request stands: To cancel (waiting, or approved until the agent cancels),
 * Cancelled, or Kept (neutral) after Keep this document. The danger panel
 * only while the request waits.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { money, type CancelState } from '../lib/review';
import { day } from '../lib/format';
import { documentTypeName } from '../lib/docTypes';
import type { DocumentFacts, Replacement } from '../lib/view';
import Alert from './ui/Alert.vue';
import PaymentMoney from './PaymentMoney.vue';

const props = defineProps<{
  cancels: DocumentFacts & { schemaName: string; name: string };
  replacement: Replacement | null;
  state: CancelState;
  /** Still waiting for a decision: the danger panel says what approving does. */
  waiting: boolean;
}>();

const LABEL: Record<CancelState, string> = {
  toCancel: 'cancel.toCancel',
  cancelled: 'cancel.cancelled',
  kept: 'cancel.kept',
};
const sides = computed(() => [
  { key: 'cancelled', label: t(LABEL[props.state]), doc: props.cancels },
  ...(props.replacement
    ? [
        {
          key: 'replacement',
          label: t('cancel.replacement'),
          doc: props.replacement,
        },
      ]
    : []),
]);
</script>

<template>
  <Alert v-if="waiting" tone="error" data-test="cancel-danger">
    <p class="font-semibold">
      {{ t('cancel.danger', { name: cancels.name }) }}
    </p>
  </Alert>
  <div class="cancel-compare" data-test="cancel-compare">
    <section
      v-for="s in sides"
      :key="s.key"
      class="rounded-md border p-3 space-y-1 min-w-0"
      :class="
        s.key === 'cancelled' && state !== 'kept'
          ? 'border-status-danger-border bg-status-danger-surface'
          : 'border-border'
      "
      :data-state="s.key === 'cancelled' ? state : undefined"
      :data-test="`compare-card-${s.key}`"
    >
      <h3
        class="text-sm font-semibold text-text-muted"
        :data-test="`compare-label-${s.key}`"
      >
        {{ s.label }}
      </h3>
      <p class="font-medium break-words">
        {{
          documentTypeName(t, s.doc.schemaName, { isReturn: s.doc.isReturn })
        }}
        <router-link
          class="link id whitespace-nowrap"
          :to="{
            name: 'document',
            params: { schemaName: s.doc.schemaName, name: s.doc.name },
          }"
          :data-test="`compare-${s.key}`"
          >{{ s.doc.name }}</router-link
        >
      </p>
      <p
        v-if="s.key === 'replacement' && replacement?.status === null"
        class="text-sm text-status-danger-fg"
      >
        {{ t('cancel.replacementGone') }}
      </p>
      <p v-if="s.doc.party" class="break-words">{{ s.doc.party }}</p>
      <p v-if="s.doc.date" class="text-sm text-text-muted tnum">
        {{ day(s.doc.date) }}
      </p>
      <p
        v-if="s.doc.total !== null"
        class="font-semibold tnum"
        :data-test="`compare-${s.key}-total`"
      >
        <PaymentMoney
          v-if="s.doc.payment"
          :payment="s.doc.payment"
          :currency="s.doc.currency"
        /><template v-else>{{ money(s.doc.total, s.doc.currency) }}</template>
      </p>
    </section>
    <p
      v-if="!replacement"
      class="text-sm text-text-muted self-center"
      data-test="compare-none"
    >
      {{ t('cancel.noReplacement') }}
    </p>
  </div>
</template>

<style>
.cancel-compare {
  display: grid;
  gap: 0.75rem;
  grid-template-columns: minmax(0, 1fr);
}
@media (min-width: 640px) {
  .cancel-compare {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
