<script setup lang="ts">
/**
 * Task lp1 (issue 180): a return the session holds that can't post, because
 * its sale was paid with loyalty points: what was paid back, what of it was
 * too much, the next step for the session as it stands, and the discard once
 * it is allowed (the server's `canDiscard`). A cashier is told to ask the
 * owner, as discarding it can end the owner's approval.
 */
import { computed, ref } from 'vue';
import type { HeldPointsReturn } from '../../lib/till';
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import Alert from '../ui/Alert.vue';
import Button from '../ui/Button.vue';
import Dialog from '../ui/Dialog.vue';
import Label from '../ui/Label.vue';
import Textarea from '../ui/Textarea.vue';

const props = defineProps<{
  held: HeldPointsReturn;
  status: string;
  currency: string;
  cashier: boolean;
  sending: boolean;
  error: string;
}>();
const emit = defineEmits<{ (e: 'discard', reason: string): void }>();

const asking = ref(false);
const reason = ref('');
const missing = ref('');
const step = computed(() =>
  props.cashier
    ? 'till.held.askOwner'
    : props.held.canDiscard
    ? props.status === 'open'
      ? 'till.held.discard'
      : 'till.held.discardAsk'
    : props.status === 'approved'
    ? 'till.held.post'
    : 'till.held.reject'
);
const offers = computed(() => props.held.canDiscard && !props.cashier);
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
        t('till.held.what', {
          invoice: held.invoice,
          sale: held.returnAgainst,
          paid: amt(held.paidBack, currency),
          over: amt(held.tooMuch, currency),
        })
      }}
    </p>
    <p class="font-bold mt-1" data-test="till-held-step">
      {{ t(step, { invoice: held.invoice }) }}
    </p>
    <p v-if="error" class="mt-1" role="alert" data-test="till-held-error">
      {{ error }}
    </p>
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
        t(status === 'approved' ? 'till.held.bodyApproved' : 'till.held.body', {
          paid: amt(held.paidBack, currency),
        })
      }}</template>
      <div class="space-y-1">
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
