<script setup lang="ts">
/**
 * issue 114 (task 114p): one invoice's e-invoice. Its state in words and
 * what it means; once issued, the series, number, lookup code and the tax
 * authority's code; refused, the provider's (masked) code and words and what
 * to do; unknown, why in words (the server's own text small under them);
 * not issued, the reason. Then the invoice's facts and the record's events.
 *
 * The owner's retry (`canRetry`: the owner's sign-in only) is offered for a
 * refused or unknown one, with a reason (recorded); the page sends it and
 * reads again (`retriedState`: what it read back, said at the top and
 * focused). A cancelled invoice says why there's nothing to retry, in place
 * of the state's help and the to-do. Round 6a's "Adjusted by …" goes in
 * the `adjusted` slot.
 *
 * v2 (Product/UX S3 3–8, verifier's notes): Pacioli's own codes say "not
 * sent", without the provider's to-do; the to-do is the owner's (or "the
 * owner can …" for a reader); a draft is "Not issued yet".
 *
 * ui r146 (tools r138/r139): a credit note's adjusting e-invoice says which
 * invoice it adjusts (linked) and, queued behind it, that it waits for that
 * one; an original lists its credit notes ("Adjusted by"). Cancelled in the
 * books is the view's `invoiceCancelled`. Pacioli's no-account code names
 * this company's two secrets (Product/UX S3-2).
 */
import { computed, nextTick, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { session, t } from '../lib/session';
import { amt, day, when } from '../lib/format';
import {
  codeKey,
  comparedKey,
  comparedWords,
  credentialNames,
  einvoiceTone,
  entryStateKey,
  eventKey,
  noSymbolCase,
  noSymbolLinkParts,
  reasonWords as reasonWordsOf,
  retriedKey,
  stateKey,
  retryable,
  stateHelpKey,
  unknownCauseKey,
  type ComparedRow,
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
    /** The owner's sign-in: the retry is offered, the to-do is theirs. */
    canRetry?: boolean;
    /** The owner's name, recorded with the retry. */
    ownerName?: string;
    /** A retry is being sent. */
    retrying?: boolean;
    /** The retry's refusal, in words. */
    retryError?: string;
    /** After a retry: the state read back (null: none sent). */
    retriedState?: string | null;
    /** The invoices because of which nothing more is sent. */
    stoppedBy?: string[];
  }>(),
  {
    canRetry: false,
    ownerName: '',
    retrying: false,
    retryError: '',
    retriedState: null,
    stoppedBy: () => [],
  }
);
const emit = defineEmits<{ (e: 'retry', reason: string): void }>();

const e = computed(() => props.entry);
const issue = computed(() => e.value.issue);
const words = (key: string | null, raw: string) => (key ? t(key) : raw);
const stateWords = computed(() => words(entryStateKey(e.value), e.value.state));
const isDraft = computed(
  () => e.value.state === 'not-issued' && e.value.reason === 'draft'
);
const canBeRetried = computed(() => retryable(e.value.state));
/** Pacioli's own code (nothing was sent) in words; the provider's as given. */
const ownCode = computed(() => codeKey(issue.value?.errorCode));
/** Cancelled in the books: the view's `invoiceCancelled` (tools r138). */
const isCancelled = computed(() => e.value.invoiceCancelled === true);
/** Cancelled in the books with a refused or unknown record. */
const cancelledHere = computed(() => isCancelled.value && canBeRetried.value);
/** Pacioli's own code in words: no account names this company's secrets. */
const ownCodeWords = computed(() =>
  ownCode.value ? t(ownCode.value, credentialNames(session.company?.id)) : ''
);
/** A credit note's adjusting e-invoice: the invoice it adjusts. */
const adjusts = computed(() =>
  e.value.kind === 'adjusting' ? e.value.adjusts ?? null : null
);
/** An original's posted credit notes. */
const adjustments = computed(() =>
  e.value.kind === 'adjusting' ? [] : e.value.adjustments ?? []
);
const adjustmentState = (s: string) => {
  const k = stateKey(s);
  return k ? t(k) : s;
};
const numberOf = (series: string | null, n: string | null) =>
  [series, n].filter(Boolean).join(' ');
/** The provider's e-invoice under this number isn't, or may not be, its own. */
const other = computed(() => e.value.otherInvoice ?? null);
const waits = computed(() => {
  const waiting = ['queued', 'not-queued-yet'].includes(e.value.state);
  return waiting && !other.value ? props.stoppedBy : [];
});
const said = (row: ComparedRow, side: 'books' | 'provider') =>
  comparedWords(row, row[side], (v) => amt(v, e.value.currency), day);
