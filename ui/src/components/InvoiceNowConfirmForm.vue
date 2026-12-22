<script setup lang="ts">
/**
 * Issue 120, task inf0 piece 2 (lic): the owner confirms the UEN on a
 * party's older invoices, from the original invoice, once (Product/UX's
 * sketch, team/task/inf0/PRODUCTUX-lic-sketch.md: option A, one page per
 * party, both sides).
 *
 * - One read, `GET /api/view/invoicenow-older-identity?party`: the party's
 *   documents the InvoiceNow check flags as needing the owner's
 *   confirmation, both sides, oldest first, at most 200 (S2-2: never more
 *   than the confirmation takes; "and N more after these").
 * - The write is the owner's audited settings call, unchanged:
 *   `invoiceNowLegacyIdentity` with the owner act's reason. The page is in
 *   OWNER_PAGES: a viewer and a named approver are sent elsewhere by the
 *   router, with its one-line notice.
 * - The line above Confirm repeats what will be stored and says it's final
 *   (S2-3), as the button's description.
 * - A document someone else confirmed meanwhile refuses the whole call:
 *   the page reads the list again, names what dropped off, and keeps the
 *   entries (S2-1).
 * - The entries survive a document link and Back (S3-3, confirmKept).
 * - Task gstn piece 2: in the business branch, under the UEN field and
 *   only when sales are listed, the customer's GST registration number,
 *   optional. Sent only with a sale ticked; the server stores it on the
 *   sales of the call only, and the summary and done words say so.
 */
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import { useLoad } from '../lib/useLoad';
import { wholeNumbers } from '../lib/sgIdentifiers';
import {
  CONFIRM_SHOWN,
  confirmKept,
  docKey,
  doneWords,
  emptyEntries,
  gstToSend,
  refusalPlace,
  sidesKey,
  summaryWords,
} from '../lib/invoiceNowConfirm';
import type {
  ConfirmChoice,
  ConfirmDocument,
  ConfirmEntries,
  OlderIdentityView,
} from '../lib/invoiceNowConfirm';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import PageHeader from './ui/PageHeader.vue';
import StateBlock from './ui/StateBlock.vue';
import Textarea from './ui/Textarea.vue';
import WholeText from './WholeText.vue';

/** The party (the page's `?party=`). */
const props = defineProps<{ party?: string }>();
const router = useRouter();
const route = useRoute();
const party = computed(() => props.party ?? '');

const F5 = { name: 'gst-f5-return' } as const;
/**
 * The page before, when it is the F5 (any period): its full address, so
 * the header's link and "Back to the GST F5 return" step back to the same
 * period and place, never push a bare F5 (Product/UX as-built S2-2).
 */
function f5Before(): string | null {
  const before = (router.options.history.state as { back?: unknown } | null)
    ?.back;
  if (typeof before !== 'string' || !before) return null;
  try {
    return router.resolve(before).path === router.resolve(F5).path
      ? before
      : null;
  } catch {
    return null;
  }
}
const back = computed(() => {
  // Read again on each navigation: the history's "back" changes with it.
  void route.fullPath;
  return { to: f5Before() ?? F5, label: t('gstF5.title') };
});

const view = useLoad<OlderIdentityView>(async () => {
  const out = await api.view<{ olderIdentity: OlderIdentityView }>(
    token(),
    'invoicenow-older-identity',
    { party: party.value }
  );
  return out.olderIdentity;
});

/** The owner's entries, kept for this party across a document link and Back. */
const entries = reactive<ConfirmEntries>(emptyEntries());
watch(
  party,
  (p) => {
    Object.assign(entries, confirmKept.get(p) ?? emptyEntries());
    done.value = null;
    dropped.value = [];
    void view.load();
  },
  { immediate: false }
);
watch(
  entries,
  () => {
    if (party.value) confirmKept.set(party.value, { ...entries });
  },
  { deep: true }
);

const v = computed(() => view.data.value);
const docs = computed<ConfirmDocument[]>(() => v.value?.documents ?? []);
const more = computed(() =>
  Math.max(0, (v.value?.documentsToList ?? 0) - docs.value.length)
);
const ticked = computed(() =>
  docs.value.filter((d) => !entries.unticked.includes(docKey(d)))
);
const sales = computed(() => docs.value.filter((d) => d.side === 'sales'));
const purchases = computed(() =>
  docs.value.filter((d) => d.side === 'purchase')
);
const bothSides = computed(
  () => !!sales.value.length && !!purchases.value.length
);
const sidesWords = computed(() => {
  const key = sidesKey(v.value?.party.sides ?? []);
  return key ? t(key) : '';
});

