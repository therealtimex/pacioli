<script setup lang="ts">
/**
 * issue 109 (task vn11; Product/UX vn11 ask 5): Reports → Contractor tax
 * return: 01/NTNN for a month, a read-only preview from
 * `POST /api/view/fct-return`, worked out from the terms saved for each
 * contractor (Foreign contractors, ContractorTax.vue). For the owner and a
 * named approver; a viewer doesn't get it (lib/credentials VIEWER_PAGES).
 *
 * - It opens on the month just ended. The month list says which months
 *   have something in them, from the contractors' own read.
 * - 01/NTNN is declared for each payment unless the company registered to
 *   declare by month (Circular 89/2026 Art. 30.2(a)): the sheet says it
 *   shows the month only, and when each is due.
 * - `?payment=JournalEntry/JV-1004`: that payment's own return, the rule
 *   (Product/UX vn11 ask 7), with the way back to its line in the month.
 * - Books in another currency with a rate missing: no figure at all, only
 *   the notice and the way to the VND rates page (S2-1).
 * - Print: FctReturnForm, the form's own table on a landscape page. The
 *   button comes with the figures (S4-3).
 * - vn11 (Product/UX ask 16): after the owner says which payment a tax
 *   entry is for, the page reads again. This payment has figures: focus on
 *   line B, which says so. Still none (another payment chosen, or the link
 *   taken away): the saved notice at the top of the question, with the way
 *   to that payment's return, and focus there.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  contractorsRefusalKey,
  runWords,
  type ForeignContractors,
} from '../lib/fctTerms';
import {
  changedSince,
  contractorMonthOf,
  contractorMonths,
  inReturn,
  BY_MONTH_ID,
  isEntryThere,
  isPaymentGone,
  lastMonth,
  latestMonth,
  missingRatesOf,
  monthsWithReturn,
  payKey,
  paymentOf,
  takeOpenedPayment,
  type FctReturn,
  type MissingRates,
} from '../lib/fctReturn';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import { LINK_QUESTION_ID, type LinkOutcome } from '../lib/fctTaxLink';
import type { DocRef } from '../lib/fctReturn';
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import FctByMonth from '../components/FctByMonth.vue';
import FctReturnForm from '../components/FctReturnForm.vue';
import FctReturnSheet from '../components/FctReturnSheet.vue';
import MissingVndRates from '../components/MissingVndRates.vue';
import WholeText from '../components/WholeText.vue';

const route = useRoute();
const router = useRouter();

const period = computed(
  () => contractorMonthOf(route.query.period, today()) ?? lastMonth(today())
);
const months = computed(() => contractorMonths(today()));
/** One payment's return (the rule), or the month's. */
const payment = computed(() => paymentOf(route.query.payment));
const setMonth = (m: string) =>
  void router.replace({ query: { ...route.query, period: m } });

type Answer =
  | { ret: FctReturn; who: ForeignContractors }
  | { missing: MissingRates }
  | { gone: string; there: boolean }
  | { refused: string };
/** Kept from month to month, so the list's marks don't come and go. */
const known = ref<ForeignContractors | null>(null);
const view = useLoad<Answer>(async (): Promise<Answer> => {
  const month = period.value;
  const one = payment.value;
  try {
    const who = (
      await api.view<{ foreignContractors: ForeignContractors }>(
        token(),
        'foreign-contractors'
      )
    ).foreignContractors;
    known.value = who;
    const out = await api.viewPost<{ fctReturn: FctReturn }>(
      token(),
      'fct-return',
      { period: month, contractors: [], ...(one ? { payment: one } : {}) }
    );
    return { ret: out.fctReturn, who };
  } catch (err) {
    const missing = missingRatesOf(err);
    if (missing) return { missing };
    if (one && isPaymentGone(err)) return { gone: one.name, there: isEntryThere(err) };
    const refused = contractorsRefusalKey(err);
    if (refused) return { refused };
    throw err;
  }
});
const answer = computed(() =>
  view.data.value && 'ret' in view.data.value ? view.data.value : null
);
const missing = computed(() =>
  view.data.value && 'missing' in view.data.value
    ? view.data.value.missing
    : null
);
const gone = computed(() =>
  view.data.value && 'gone' in view.data.value ? view.data.value.gone : null
);
/** Nothing to link to: no such entry. */
const noEntry = computed(
  () =>
    !!view.data.value && 'gone' in view.data.value && !view.data.value.there
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);
const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);

