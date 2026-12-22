<script setup lang="ts">
/**
 * Issue 261: a sale the session holds that can't post, because its item's tax
 * is for purchases: what to set, the next step for the session as it stands,
 * and the discard once it is allowed (the server's `canDiscard`), as for a
 * held return (HeldPointsReturn.vue). The customer has paid and left, so it
 * says how the sale is rung up again and what the counts then show. While the
 * session is open, the sales list has the discard, a cashier's too.
 */
import { computed, ref } from 'vue';
import { methodLabel, type HeldTaxSale } from '../../lib/till';
import { listNames } from '../../lib/companies';
import { pack } from '../../locales';
import { session, t } from '../../lib/session';
import { amt } from '../../lib/format';
import Alert from '../ui/Alert.vue';
import Button from '../ui/Button.vue';
import Dialog from '../ui/Dialog.vue';
import Label from '../ui/Label.vue';
import Textarea from '../ui/Textarea.vue';

const props = defineProps<{
  held: HeldTaxSale;
  status: string;
  currency: string;
  batch?: string | null;
  cashier: boolean;
  sending: boolean;
  error: string;
}>();
const emit = defineEmits<{ (e: 'discard', reason: string): void }>();

const asking = ref(false);
const reason = ref('');
const missing = ref('');
const open = computed(() => props.status === 'open');
const step = computed(() => {
  if (props.held.step === 'keyReplaced') return 'till.held.overKeyReplaced';
  if (open.value) return 'till.taxSale.open';
  if (props.cashier) return 'till.held.askOwner';
  if (props.held.step === 'discard') return 'till.taxSale.discard';
  return `till.held.${props.held.step}`;
});
const offers = computed(
  () => props.held.canDiscard && !props.cashier && !open.value
);
const cash = computed(() => props.held.paid.find((p) => p.cash)?.amount);
const paid = computed(() =>
  listNames(
    props.held.paid.map((p) =>
      t('till.taxSale.paidBy', {
        amount: amt(p.amount, props.currency),
        method: methodLabel(p.method),
      })
    ),
    pack(session.lang).locale
  )
);
/** Rejecting or posting is done on the batch's page. */
const toBatch = computed(() =>
  !props.cashier && ['reject', 'post'].includes(props.held.step)
    ? props.batch ?? null
    : null
);
function ask() {
  reason.value = '';
  missing.value = '';
  asking.value = true;
}
function send() {
  if (reason.value.trim().length < 3) {
    missing.value = t('till.discard.reasonNeeded');
    return;
  }
  asking.value = false;
  emit('discard', reason.value.trim());
}
</script>

<template>
  <Alert
    tone="warn"
    data-test="till-held-tax-sale"
    :data-invoice="held.invoice"
  >
    <p>
      {{
        t('till.taxSale.what', {
          invoice: held.invoice,
          item: held.item,
          tax: held.tax,
        })
      }}
      <template v-if="!cashier">{{
        held.takes
          ? t('till.taxSale.fix', { item: held.item, takes: held.takes })
          : t('till.taxSale.fixPick', { item: held.item })
      }}</template>
    </p>
    <p class="font-bold mt-1" data-test="till-held-step">
      {{ t(step, { invoice: held.invoice, first: held.first ?? '' }) }}
    </p>
    <p
      v-if="held.step !== 'keyReplaced' && held.paid.length"
      class="mt-1"
      data-test="till-held-then"
    >
      {{
        t(open ? 'till.taxSale.againHere' : 'till.taxSale.againNext', { paid })
      }}
      <template v-if="!open && cash">{{
        t('till.taxSale.counts', { cash: amt(cash, currency) })
      }}</template>
    </p>
    <p v-if="error" class="mt-1" role="alert" data-test="till-held-error">
      {{ error }}
    </p>
    <Button
      v-if="toBatch"
      class="mt-2"
      variant="outline"
      size="sm"
      :to="{ name: 'detail', params: { id: toBatch } }"
      data-test="till-held-batch"
      >{{ t('till.held.openBatch', { batch: toBatch }) }}</Button
    >
    <Button
      v-if="offers"
      class="mt-2"
      variant="outline"
      size="sm"
      :loading="sending"
      data-test="till-held-discard"
      @click="ask"
      >{{ t('till.taxSale.button') }}</Button
    >
    <Dialog
      id="till-tax-sale-dialog"
      :open="asking"
      dismissal="explicit"
      role="alertdialog"
      data-test="till-held-confirm"
    >
      <template #title>{{
        t('till.taxSale.title', { invoice: held.invoice })
      }}</template>
      <template #description
        >{{ t('till.taxSale.body') }}
        <template v-if="held.endsApproval">
          {{ t('till.taxSale.endsApproval') }}
          <template v-if="held.waiting.length">{{
            t('till.taxSale.waiting', { sales: held.waiting.join(', ') })
          }}</template></template
        ></template
      >
      <div class="space-y-1">
        <Label for="till-tax-sale-reason">{{ t('till.discard.reason') }}</Label>
        <Textarea
          id="till-tax-sale-reason"
          v-model="reason"
          rows="2"
          maxlength="500"
          autofocus
          data-test="till-held-reason"
        />
        <Alert v-if="missing" tone="error">{{ missing }}</Alert>
      </div>
      <template #footer>
        <Button variant="outline" @click="asking = false">{{
          t('decide.cancel')
        }}</Button>
        <Button
          variant="destructive"
          data-test="till-held-send"
          @click="send"
          >{{ t('till.taxSale.button') }}</Button
        >
      </template>
    </Dialog>
  </Alert>
</template>