/** Rows shown: the first ten across both sides until "Show all". */
const showAll = ref(false);
const shownKeys = computed(
  () =>
    new Set(
      (showAll.value ? docs.value : docs.value.slice(0, CONFIRM_SHOWN)).map(
        docKey
      )
    )
);
const shown = (list: ConfirmDocument[]) =>
  list.filter((d) => shownKeys.value.has(docKey(d)));

function toggle(d: ConfirmDocument, on: boolean) {
  const key = docKey(d);
  entries.unticked = on
    ? entries.unticked.filter((k) => k !== key)
    : [...entries.unticked, key];
}

const total = (d: ConfirmDocument) => {
  const money = amt(d.total, d.currency);
  const own = session.company?.currency ?? null;
  return d.currency && d.currency !== own ? `${money} ${d.currency}` : money;
};
const mark = (d: ConfirmDocument) =>
  d.isReturn
    ? t(
        d.schemaName === 'SalesInvoice'
          ? 'docType.SalesInvoice.return'
          : 'docType.PurchaseInvoice.return'
      )
    : '';

const partyNowWords = computed(() => {
  const now = v.value?.partyNow;
  if (!now) return '';
  if (now.isIndividual)
    return t('invoiceNowConfirm.partyNow', {
      value: t('invoiceNowConfirm.partyNowIndividual'),
    });
  // Each "On the party now" line names its number (Product/UX gstn S3-2).
  return now.legalRegistrationNumber
    ? t('invoiceNowConfirm.partyNowUen', {
        value: now.legalRegistrationNumber,
      })
    : '';
});

/** gstn: the GST number this call would send, and the ticked sales. */
const gstSent = computed(() =>
  gstToSend(entries.choice, entries.gst, ticked.value)
);
const tickedSales = computed(
  () => ticked.value.filter((d) => d.side === 'sales').length
);
const gstNowWords = computed(() =>
  v.value?.gstNumber
    ? t('invoiceNowConfirm.partyNowGst', {
        value: v.value.gstNumber,
      })
    : ''
);

const summary = computed(() =>
  summaryWords(
    t,
    entries.choice,
    entries.number,
    ticked.value.length,
    gstSent.value,
    tickedSales.value,
    entries.gst
  )
);

/* ---------------- sending ---------------- */

const tried = ref(false);
const sending = ref(false);
const numberError = ref('');
const gstError = ref('');
const error = ref('');
/** S2-1: the documents that dropped off the list after a refusal. */
const dropped = ref<string[]>([]);
const done = ref<{
  identity: { legalRegistrationNumber: string | null; isIndividual: boolean };
  docs: ConfirmDocument[];
  /** gstn: the GST number stored on the sales, if any. */
  gst: string | null;
} | null>(null);
const doneSales = computed(
  () => done.value?.docs.filter((d) => d.side === 'sales').length ?? 0
);
const doneShowAll = ref(false);

const missingChoice = computed(() => tried.value && !entries.choice);
const missingNumber = computed(
  () => tried.value && entries.choice === 'business' && !entries.number.trim()
);
const missingReason = computed(() => tried.value && !entries.reason.trim());
const missingDocs = computed(() => tried.value && !ticked.value.length);

/**
 * Show all: focus on the first row it showed, as the page draws them
 * (Product/UX S3-2): sales above purchases, while the first ten are the
 * oldest across both sides (verifier v3 S4-1).
 */
async function showAllRows() {
  const before = new Set(shownKeys.value);
  showAll.value = true;
  const first = [...sales.value, ...purchases.value].find(
    (d) => !before.has(docKey(d))
  );
  if (first) await focus(`inc-doc-${docs.value.indexOf(first)}`);
}
async function showAllDone() {
  doneShowAll.value = true;
  await focus(`inc-done-item-${CONFIRM_SHOWN}`);
}

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}

// A server refusal at a field goes once its value changes (Product/UX gstn S4-3).
watch(
  () => entries.number,
  () => (numberError.value = '')
);
watch(
  () => entries.gst,
  () => (gstError.value = '')
);

function choose(c: ConfirmChoice) {
  entries.choice = c;
  numberError.value = '';
  gstError.value = '';
}