const withReturn = computed(() =>
  known.value ? monthsWithReturn(known.value) : new Set<string>()
);
const monthWords = (m: string) =>
  runWords({ from: m, to: m }, session.lang, t);
function monthName(m: string) {
  const words = monthWords(m);
  return words.charAt(0).toUpperCase() + words.slice(1);
}
function monthOption(m: string) {
  const name = monthName(m);
  return withReturn.value.has(m)
    ? t('fctReturn.monthWith', { month: name })
    : name;
}
const changed = computed(() =>
  answer.value
    ? changedSince(answer.value.ret, answer.value.who)
    : new Map<string, string>()
);
/** A payment of a month declared whole has no paper: it isn't a return. */
const printable = computed(
  () =>
    !!answer.value &&
    inReturn(answer.value.ret).length > 0 &&
    !(answer.value.ret.payment && answer.value.ret.declareByMonth.inForce)
);

/* ---- print: the form alone; landscape is FctReturnForm's own @page ---- */
const PRINTING = 'fct-return-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);

/* ---- between the month and a payment ---- */
const toMonth = computed(() => ({
  path: '/contractor-return',
  query: { period: period.value },
}));
const back = computed(() =>
  payment.value
    ? { to: toMonth.value, label: monthName(period.value) }
    : reportsBack()
);
async function focus(id: string) {
  await nextTick();
  if (typeof document === 'undefined') return;
  const el = document.getElementById(id);
  el?.scrollIntoView?.({ block: 'center' });
  el?.focus();
}
/** Back on the month: on the link of the payment that was open (S3-5). */
async function read() {
  await view.load();
  if (payment.value) return;
  const id = takeOpenedPayment();
  if (route.query.to === 'declares') {
    await focus(BY_MONTH_ID);
    // Once: a month chosen later stays where it is.
    const { to: _to, ...query } = route.query;
    return void router.replace({ query });
  }
  if (id) await focus(id);
}
/* ---- vn11: a tax entry's payment, saved ---- */
const linkNotice = ref<{ words: string; to?: DocRef; period?: string } | null>(
  null
);
function linkWords(o: LinkOutcome): string {
  const id = o.actionId ?? '';
  if (o.kind === 'here')
    return t('fctReturn.link.savedHere', { entry: o.withholding.name, id });
  if (o.kind === 'elsewhere')
    return t('fctReturn.link.savedElsewhere', {
      entry: o.withholding.name,
      payment: o.to?.name ?? '',
      id,
    });
  if (o.kind === 'removed')
    return t('fctReturn.link.savedRemoved', { entry: o.withholding.name, id });
  return t('fctReturn.link.savedSame', { entry: o.withholding.name });
}
async function linkSaved(party: string, outcomes: LinkOutcome[]) {
  if (!outcomes.length) {
    // "Read the page again" after a refusal with nothing saved before it.
    linkNotice.value = null;
    await view.load({ keep: true });
    const ret = answer.value?.ret;
    const none = (ret?.unlinked ?? []).some((c) => c.party === party);
    return focus(
      !none && ret?.payment
        ? `fct-return-${encodeURIComponent(party).replace(/%/g, '_')}-linked`
        : LINK_QUESTION_ID
    );
  }
  const away = [...outcomes].reverse().find((o) => o.kind === 'elsewhere');
  linkNotice.value = {
    words: [
      // A save sent again after a refusal: the ones already saved are "same".
      ...(outcomes.some((o) => o.kind !== 'same')
        ? outcomes.filter((o) => o.kind !== 'same')
        : outcomes
      ).map(linkWords),
      ...(outcomes.some((o) => o.kind === 'removed' || o.kind === 'elsewhere')
        ? [t('fctReturn.link.stillNone')]
        : []),
    ].join(' '),
    ...(away?.to && away.toDate
      ? { to: away.to, period: away.toDate.slice(0, 7) }
      : {}),
  };
  await view.load({ keep: true });
  const ret = answer.value?.ret;
  const none = (ret?.unlinked ?? []).some((c) => c.party === party);
  if (!none && ret?.payment) {
    linkNotice.value = null;
    await focus(
      `fct-return-${encodeURIComponent(party).replace(/%/g, '_')}-linked`
    );
  } else await focus(`${LINK_QUESTION_ID}-notice`);
}
watch(
  () => [period.value, route.query.payment],
  () => (linkNotice.value = null)
);
onMounted(() => void read());
watch([period, () => route.query.payment], async ([, now], [, was]) => {
  // The link that opened it is gone: to what it opened.
  if (now && now !== was) await focus('fct-return-payment-title');
  await read();
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="contractor-return">
    <PageHeader
      :title="t('fctReturn.title')"
      :intro="t(payment ? 'fctReturn.payment.intro' : 'fctReturn.intro')"
      :back="back"
    >
      <template v-if="printable" #actions>
        <Button
          variant="outline"
          size="sm"
          data-test="fct-return-print"
          @click="print"
          >{{ t('vatReturn.print') }}</Button
        >
      </template>
    </PageHeader>
    <BooksChangedNotice v-if="answer" :up-to="answer.ret.toDate" />
    <h2
      v-if="payment"
      id="fct-return-payment-title"
      tabindex="-1"
      class="text-lg font-semibold"
      data-test="fct-return-payment-title"
    >
      {{ t('fctReturn.payment') }}{{ ' ' }}
      <span v-if="noEntry" class="wrap-anywhere">{{ payment.name }}</span>
      <router-link
        v-else
        :to="{ name: 'document', params: payment }"
        class="link wrap-anywhere"
        >{{ payment.name }}</router-link
      ><template v-if="answer?.ret.payment"
        >, {{ day(answer.ret.payment.date) }}</template
      >
    </h2>
    <div v-else class="space-y-1">
      <Label for="fct-return-month">{{ t('vatReturn.month') }}</Label>
      <Select
        id="fct-return-month"
        :model-value="period"
        data-test="fct-return-month"
        @update:model-value="(m) => setMonth(String(m))"
      >
        <option v-for="m in months" :key="m" :value="m">
          {{ monthOption(m) }}
        </option>
      </Select>
    </div>
    <Notice level="attention" data-test="fct-return-preview">{{
      t('vatReturn.preview')
    }}</Notice>

    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <MissingVndRates
        v-if="missing"
        :documents="missing.documents"
        :count="missing.count"
        :owner="isOwnerSignIn()"
        kind="contractor-return"
        :period="period"
        :payment="payment ? payKey(payment) : undefined"
      />
      <Notice v-else-if="gone" level="note" data-test="fct-return-gone">
        <p>
          <WholeText
            :text="
              t('fctReturn.gone', { name: gone, month: monthWords(period) })
            "
          />{{ ' ' }}
          <router-link :to="toMonth" class="link">{{
            t('fctReturn.toMonth', { month: monthWords(period) })
          }}</router-link>
        </p>
      </Notice>
      <Notice v-else-if="refused" level="note" data-test="fct-return-refused">{{
        t(refused)
      }}</Notice>
      <FctReturnSheet
        v-else-if="answer"
        :ret="answer.ret"
        :today="today()"
        :owner="isOwnerSignIn()"
        :changed="changed"
        :any-marked="answer.who.contractors.length > 0"
        :latest="latestMonth(withReturn, today(), answer.ret.period)"
        :link-notice="linkNotice"
        @link-saved="linkSaved"
      />
      <FctByMonth
        v-if="answer && !payment"
        class="mt-6"
        :value="answer.ret.declareByMonth"
        :owner="isOwnerSignIn()"
        :today="today()"
        @saved="view.load({ keep: true })"
      />
    </StateBlock>
    <Teleport v-if="answer && printable" to="body">
      <div class="fct-form-paper">
        <FctReturnForm
          :ret="answer.ret"
          :company-name="session.companyView?.companyName ?? ''"
        />
      </div>
    </Teleport>
  </main>
</template>
