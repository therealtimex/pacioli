<script setup lang="ts">
/**
 * issue 114 (task 114p): one invoice's e-invoice. Its state in words and
 * what it means; once issued, the series, number, lookup code and the tax
 * authority's code; refused, the provider's (masked) code and words and what
 * to do; unknown, why and what happens next; not issued, the reason. Then
 * the invoice's facts and the record's events.
 *
 * The owner's retry (`canRetry`: the owner's sign-in only) is offered for a
 * refused or unknown one, with a reason (recorded); the page sends it. A
 * cancelled invoice says why there's nothing to retry, and has no button.
 * Round 6a's "Adjusted by …" goes in the `adjusted` slot.
 */
import { computed, ref, watch } from 'vue';
import { t } from '../lib/session';
import { amt, day, when } from '../lib/format';
import {
  codeKey,
  einvoiceTone,
  eventKey,
  reasonKey,
  retryable,
  stateHelpKey,
  stateKey,
  type EInvoiceEntry,
} from '../lib/einvoices';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = withDefaults(
  defineProps<{
    entry: EInvoiceEntry;
    /** The invoice is cancelled in the books (its document view says). */
    cancelled?: boolean;
    /** The owner's sign-in: the retry is offered. */
    canRetry?: boolean;
    /** The owner's name, recorded with the retry. */
    ownerName?: string;
    /** A retry is being sent. */
    retrying?: boolean;
    /** The retry's refusal, in words. */
    retryError?: string;
    /** The retry went through (queued again). */
    retried?: boolean;
  }>(),
  {
    cancelled: false,
    canRetry: false,
    ownerName: '',
    retrying: false,
    retryError: '',
    retried: false,
  }
);
const emit = defineEmits<{ (e: 'retry', reason: string): void }>();

const e = computed(() => props.entry);
const issue = computed(() => e.value.issue);
const words = (key: string | null, raw: string) => (key ? t(key) : raw);
const stateWords = computed(() => words(stateKey(e.value.state), e.value.state));
const help = computed(() => stateHelpKey(e.value.state));
const reasonWords = computed(() =>
  e.value.reason
    ? words(reasonKey(e.value.reason), e.value.reasonText ?? e.value.reason)
    : ''
);
const issuedLike = computed(
  () => e.value.state === 'issued' || e.value.state === 'awaiting-code'
);
/** Pacioli's own code (nothing was sent) in words; the provider's as given. */
const ownCode = computed(() => codeKey(issue.value?.errorCode));
const canBeRetried = computed(() => retryable(e.value.state));
const showRetry = computed(
  () => props.canRetry && canBeRetried.value && !props.cancelled
);

const reason = ref('');
const tried = ref(false);
watch(
  () => props.retried,
  (v) => {
    if (v) {
      reason.value = '';
      tried.value = false;
    }
  }
);
function retry() {
  tried.value = true;
  if (!reason.value.trim()) return;
  emit('retry', reason.value.trim());
}
const eventWords = (ev: string) => words(eventKey(ev), ev);
</script>