const help = computed(() => {
  if (other.value || waits.value.length) return null;
  if (cancelledHere.value || isDraft.value) return null;
  // Queued behind its original: not "within a minute" (r146, Product/UX S3-2).
  if (e.value.waitingFor) return null;
  if (e.value.state === 'refused' && ownCode.value)
    return 'einv.stateHelp.notSent';
  if (e.value.state === 'queued' && ownCode.value) return ownCode.value;
  // ui r165 (Product/UX r164 S3): a held invoice's own words say why and
  // the way out; the state's general help before them only repeats it.
  if (e.value.reason === 'no-symbol') {
    const c = noSymbolCase(e.value);
    if (c !== null && c !== 'plain') return null;
  }
  return stateHelpKey(e.value.state);
});
const reasonWords = computed(() => reasonWordsOf(e.value, t));
/** ui r158b (Product/UX words-r158b S4-2): the owner's "in Settings" links to the card. */
const linkParts = computed(() =>
  e.value.reason === 'no-symbol' && props.canRetry
    ? noSymbolLinkParts(e.value, t)
    : null
);
const issuedLike = computed(
  () => e.value.state === 'issued' || e.value.state === 'awaiting-code'
);
const unknownCause = computed(() =>
  unknownCauseKey(issue.value?.errorMessage)
);
const showRetry = computed(
  () =>
    props.canRetry &&
    canBeRetried.value &&
    !isCancelled.value &&
    !other.value
);

const reason = ref('');
const tried = ref(false);
const field = ref<InstanceType<typeof Textarea> | null>(null);
const done = ref<HTMLElement | null>(null);
watch(
  () => props.retriedState,
  async (v) => {
    if (v) {
      reason.value = '';
      tried.value = false;
      await nextTick();
      done.value?.focus();
    }
  }
);
async function retry() {
  tried.value = true;
  if (!reason.value.trim()) {
    await nextTick();
    field.value?.focus();
    return;
  }
  emit('retry', reason.value.trim());
}
const eventWords = (ev: string) => words(eventKey(ev), ev);
</script>

