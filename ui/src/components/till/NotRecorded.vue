<script setup lang="ts">
/**
 * #21 §4, lead's decision 6: a request the till sent got no answer (no
 * connection, or the server failed: the heading says which). It blocks the till: nothing else can
 * be done until it is answered, because the server may or may not have it.
 * "Try again" resends exactly the same request under the same idempotency
 * key (lib/till.ts onceSender), so a sale that did reach Pacioli is never
 * drafted twice. What was typed stays on the page, in memory only.
 */
import { t } from '../../lib/session';
import type { WhyNotRecorded } from '../../lib/till';
import Button from '../ui/Button.vue';
import Dialog from '../ui/Dialog.vue';

defineProps<{
  open: boolean;
  /** till.notRecorded.what.<what>: a sale, the opening, the closing … */
  what: 'sale' | 'open' | 'close' | 'discard' | 'return';
  why: WhyNotRecorded;
  trying: boolean;
  /** The last error, as the browser or server gave it. */
  detail: string;
  /** The request's key, shown so a support person can find it. */
  requestKey: string | null;
}>();
defineEmits<{ (e: 'retry'): void }>();
</script>

<template>
  <Dialog
    id="till-not-recorded"
    :open="open"
    dismissal="explicit"
    role="alertdialog"
    data-test="till-not-recorded"
  >
    <template #title>⚠ {{ t(`till.notRecorded.${why}.title`) }}</template>
    <template #description>{{
      t(`till.notRecorded.${why}.body`, {
        what: t(`till.notRecorded.what.${what}`),
      })
    }}</template>
    <div class="space-y-2 text-sm">
      <p>{{ t('till.notRecorded.same') }}</p>
      <p>{{ t(`till.notRecorded.${why}.paper`) }}</p>
      <div
        v-if="requestKey || (detail && why !== 'inUse')"
        class="pt-2 space-y-1 text-xs text-text-muted"
      >
        <p>{{ t('till.notRecorded.support') }}</p>
        <p v-if="detail && why !== 'inUse'" class="break-words">
          {{ t('till.notRecorded.detail', { detail }) }}
        </p>
        <p v-if="requestKey" class="mono break-all">
          {{ t('till.notRecorded.key', { key: requestKey }) }}
        </p>
      </div>
    </div>
    <template #footer>
      <Button
        autofocus
        :loading="trying"
        data-test="till-retry"
        @click="$emit('retry')"
        >{{
          trying ? t('till.notRecorded.trying') : t('till.notRecorded.retry')
        }}</Button
      >
    </template>
  </Dialog>
</template>