<template>
  <div class="einvoice-detail space-y-4" data-test="einvoice-detail">
    <Card class="p-4 sm:p-6 space-y-3">
      <div class="flex flex-wrap items-center gap-3">
        <h2 class="text-lg font-semibold break-all">
          <router-link
            :to="{
              name: 'document',
              params: { schemaName: 'SalesInvoice', name: e.invoice },
            }"
            class="link"
            data-test="einvoice-invoice-link"
            >{{ e.invoice }}</router-link
          >
        </h2>
        <Badge :variant="einvoiceTone(e.state)" data-test="einvoice-state">{{
          stateWords
        }}</Badge>
      </div>
      <p v-if="help" data-test="einvoice-help">{{ t(help) }}</p>

      <p
        v-if="e.state === 'not-issued'"
        class="font-medium"
        data-test="einvoice-reason"
        :data-reason="e.reason"
      >
        {{ reasonWords }}
      </p>

      <dl
        v-if="issuedLike && issue"
        class="einv-facts"
        data-test="einvoice-issued"
      >
        <dt>{{ t('einv.series') }}</dt>
        <dd class="break-all">{{ issue.series ?? '' }}</dd>
        <dt>{{ t('einv.number') }}</dt>
        <dd class="break-all" data-test="einvoice-number">
          {{ issue.number ?? '' }}
        </dd>
        <dt>{{ t('einv.issuedAt') }}</dt>
        <dd>{{ when(issue.issuedAt) }}</dd>
        <dt>{{ t('einv.lookupCode') }}</dt>
        <dd class="break-all" data-test="einvoice-lookup">
          {{ issue.lookupCode ?? '' }}
        </dd>
        <dt>{{ t('einv.authorityCode') }}</dt>
        <dd class="break-all" data-test="einvoice-authority">
          {{ issue.authorityCode ?? t('einv.authorityCodeWaiting') }}
        </dd>
      </dl>

      <Alert
        v-if="e.state === 'refused' && issue"
        tone="error"
        data-test="einvoice-refused"
      >
        <p v-if="ownCode" data-test="einvoice-own-code">{{ t(ownCode) }}</p>
        <template v-else>
          <p>{{ t('einv.providerSaid') }}</p>
          <p class="break-words font-medium" data-test="einvoice-provider-words">
            <span v-if="issue.errorCode" class="break-all"
              >{{ issue.errorCode }}:</span
            >
            {{ issue.errorMessage ?? '' }}
          </p>
        </template>
        <p class="mt-2" data-test="einvoice-todo">{{ t('einv.refusedTodo') }}</p>
      </Alert>

      <Alert
        v-if="e.state === 'unknown' && issue"
        tone="warn"
        data-test="einvoice-unknown"
      >
        <p v-if="issue.errorMessage" class="break-words">
          {{ t('einv.unknownWhy', { why: issue.errorMessage }) }}
        </p>
        <p>{{ t('einv.unknownTodo') }}</p>
      </Alert>

      <Alert
        v-if="cancelled && canBeRetried"
        tone="info"
        data-test="einvoice-cancelled"
        >{{ t('einv.cancelledNoRetry') }}</Alert
      >

      <!-- Round 6a (contract-114-6a): "Adjusted by …" goes here. -->
      <slot name="adjusted" />
    </Card>

    <Card
      v-if="showRetry"
      class="p-4 sm:p-6 space-y-3"
      data-test="einvoice-retry"
    >
      <h2 class="font-semibold text-lg">{{ t('einv.retry.title') }}</h2>
      <p>{{ t('einv.retry.what') }}</p>
      <div class="space-y-1" data-field="reason">
        <Label for="einvoice-retry-reason">{{ t('companies.act.reason') }}</Label>
        <Textarea
          id="einvoice-retry-reason"
          v-model="reason"
          rows="2"
          :aria-invalid="tried && !reason.trim()"
          data-test="einvoice-retry-reason"
        />
        <HelpText>{{
          t('companies.act.reasonHelp', { name: ownerName })
        }}</HelpText>
        <FieldError v-if="tried && !reason.trim()" field="reason">{{
          t('einv.retry.reasonRequired')
        }}</FieldError>
      </div>
      <Alert v-if="retryError" tone="error" data-test="einvoice-retry-error">{{
        retryError
      }}</Alert>
      <Button
        :loading="retrying"
        data-test="einvoice-retry-send"
        @click="retry"
        >{{ t('einv.retry.send') }}</Button
      >
    </Card>
    <Alert v-if="retried" tone="ok" data-test="einvoice-retried">{{
      t('einv.retry.done')
    }}</Alert>

    <Card class="p-4 sm:p-6 space-y-3">
      <h2 class="font-semibold text-lg">{{ t('einv.invoiceFacts') }}</h2>
      <dl class="einv-facts" data-test="einvoice-facts">
        <dt>{{ t('einv.col.date') }}</dt>
        <dd>{{ day(e.date) }}</dd>
        <dt>{{ t('einv.col.customer') }}</dt>
        <dd class="break-words">{{ e.party ?? '' }}</dd>
        <dt>{{ t('einv.col.total') }}</dt>
        <dd class="tabular-nums">{{ amt(e.grandTotal, e.currency) }}</dd>
        <template v-if="issue">
          <dt>{{ t('einv.provider') }}</dt>
          <dd class="break-all">{{ issue.provider }}</dd>
          <dt>{{ t('einv.attempts') }}</dt>
          <dd class="tabular-nums" data-test="einvoice-attempts">
            {{ issue.attempts }}
          </dd>
        </template>
      </dl>
    </Card>

    <Card
      v-if="issue && issue.events.length"
      class="p-4 sm:p-6 space-y-2"
      data-test="einvoice-events"
    >
      <h2 class="font-semibold text-lg">{{ t('einv.events') }}</h2>
      <ol class="space-y-1">
        <li
          v-for="(ev, i) in issue.events"
          :key="i"
          class="flex flex-wrap gap-x-3"
          :data-event="ev.event"
          data-test="einvoice-event"
        >
          <span class="text-text-muted whitespace-nowrap">{{ when(ev.at) }}</span
          >{{ ' ' }}<span>{{ eventWords(ev.event) }}</span>
        </li>
      </ol>
    </Card>
  </div>
</template>

<style scoped>
.einv-facts {
  display: grid;
  grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
  gap: 0.25rem 1rem;
}
.einv-facts dt {
  color: var(--color-text-muted);
}
@media (max-width: 479px) {
  .einv-facts {
    grid-template-columns: minmax(0, 1fr);
  }
  .einv-facts dd {
    margin-bottom: 0.5rem;
  }
}
</style>