<template>
  <div class="einvoice-detail space-y-4" data-test="einvoice-detail">
    <Card class="p-4 sm:p-6 space-y-3">
      <p
        v-if="retriedState"
        ref="done"
        tabindex="-1"
        role="status"
        class="einv-retried font-medium"
        :data-state="retriedState"
        data-test="einvoice-retried"
      >
        {{ t(retriedKey(retriedState)) }}
      </p>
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
      <p v-if="adjusts" data-test="einvoice-adjusts">
        {{ t('einv.adjusts') }}
        <router-link
          :to="{ name: 'einvoice', params: { invoice: adjusts } }"
          class="link font-medium break-all"
          data-test="einvoice-adjusts-link"
          >{{ adjusts }}</router-link
        >
      </p>
      <p v-if="e.waitingFor" class="font-medium" data-test="einvoice-waiting">
        {{ t('einv.waitingFor', { invoice: e.waitingFor }) }}
      </p>

      <p
        v-if="e.state === 'not-issued'"
        class="font-medium"
        data-test="einvoice-reason"
        :data-reason="e.reason"
      >
        <template v-if="linkParts"
          >{{ linkParts.before }}
          <RouterLink
            to="/settings?focus=einvoice"
            class="link"
            data-test="einvoice-reason-settings"
            >{{ linkParts.link }}</RouterLink
          >
          {{ linkParts.after }}</template
        >
        <template v-else>{{ reasonWords }}</template>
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

      <Alert v-if="cancelledHere" tone="info" data-test="einvoice-cancelled">{{
        t('einv.cancelledNoRetry')
      }}</Alert>

      <Alert
        v-if="e.state === 'refused' && issue"
        :tone="cancelledHere ? 'info' : 'error'"
        data-test="einvoice-refused"
      >
        <p v-if="ownCode" data-test="einvoice-own-code">{{ ownCodeWords }}</p>
        <template v-else>
          <p>{{ t('einv.providerSaid') }}</p>
          <p
            class="break-words font-medium"
            data-test="einvoice-provider-words"
          >
            <span v-if="issue.errorCode" class="break-all"
              >{{ issue.errorCode }}:</span
            >
            {{ issue.errorMessage ?? '' }}
          </p>
          <p v-if="!cancelledHere" class="mt-2" data-test="einvoice-todo">
            {{ t(canRetry ? 'einv.refusedTodo' : 'einv.refusedTodoReader') }}
          </p>
        </template>
      </Alert>

      <Alert v-if="other" tone="warn" data-test="einvoice-other">
        <h3 class="font-semibold">
          {{
            t(other.tooLittle ? 'einv.other.maybe' : 'einv.other.title', {
              number: numberOf(other.series, other.number),
            })
          }}
        </h3>
        <table
          v-if="other.rows.length"
          class="einv-other my-3 w-full"
          role="table"
          data-test="einvoice-other-rows"
        >
          <thead role="rowgroup">
            <tr role="row">
              <td role="cell"></td>
              <th scope="col" role="columnheader">
                {{ t('einv.other.books') }}
              </th>
              <th scope="col" role="columnheader">
                {{ t('einv.other.provider') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              role="row"
              v-for="row in other.rows"
              :key="row.what"
              :class="{ 'font-semibold': !row.same }"
              :data-same="row.same"
              data-test="einvoice-other-row"
            >
              <th scope="row" role="rowheader">
                {{ words(comparedKey(row.what), row.what) }}
                <span v-if="!row.same" class="block text-sm font-normal">{{
                  t('einv.other.differs')
                }}</span>
              </th>
              <td role="cell">{{ said(row, 'books') }}</td>
              <td role="cell">{{ said(row, 'provider') }}</td>
            </tr>
          </tbody>
        </table>
        <p class="mt-2">{{ t('einv.other.why') }}</p>
        <p class="mt-2">{{ t('einv.other.stop') }}</p>
        <p class="mt-2">{{ t('einv.other.todo') }}</p>
      </Alert>
      <Alert v-if="waits.length" tone="warn" data-test="einvoice-waits">
        {{ t('einv.other.waits') }}
        <ul class="list-disc pl-5">
          <li v-for="name in waits" :key="name">
            <RouterLink
              :to="{ name: 'einvoice', params: { invoice: name } }"
              class="link font-medium break-all"
              data-test="einvoice-waits-link"
              >{{ name }}</RouterLink
            >
          </li>
        </ul>
      </Alert>

      <Alert
        v-if="e.state === 'unknown' && issue && !other"
        :tone="cancelledHere ? 'info' : 'warn'"
        data-test="einvoice-unknown"
      >
        <p data-test="einvoice-unknown-cause">{{ t(unknownCause) }}</p>
        <p
          v-if="issue.errorMessage"
          class="text-sm break-words"
          data-test="einvoice-unknown-detail"
        >
          {{ issue.errorMessage }}
        </p>
        <p v-if="!cancelledHere" class="mt-2" data-test="einvoice-unknown-todo">
          {{ t(canRetry ? 'einv.unknownTodo' : 'einv.unknownTodoReader') }}
        </p>
      </Alert>

      <slot name="adjusted" />
    </Card>

    <Card
      v-if="adjustments.length"
      class="p-4 sm:p-6 space-y-2"
      data-test="einvoice-adjustments"
    >
      <h2 class="font-semibold text-lg">{{ t('einv.adjustedBy') }}</h2>
      <ul class="space-y-2">
        <li
          v-for="a in adjustments"
          :key="a.creditNote"
          class="flex flex-wrap items-center gap-x-3 gap-y-1"
          :data-state="a.state"
          data-test="einvoice-adjustment"
        >
          <router-link
            :to="{ name: 'einvoice', params: { invoice: a.creditNote } }"
            class="link font-medium break-all"
            data-test="einvoice-adjustment-link"
            >{{ a.creditNote }}</router-link
          >
          <span class="whitespace-nowrap text-text-muted">{{
            day(a.date)
          }}</span>
          <span class="tabular-nums">{{ amt(a.total, e.currency) }}</span>
          <Badge :variant="einvoiceTone(a.state)" size="compact">{{
            adjustmentState(a.state)
          }}</Badge>
          <span
            v-if="numberOf(a.series, a.number)"
            class="break-all"
            data-test="einvoice-adjustment-number"
            >{{ numberOf(a.series, a.number) }}</span
          >
        </li>
      </ul>
    </Card>

    <Card
      v-if="showRetry"
      class="p-4 sm:p-6 space-y-3"
      data-test="einvoice-retry"
    >
      <h2 class="font-semibold text-lg">
        {{ t(e.state === 'held' ? 'einv.release.title' : 'einv.retry.title') }}
      </h2>
      <p>{{ t('einv.retry.what') }}</p>
      <div class="space-y-1" data-field="reason">
        <Label for="einvoice-retry-reason">{{
          t('companies.act.reason')
        }}</Label>
        <Textarea
          id="einvoice-retry-reason"
          ref="field"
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
        >{{
          t(e.state === 'held' ? 'einv.release.send' : 'einv.retry.send')
        }}</Button
      >
    </Card>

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
          <span class="text-text-muted whitespace-nowrap">{{
            when(ev.at)
          }}</span
          >{{ ' ' }}<span>{{ eventWords(ev.event) }}</span>
        </li>
      </ol>
    </Card>
  </div>
</template>

<style scoped>
.einv-other th,
.einv-other td {
  padding: 0.25rem 0.5rem 0.25rem 0;
  text-align: left;
  vertical-align: top;
  white-space: pre-line;
}
.einv-other tr > :last-child {
  padding-right: 0;
}
/* A long name breaks; a row's label keeps its words whole. */
.einv-other td {
  overflow-wrap: anywhere;
}
.einv-other tbody th {
  font-weight: inherit;
}
.einv-facts {
  display: grid;
  grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
  gap: 0.25rem 1rem;
}
.einv-facts dt {
  color: var(--color-text-muted);
}
.einv-retried:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}
@media (max-width: 479px) {
  /* The row's label above its two sides; the roles keep it a table. */
  .einv-other tr {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .einv-other tbody th {
    grid-column: 1 / -1;
    padding-bottom: 0;
  }
  .einv-other tbody th span {
    display: inline;
  }
  .einv-other thead td {
    display: none;
  }
  .einv-facts {
    grid-template-columns: minmax(0, 1fr);
  }
  .einv-facts dd {
    margin-bottom: 0.5rem;
  }
}
</style>