async function confirm() {
  tried.value = true;
  error.value = '';
  numberError.value = '';
  gstError.value = '';
  if (missingDocs.value) return focus('inc-doc-0');
  if (missingChoice.value) return focus('inc-choice-business');
  if (missingNumber.value) return focus('inc-number');
  if (missingReason.value) return focus('inc-reason');
  const sent = ticked.value;
  const business = entries.choice === 'business';
  const gst = gstSent.value;
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      invoiceNowLegacyIdentity: {
        party: party.value,
        legalRegistrationNumber: business ? entries.number.trim() : null,
        isIndividual: !business,
        ...(gst ? { gstRegistrationNumber: gst } : {}),
        documents: sent.map((d) => ({
          schemaName: d.schemaName,
          name: d.name,
        })),
      },
      ...ownerAct(session.name, entries.reason),
    });
    const r = out.invoiceNowLegacyIdentityRequest;
    done.value = {
      identity: r?.identity ?? {
        legalRegistrationNumber: business ? entries.number.trim() : null,
        isIndividual: !business,
      },
      docs: sent,
      gst: r?.gstRegistrationNumber ?? gst,
    };
    doneShowAll.value = false;
    dropped.value = [];
    tried.value = false;
    showAll.value = false;
    // What's left keeps its ticks (verifier v2 S3-1): a document the owner
    // left out stays unticked, never armed with the identity just declined
    // for it; only the next batch past 200 comes up ticked (an untick of a
    // document no longer listed matches nothing). The choice, the number
    // and the reason are kept.
    await view.load();
    if (!v.value?.documentsToList) confirmKept.delete(party.value);
    await focus('inc-done');
  } catch (err) {
    const place = refusalPlace(err);
    if (place === 'documents') {
      // S2-1: someone else got there; read again, name what dropped off,
      // keep everything else.
      await view.load();
      // By schema and name (a sale and a purchase may share a name).
      const now = new Set(docs.value.map(docKey));
      dropped.value = sent
        .filter((d) => !now.has(docKey(d)))
        .map((d) => d.name);
      tried.value = false;
      if (!dropped.value.length)
        error.value = t('invoiceNowConfirm.error.notSaved');
      else if (docs.value.length) await focus('inc-dropped');
    } else if (place === 'number') {
      numberError.value = t('invoiceNowConfirm.error.number');
      await focus('inc-number');
    } else if (place === 'gst' && sales.value.length) {
      gstError.value = t('invoiceNowConfirm.error.gst');
      await focus('inc-gst');
    } else {
      error.value = handleError(err);
    }
  } finally {
    sending.value = false;
  }
}

/** "Back to the GST F5 return": a step back when it was the page before. */
function backToF5() {
  if (f5Before()) router.back();
  else void router.push(F5);
}

const state = computed(() =>
  view.loading.value && !v.value
    ? 'loading'
    : view.error.value && !v.value
    ? 'error'
    : 'ready'
);

Object.assign(entries, confirmKept.get(party.value) ?? emptyEntries());
void view.load();
</script>

