<script setup lang="ts">
/**
 * Task lp1 (issue 180): a return the session holds that can't post, because
 * its sale was paid with loyalty points, or (issue 192) it gave back more than
 * was paid: what was paid back, what of it was
 * too much, the next step for the session as it stands, and the discard once
 * it is allowed (the server's `canDiscard`). A cashier is told to ask the
 * owner, as discarding it can end the owner's approval.
 */
import { computed, ref } from 'vue';
import {
  madeAgainCash,
  methodLabel,
  type HeldPointsReturn,
} from '../../lib/till';
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import Alert from '../ui/Alert.vue';
import Button from '../ui/Button.vue';
import Dialog from '../ui/Dialog.vue';
import Label from '../ui/Label.vue';
import Textarea from '../ui/Textarea.vue';
import HeldSignIn from './HeldSignIn.vue';

const props = defineProps<{
  held: HeldPointsReturn;
  status: string;
  currency: string;
  /** The session's batch: opened from here while it goes first. */
  batch?: string | null;
  cashier: boolean;
  sending: boolean;
  error: string;
}>();
const emit = defineEmits<{ (e: 'discard', reason: string): void }>();

const asking = ref(false);
const reason = ref('');
const missing = ref('');
const step = computed(() => {
  // No one can discard it: not the owner's either.
  if (props.held.step === 'keyReplaced')
    return props.held.overSale
      ? 'till.held.overKeyReplaced'
      : 'till.held.keyReplaced';
  if (props.cashier) return 'till.held.askOwner';
  if (props.held.step !== 'discard') return `till.held.${props.held.step}`;
  if (props.held.leavesLocked) return 'till.held.discardLeavesLocked';
  if (props.held.keyReplaced) return 'till.held.discardKeyReplaced';
  return props.status === 'open' ? 'till.held.discard' : 'till.held.discardAsk';
});
const offers = computed(() => props.held.canDiscard && !props.cashier);
/** Issue 222: made again, what it gives back and what changes hands. */
const stale = computed(() =>
  props.held.stale
    ? {
        now: props.held.stale.now,
        ...madeAgainCash(props.held.paidBack, props.held.stale.now),
      }
    : null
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
  <Alert tone="warn" data-test="till-held-return" :data-invoice="held.invoice">
    <p>
      {{
        t(
          held.stale
            ? 'till.held.whatStale'
            : held.positive
            ? 'till.held.whatPositive'
            : held.overSale
            ? 'till.held.whatOver'
            : 'till.held.what',
          {
            invoice: held.invoice,
            sale: held.returnAgainst,
            paid: amt(held.paidBack, currency),
            over: amt(held.tooMuch, currency),
            now: amt(held.stale?.now ?? '0', currency),
          }
        )
      }}
    </p>
    <HeldSignIn
      v-if="step === 'till.held.signIn'"
      :name="held.signIn ?? ''"
      :invoice="held.invoice"
    />
    <p v-else class="font-bold mt-1" data-test="till-held-step">
      {{
        t(step, {
          invoice: held.invoice,
          first: held.first ?? '',
          other: held.leavesLocked ?? '',
        })
      }}
    </p>
    <p
      v-if="held.overSale && held.step !== 'keyReplaced' && !cashier"
      class="mt-1"
      data-test="till-held-then"
    >
      {{
        stale
          ? t(
              stale.more ? 'till.held.staleThen' : 'till.held.staleThenNothing',
              {
                now: amt(stale.now, currency),
                paid: amt(held.paidBack, currency),
                more: amt(stale.more ?? '0', currency),
              }
            )
          : held.positive
          ? t('till.held.positiveThen', { paid: amt(held.paidBack, currency) })
          : t('till.held.overThen')
      }}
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
      >{{ t('till.held.button') }}</Button
    >
    <Dialog
      id="till-held-discard-dialog"
      :open="asking"
      dismissal="explicit"
      role="alertdialog"
      data-test="till-held-confirm"
    >
      <template #title>{{
        t('till.held.title', { invoice: held.invoice })
      }}</template>
      <template #description>{{
        t(
          held.leavesLocked
            ? 'till.held.bodyLeavesLocked'
            : held.keyReplaced
            ? 'till.held.bodyKeyReplaced'
            : held.endsApproval
            ? 'till.held.bodyApproved'
            : 'till.held.body',
          {
            paid: amt(held.paidBack, currency),
            other: held.leavesLocked ?? '',
          }
        )
      }}</template>
      <p
        v-for="o in held.outsideDrawer ?? []"
        :key="o.method"
        class="text-sm font-semibold tnum"
        data-test="till-held-outside"
      >
        {{
          t(
            held.positive
              ? 'till.held.outsidePositive'
              : held.overSale
              ? 'till.held.outsideOver'
              : 'till.held.outside',
            {
              amount: amt(o.amount, currency),
              over: amt(held.tooMuch, currency),
              method: methodLabel(o.method),
            }
          )
        }}
      </p>
      <div class="space-y-1" :class="{ 'mt-3': held.outsideDrawer?.length }">
        <Label for="till-held-reason">{{ t('till.discard.reason') }}</Label>
        <Textarea
          id="till-held-reason"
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
          >{{ t('till.held.button') }}</Button
        >
      </template>
    </Dialog>
  </Alert>
</template>