<template>
  <div class="max-w-2xl space-y-4" data-test="invoicenow-confirm">
    <PageHeader :back="back" :title="t('invoiceNowConfirm.title')" />
    <StateBlock
      :state="state"
      :rows="5"
      :error="view.error.value"
      :on-retry="view.load"
    >
      <div v-if="v" class="space-y-4">
        <div class="space-y-1">
          <p class="font-medium break-words" data-test="inc-party">
            {{ v.party.name }}
          </p>
          <p
            v-if="sidesWords"
            class="text-sm text-text-muted"
            data-test="inc-sides"
          >
            {{ sidesWords }}
          </p>
        </div>

        <!-- Done: what was confirmed, then the way back (or what's left). -->
        <section
          v-if="done"
          class="inc-done space-y-2"
          role="status"
          data-test="inc-done-notice"
        >
          <h2
            id="inc-done"
            tabindex="-1"
            class="text-lg font-semibold"
            data-test="inc-done"
          >
            {{ t('invoiceNowConfirm.done.heading') }}
          </h2>
          <p data-test="inc-done-body">
            <WholeText
              :text="
                doneWords(
                  t,
                  done.identity,
                  done.docs.length,
                  done.gst,
                  doneSales
                )
              "
              :keep="
                wholeNumbers(done.identity.legalRegistrationNumber, done.gst)
              "
            />
          </p>
          <ul class="space-y-1 text-sm" data-test="inc-done-list">
            <li
              v-for="(d, i) in doneShowAll
                ? done.docs
                : done.docs.slice(0, CONFIRM_SHOWN)"
              :key="docKey(d)"
              data-test="inc-done-item"
            >
              <router-link
                :id="`inc-done-item-${i}`"
                :to="{
                  name: 'document',
                  params: { schemaName: d.schemaName, name: d.name },
                }"
                class="link font-medium whitespace-nowrap"
                >{{ d.name }}</router-link
              >
              · {{ day(d.date) }}
            </li>
          </ul>
          <Button
            v-if="!doneShowAll && done.docs.length > CONFIRM_SHOWN"
            variant="ghost"
            data-test="inc-done-show-all"
            @click="showAllDone"
            >{{
              t('gstF5.invoiceNowData.showAll', { count: done.docs.length })
            }}</Button
          >
          <p v-if="v.documentsToList" data-test="inc-remaining">
            {{
              t('invoiceNowConfirm.done.remaining', {
                count: v.documentsToList,
              })
            }}
          </p>
          <Button v-else data-test="inc-back" @click="backToF5">{{
            t('invoiceNowConfirm.backToF5')
          }}</Button>
        </section>

        <!-- Nothing (left) to confirm. -->
        <div
          v-if="!v.documentsToList && !done"
          class="space-y-3"
          data-test="inc-empty"
        >
          <p>
            {{ t('invoiceNowConfirm.empty', { party: v.party.name }) }}
          </p>
          <Button data-test="inc-back" @click="backToF5">{{
            t('invoiceNowConfirm.backToF5')
          }}</Button>
        </div>

        <form
          v-if="v.documentsToList"
          class="space-y-5"
          novalidate
          data-test="inc-form"
          @submit.prevent="confirm"
        >
          <p v-if="!done" class="text-sm" data-test="inc-lead">
            {{ t('invoiceNowConfirm.lead') }}
          </p>
          <Alert
            v-if="dropped.length"
            id="inc-dropped"
            tone="warn"
            tabindex="-1"
            data-test="inc-dropped"
            >{{
              t('invoiceNowConfirm.dropped', { numbers: dropped.join(', ') })
            }}</Alert
          >

          <fieldset
            class="space-y-2"
            :aria-describedby="missingDocs ? 'inc-documents-error' : undefined"
            data-test="inc-documents"
          >
            <legend class="text-sm font-medium mb-1">
              {{ t('invoiceNowConfirm.documents', { count: ticked.length }) }}
            </legend>
            <FieldError
              v-if="missingDocs"
              id="inc-documents-error"
              field="incDocuments"
              >{{ t('invoiceNowConfirm.error.documents') }}</FieldError
            >
            <template
              v-for="group in [
                { side: 'sales', list: sales },
                { side: 'purchase', list: purchases },
              ]"
              :key="group.side"
            >
              <template v-if="group.list.length">
                <h3
                  v-if="bothSides"
                  class="text-sm font-medium text-text-muted pt-1"
                  :data-test="`inc-side-${group.side}`"
                >
                  {{
                    t(
                      group.side === 'sales'
                        ? 'invoiceNowConfirm.sales'
                        : 'invoiceNowConfirm.purchases',
                      { count: group.list.length }
                    )
                  }}
                </h3>
                <div
                  v-for="d in shown(group.list)"
                  :key="docKey(d)"
                  class="inc-doc"
                  data-test="inc-doc"
                >
                  <input
                    :id="`inc-doc-${docs.indexOf(d)}`"
                    type="checkbox"
                    class="inc-doc-tick"
                    :checked="!entries.unticked.includes(docKey(d))"
                    :aria-label="d.name"
                    data-test="inc-doc-tick"
                    @change="
                      toggle(d, ($event.target as HTMLInputElement).checked)
                    "
                  />
                  <div class="inc-doc-cols">
                    <!-- Issue 120 L42: a credit note's mark is an inline-block
                         no wider than the line, its space before it outside
                         it and nothing after it, so it moves whole under its
                         number when it fits a line and wraps among its own
                         words only when it is wider. Nowrap, it was wider
                         than a phone's line at 200% zoom in vi and pl, and
                         the fieldset grew to fit it: the page scrolled
                         sideways. -->
                    <p>
                      <router-link
                        :to="{
                          name: 'document',
                          params: { schemaName: d.schemaName, name: d.name },
                        }"
                        class="link font-medium whitespace-nowrap"
                        data-test="inc-doc-link"
                        >{{ d.name }}</router-link
                      ><template v-if="d.isReturn"
                        >{{ ' '
                        }}<label
                          :for="`inc-doc-${docs.indexOf(d)}`"
                          class="inline-block max-w-full"
                          data-test="inc-doc-mark"
                          >{{ mark(d) }}</label
                        ></template
                      >
                    </p>
                    <!-- The date and the total label the tick: tapping them toggles it. -->
                    <label
                      :for="`inc-doc-${docs.indexOf(d)}`"
                      class="inc-doc-when"
                    >
                      <span data-test="inc-doc-date">{{ day(d.date) }}</span
                      ><span class="inc-doc-narrow"> · </span
                      ><span
                        class="inc-doc-narrow tabular-nums"
                        data-test="inc-doc-total-narrow"
                        >{{ total(d) }}</span
                      >
                    </label>
                    <label
                      :for="`inc-doc-${docs.indexOf(d)}`"
                      class="inc-doc-total tabular-nums"
                      data-test="inc-doc-total"
                    >
                      {{ total(d) }}
                    </label>
                  </div>
                </div>
              </template>
            </template>
            <Button
              v-if="!showAll && docs.length > CONFIRM_SHOWN"
              variant="ghost"
              data-test="inc-show-all"
              @click="showAllRows"
              >{{
                t('gstF5.invoiceNowData.showAll', { count: docs.length })
              }}</Button
            >
            <p v-if="more" class="text-sm" data-test="inc-more">
              {{ t('invoiceNowConfirm.more', { count: more }) }}
            </p>
          </fieldset>

          <fieldset
            class="space-y-2"
            :aria-describedby="missingChoice ? 'inc-choice-error' : undefined"
            data-test="inc-choice"
          >
            <legend class="text-sm font-medium mb-1">
              {{ t('invoiceNowConfirm.choice') }}
            </legend>
            <FieldError
              v-if="missingChoice"
              id="inc-choice-error"
              field="incChoice"
              >{{ t('invoiceNowConfirm.error.choice') }}</FieldError
            >
            <label class="radio break-words">
              <input
                id="inc-choice-business"
                type="radio"
                name="inc-choice"
                value="business"
                :checked="entries.choice === 'business'"
                data-test="inc-choice-business"
                @change="choose('business')"
              />
              <span class="min-w-0 flex-1" data-test="radio-words">{{
                t('invoiceNowConfirm.business')
              }}</span>
            </label>
            <div
              v-if="entries.choice === 'business'"
              class="space-y-1 pl-7"
              data-test="inc-business"
            >
              <Label for="inc-number">{{
                t('invoiceNowConfirm.number')
              }}</Label>
              <Input
                id="inc-number"
                v-model="entries.number"
                autocomplete="off"
                maxlength="100"
                :aria-invalid="missingNumber || !!numberError"
                :aria-describedby="
                  missingNumber || numberError
                    ? 'inc-number-hint inc-number-error'
                    : 'inc-number-hint'
                "
                data-test="inc-number"
              />
              <p
                id="inc-number-hint"
                class="text-sm text-text-muted"
                data-test="inc-number-hint"
              >
                {{ t('invoiceNowConfirm.numberHint') }}
              </p>
              <FieldError
                v-if="missingNumber || numberError"
                id="inc-number-error"
                field="incNumber"
                >{{
                  numberError || t('invoiceNowConfirm.error.number')
                }}</FieldError
              >
              <!-- Task gstn piece 2: the customer's GST number, sales only. -->
              <div v-if="sales.length" class="space-y-1 pt-3">
                <Label for="inc-gst">{{
                  t('invoiceNowConfirm.gstNumber')
                }}</Label>
                <Input
                  id="inc-gst"
                  v-model="entries.gst"
                  autocomplete="off"
                  maxlength="20"
                  :aria-invalid="!!gstError"
                  :aria-describedby="
                    [
                      'inc-gst-hint',
                      gstError ? 'inc-gst-error' : '',
                      gstNowWords ? 'inc-gst-now' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')
                  "
                  data-test="inc-gst"
                />
                <p
                  id="inc-gst-hint"
                  class="text-sm text-text-muted"
                  data-test="inc-gst-hint"
                >
                  {{ t('invoiceNowConfirm.gstNumberHint') }}
                </p>
                <FieldError v-if="gstError" id="inc-gst-error" field="incGst">{{
                  gstError
                }}</FieldError>
                <p
                  v-if="gstNowWords"
                  id="inc-gst-now"
                  class="text-sm text-text-muted"
                  data-test="inc-gst-now"
                >
                  <WholeText
                    :text="gstNowWords"
                    :keep="wholeNumbers(v?.gstNumber)"
                  />
                </p>
              </div>
            </div>
            <label class="radio break-words">
              <input
                type="radio"
                name="inc-choice"
                value="individual"
                :checked="entries.choice === 'individual'"
                data-test="inc-choice-individual"
                @change="choose('individual')"
              />
              <span class="min-w-0 flex-1" data-test="radio-words">{{
                t('invoiceNowConfirm.individual')
              }}</span>
            </label>
            <div class="space-y-1 pl-7 text-sm text-text-muted">
              <p v-if="sales.length" data-test="inc-individual-sales">
                {{ t('invoiceNowConfirm.individualSales') }}
              </p>
              <p v-if="purchases.length" data-test="inc-individual-purchases">
                {{ t('invoiceNowConfirm.individualPurchases') }}
              </p>
            </div>
            <p
              v-if="partyNowWords"
              class="text-sm text-text-muted"
              data-test="inc-party-now"
            >
              <WholeText
                :text="partyNowWords"
                :keep="wholeNumbers(v?.partyNow?.legalRegistrationNumber)"
              />
            </p>
          </fieldset>

          <div class="space-y-1">
            <Label for="inc-reason">{{ t('companies.act.reason') }}</Label>
            <Textarea
              id="inc-reason"
              v-model="entries.reason"
              rows="2"
              :aria-invalid="missingReason"
              :aria-describedby="missingReason ? 'inc-reason-error' : undefined"
              data-test="inc-reason"
            />
            <FieldError
              v-if="missingReason"
              id="inc-reason-error"
              field="incReason"
              >{{ t('credentials.reasonRequired') }}</FieldError
            >
          </div>

          <Alert v-if="error" tone="error" data-test="inc-error">{{
            error
          }}</Alert>
          <div class="space-y-2">
            <p
              v-if="summary"
              id="inc-summary"
              aria-live="polite"
              data-test="inc-summary"
            >
              <WholeText
                :text="summary"
                :keep="wholeNumbers(entries.number.trim(), gstSent)"
              />
            </p>
            <Button
              type="submit"
              :loading="sending"
              :aria-describedby="summary ? 'inc-summary' : undefined"
              data-test="inc-confirm"
              >{{ t('invoiceNowConfirm.confirm') }}</Button
            >
          </div>
        </form>
      </div>
    </StateBlock>
  </div>
</template>

<style scoped>
/* Each document: the tick, then its number, date and total. Plain CSS, not
   Tailwind: this build has no arbitrary values (Product/UX as-built S2-1). */
.inc-doc {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  min-height: 2.75rem;
  padding-block: 0.25rem;
}
.inc-doc-tick {
  flex-shrink: 0;
  width: 1.25rem;
  height: 1.25rem;
  margin-top: 0.125rem;
}
.inc-doc-cols {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 0.875rem;
  line-height: 1.5rem;
}
.inc-doc-when {
  display: block;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.inc-doc-total {
  display: none;
  cursor: pointer;
}
@media (min-width: 640px) {
  .inc-doc {
    align-items: center;
  }
  .inc-doc-tick {
    margin-top: 0;
  }
  .inc-doc-cols {
    display: grid;
    /* The total's column has a floor, so dates line up row to row
       (Product/UX re-check S4-1). */
    grid-template-columns: minmax(0, 1fr) auto minmax(6.5rem, auto);
    column-gap: 1.5rem;
    align-items: baseline;
  }
  .inc-doc-when {
    color: var(--color-text);
  }
  .inc-doc-narrow {
    display: none;
  }
  .inc-doc-total {
    display: block;
    text-align: right;
  }
}
/* The done notice: set apart from the party above and the form below
   (Product/UX as-built S3-4), in the ok Alert's colours. */
.inc-done {
  margin-block: 0.5rem 1rem;
  padding: 1rem;
  border: 1px solid var(--color-status-success-border);
  border-radius: var(--radius-lg);
  background: var(--color-status-success-surface);
}
</style>
