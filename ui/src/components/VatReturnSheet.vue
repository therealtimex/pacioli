<script setup lang="ts">
/**
 * issue 109 part 1 (ui r141): one VAT return 01/GTGT as the view gives it (see
 * pages/VatReturn.vue): the period, the form's indicators in its own order
 * with their numbers and printed Vietnamese labels (en/pl words under
 * them), the lines from a secondary source marked, what the books don't
 * tell listed, the tie to 33311 and 1331 with each difference named by its
 * entry, and what to look at. On paper (the page's Print) the preview
 * sentence heads it.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { isOwnerSignIn, session, t } from '../lib/session';
import { accountWords, plain } from '../lib/ownerWords';
import { hasOwnerMenu } from '../lib/nav';
import { amt, day, today, num } from '../lib/format';
import {
  accountCodes,
  bracketIds,
  indicatorKey,
  isSecondary,
  namedWords,
  notFilledKey,
  refundIssueKeys,
  recordedParts,
  sideIssueKey,
  was22Reasons,
  type VatReturn,
  type VatReturnIndicator,
  type VatReturnIssue,
  withheldParties,
  saidWords,
  unclearMonths,
} from '../lib/vatReturn';
import { periodName } from '../lib/carLimit';
import { vatFctShown } from '../lib/fctChoices';
import {
  contractorsVat,
  noticeCountWords,
  vatCutLeft,
} from '../lib/vatReturnNotices';
import { monthOf } from '../lib/foundation';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';
import BoughtBeforeDeduction from './BoughtBeforeDeduction.vue';
import ContractorTaxDays from './ContractorTaxDays.vue';
import NotByBankNotice from './NotByBankNotice.vue';
import SalesAcrossPeriods from './SalesAcrossPeriods.vue';
import TaxDueLine from './TaxDueLine.vue';
import Notice from './ui/Notice.vue';
import VatCutInvoices from './VatCutInvoices.vue';
import VatReturnChanges from './VatReturnChanges.vue';
import VatReturnContractorChanges from './VatReturnContractorChanges.vue';
import VatUnclearNotice from './VatUnclearNotice.vue';

const props = defineProps<{
  ret: VatReturn;
  /** From Home: on to the bills to pay by bank. */
  toPay?: boolean;
}>();
/**
 * issue 128 (task fc1): the page's Foreign contractors section is asked to
 * open at a supplier (the tie's "choose the contractor above").
 */
const emit = defineEmits<{ (e: 'choose-contractor', party: string): void }>();
/** The page shows its Foreign contractors section for this return. */
const fctSection = computed(() => vatFctShown(props.ret));
const ledgerCurrency = computed(() => props.ret.ledger.currency ?? props.ret.currency);
const changedRates = computed(() => (props.ret.vndFrom?.documents ?? []).filter(d => d.history.length > 1));

/** The indicator's value: an amount, or [21]'s tick. */
function shown(i: VatReturnIndicator) {
  if (typeof i.value === 'boolean')
    return i.value ? t('vatReturn.ticked') : t('vatReturn.notTicked');
  if (i.value === null) return t('vatReturn.notKnown');
  return amt(i.value, props.ret.currency);
}
/** The printed label's words in the session's language (vi: none). */
const translated = (i: VatReturnIndicator) =>
  session.lang === 'vi' ? '' : t(indicatorKey(i.id));
/** A source worth saying: [22] from the ledger or stated, [37]–[42] stated. */
function sourceWords(i: VatReturnIndicator) {
  if (i.source === 'ledger') {
    const key = plain('vatReturn.source.ledger');
    return (i.otherAccounts?.length || i.heldOutputAccounts?.length) &&
      key === 'vatReturn.source.ledger'
      ? t('vatReturn.source.ledgerOf', {
          accounts: accountCodes('1331', i.otherAccounts),
          output: accountCodes('33311', i.heldOutputAccounts),
        })
      : t(key);
  }
  if (i.source === 'first return') return t('vatReturn.source.first');
  if (i.byReturns)
    return t('vatReturn.source.returns', {
      period: periodName(i.byReturns.made, session.lang, t),
    });
  if (i.source === 'recorded') return t('vatReturn.source.recorded');
  if (i.source === 'stated')
    return i.fromLedger !== undefined
      ? t('vatReturn.source.statedOver', {
          amount: amt(i.fromLedger, props.ret.currency),
        })
      : t('vatReturn.source.stated');
  return '';
}
/** Issue 455: named for [37] or [38], and in no figure yet. */
const namedOf = (id: string) =>
  namedWords(
    props.ret,
    id,
    t,
    (value) => amt(value, 'VND'),
    (p) => periodName(p, session.lang, t)
  );
/** Issue 397: their VAT in [24], deducted only once it is paid. */
const fctVat = computed(() => contractorsVat(props.ret));
/** Issue 397: the paper leaves out some of the page's notices. */
const noticeCount = computed(() => noticeCountWords(props.ret, t));
/** The lines with 8 % sales: [23]–[25] are marked for contractors' VAT. */
const secondary = computed(() =>
  props.ret.indicators
    .filter((i) => isSecondary(i) && i.ofWhichFct === undefined)
    .map((i) => `[${i.id}]`)
);
/** Issue 427: whoever added this VAT by hand must not any more. */
const below = computed(() => {
  const x = props.ret.below33311;
  if (!x || !Number(x.vat)) return '';
  const its = t('vatReturn.below33311', {
    amount: amt(x.vat, props.ret.currency),
    accounts: x.accounts.join(', '),
  });
  return x.old ? `${its} ${t('vatReturn.below33311Old')}` : its;
});
/** A not-filled entry in the session's words (the server's, if new). */
function whyWords(n: VatReturn['notFilled'][number]) {
  // issue 128 (task fc1): the contractors' omission points at the section
  // when the page shows it (the owner chooses; others ask the owner).
  if (n.ids[0] === '23' && fctSection.value)
    return t(
      isOwnerSignIn() ? 'vatReturn.notFilled.23choose' : 'vatReturn.notFilled.23ask'
    );
  const key = plain(notFilledKey(n));
  const words = t(key, {
    period: n.period ? periodName(n.period, session.lang, t) : '',
    n: String(n.more ?? ''),
  });
  return words === key ? n.why : words;
}
/**
 * A formula as printed; [41]'s "given as a positive amount" in the
 * session's words (Product/UX S4 1). One the page doesn't know: as given.
 */
const POSITIVE = ', given as a positive amount';
const formulaWords = (f: string) =>
  f.endsWith(POSITIVE)
    ? `${f.slice(0, -POSITIVE.length)}, ${t('vatReturn.formula.positive')}`
    : f;
/** Product/UX S4 4: a period not over yet (in the company's time zone). */
const notOver = computed(() => props.ret.toDate >= today());
/** Issue 291: [22] is from the books, and an earlier period has changed. */
const earlierChanged = computed(() =>
  props.ret.issues.some((i) => i.code === 'EARLIER_PERIOD_CHANGED')
);
/** What an issue names (issue 261: `documents`), linked below it. */
const documentsOf = (i: VatReturnIssue) => {
  if (i.changed)
    return i.changed.map((x) => ({ schemaName: x.referenceType, name: x.referenceName }));
  const entries = [
    ...(i.against33311 ?? []),
    ...(i.entries ?? []),
    ...(i.notCounted ?? []),
    ...(i.maybe ?? []).map((x) => x.entry),
  ];
  const [names, schemaName] = entries.length
    ? [entries, 'JournalEntry']
    : [
        i.invoices ?? i.documents ?? [],
        /^(BILLS|CONTRACTOR|CAR_LIMIT|IMPORT)_/.test(i.code) ? 'PurchaseInvoice' : 'SalesInvoice',
      ];
  return names.map((name) => ({ schemaName, name }));
};
/** Issue 427: how many months the notices on old returns name. */
const unclear = computed(() =>
  props.ret.issues.reduce((n, i) => n + (unclearMonths(i)?.length ?? 0), 0)
);
/** An issue in the session's words (the server's, if new). */
function issueWords(i: VatReturnIssue) {
  if (i.code === 'SALES_WITHOUT_VAT_CATEGORY')
    return t('vatReturn.issue.noCategory', {
      net: `${amt(i.net, props.ret.currency)}${props.ret.ledger.currency && props.ret.ledger.currency !== props.ret.currency ? ` ${props.ret.currency}` : ''}`,
    });
  if (i.code === 'FCT_VAT_NOT_ON_1331') {
    const [declared, booked] = [Number(i.inReturn), Number(i.on1331)];
    // Issue 402: the wrong entry first, before anyone books another.
    return [
      ...(i.against33311 ?? []).map((entry) =>
        t('vatReturn.issue.fctAgainst33311', { entry })
      ),
      ...(declared === booked
        ? []
        : [
            t(
              booked > declared
                ? 'vatReturn.issue.fctDeductionTwice'
                : 'vatReturn.issue.fctDeduction',
              { declared: amt(i.inReturn, 'VND'), booked: amt(i.on1331, 'VND') }
            ),
          ]),
      ...(i.maybe ?? []).map(({ entry, amount, twice, linked }) =>
        t(
          twice
            ? linked
              ? 'vatReturn.issue.fctMaybeTwiceLinked'
              : 'vatReturn.issue.fctMaybeTwice'
            : linked
            ? 'vatReturn.issue.fctMaybeLinked'
            : 'vatReturn.issue.fctMaybe',
          { entry, amount: amt(amount, 'VND') }
        )
      ),
      ...(declared > booked &&
      (i.maybe ?? []).reduce((n, x) => n + Number(x.amount), 0) > declared - booked
        ? [t('vatReturn.issue.fctMaybeNotAll')]
        : []),
    ].join(' ');
  }
  if (i.code === 'FCT_UNDECIDED') return t('vatReturn.issue.fctUndecided', { parties: (i.parties ?? []).join(', ') });
  if (i.code === 'FCT_SAVED_CONTRACTOR_GONE')
    return t('fct.issue.contractorGone', { parties: (i.parties ?? []).join(', ') });
  // Issue 261: the documents are linked below the words.
  const side = sideIssueKey(i);
  if (side) {
    const words = t(plain(side), {
      account: accountWords(i.account ?? ''),
      net: amt(i.net ?? '0', props.ret.currency),
      vat: amt(i.vat ?? '0', props.ret.currency),
      charge: amt(i.charge ?? '0', props.ret.currency),
      known: i.known
        ? t('vatReturn.issue.partOnVat', {
            known: amt(i.known, props.ret.currency),
            vatAccount: accountWords(i.vatAccount ?? ''),
          })
        : '',
      // Issue 258: its 8% ended, whatever else is in it.
      cut: i.through
        ? t(plain(`vatReturn.issue.partAt8${i.notes ? '.notes' : ''}`), {
            through: day(i.through),
          })
        : '',
      netBefore: amt(i.netBefore ?? '0', props.ret.currency),
      vatBefore: amt(i.vatBefore ?? '0', props.ret.currency),
      amount: amt(i.amount ?? '0', props.ret.currency),
      before: amt(i.before ?? '0', props.ret.currency),
      now: amt(i.now ?? '0', props.ret.currency),
      ...recordedParts(i.recorded, (x) => amt(x, props.ret.currency)),
      by: amt(i.by ?? '0', props.ret.currency),
      from: i.from ? day(i.from) : '',
      through: i.through ? day(i.through) : '',
      period: i.period ? periodName(i.period, session.lang, t) : '',
      // Issues 390 and 391: each reason with its amount.
      why: was22Reasons(i)
        .map((r) =>
          t(plain(r.key), { amount: amt(r.amount, props.ret.currency) })
        )
        .join(' '),
    });
    // Issue 391: by contractor, and what a refund booked in the period does.
    if (i.contractors)
      return `${words} ${i.contractors
        .map((c) =>
          t('vatReturn.issue.contractorPart', {
            party: c.party,
            amount: amt(c.amount, props.ret.currency),
            months: c.months.map((m) => monthOf(m, session.lang)).join(', '),
          })
        )
        .join(' ')}`;
    const more = refundIssueKeys(i).map((key) =>
      t(plain(key), {
        own: amt(i.ownRefund ?? '0', props.ret.currency),
        off: amt(i.takenOff22 ?? '0', props.ret.currency),
        beyond: amt(i.beyond22 ?? '0', props.ret.currency),
      })
    );
    if (more.length) return [words, ...more].join(' ');
    // Issue 298: what an earlier version showed is in the table below.
    if (i.earlier) return `${words} ${t('vatReturn.issue.contractorEarlier')}`;
    // Issue 381: the amounts are each bill's own.
    if (i.bills)
      return `${words} ${i.bills
        .map((b) =>
          t('vatReturn.issue.carBill', {
            invoice: b.invoice,
            net: amt(b.net, props.ret.currency),
            vat: amt(b.vat, props.ret.currency),
          })
        )
        .join(' ')}`;
    if (i.code === 'CAR_LIMIT_APPLIED' && i.filed)
      return `${words} ${t('vatReturn.issue.carFiled')}`;
    if (i.code === 'CAR_LIMIT_ASK_AGAIN' && i.lines?.length)
      return `${words} ${t('vatReturn.issue.was25', {
        before: amt(i.lines[0].before, props.ret.currency),
        now: amt(i.lines[0].now, props.ret.currency),
      })}`;
    return i.till ? `${words} ${t('vatReturn.issue.saleAtTill')}` : words;
  }
  // Issue 403: VAT paid at customs, in the return's own words.
  if (i.say)
    return saidWords(i.say, session.lang, (x) => amt(x, 'VND'), !hasOwnerMenu());
  if (i.code === 'EARLIER_PERIOD_CHANGED')
    return t('vatReturn.issue.EARLIER_PERIOD_CHANGED');
  if (i.code === 'LEDGER_DIFFERS') return t(plain('vatReturn.issue.ledgerDiffers'));
  return i.message;
}

/**
 * Task vn12 (Product/UX S3): an owner's fold is printed open, since an
 * accountant checks the paper; it is as it was afterwards.
 */
const fold = ref<HTMLDetailsElement | null>(null);
let shut = false;
const sheet = ref<HTMLElement | null>(null);
/** Issue 427: folded for everybody on the screen, and open on paper. */
let folded: HTMLDetailsElement[] = [];
function unfold() {
  const all = sheet.value?.querySelectorAll?.('details[data-print-open]');
  folded = ([...(all ?? [])] as HTMLDetailsElement[]).filter((x) => !x.open);
  for (const x of folded) x.open = true;
  shut = hasOwnerMenu() && !!fold.value && !fold.value.open;
  if (shut && fold.value) fold.value.open = true;
}
function refold() {
  for (const x of folded) x.open = false;
  folded = [];
  if (shut && fold.value) fold.value.open = false;
  shut = false;
}
const win = typeof window === 'undefined' ? null : window;
onMounted(() => {
  win?.addEventListener?.('beforeprint', unfold);
  win?.addEventListener?.('afterprint', refold);
});
onBeforeUnmount(() => {
  win?.removeEventListener?.('beforeprint', unfold);
  win?.removeEventListener?.('afterprint', refold);
});
</script>

<template>
  <div ref="sheet" class="vat-return-sheet space-y-4" data-test="vat-return-sheet">
    <header class="space-y-1">
      <p class="font-semibold" data-test="vat-return-form">
        <span lang="vi">{{ ret.form }} · {{ ret.periodLabel }}</span>
      </p>
      <p class="text-sm text-text-muted">
        {{
          t('vatReturn.period', {
            declares: t(`vatReturn.${ret.declares}`),
            from: day(ret.fromDate),
            to: day(ret.toDate),
            currency: ret.currency,
          })
        }}
      </p>
      <p v-if="ret.vndFrom" class="text-sm" data-test="vat-return-vnd-from">
        {{
          t('vatReturn.vndFrom', {
            asEntered: String(ret.vndFrom.asEntered),
            converted: String(ret.vndFrom.converted),
          })
        }}
      </p>
      <p
        v-for="d in changedRates"
        :key="`${d.referenceType}/${d.referenceName}`"
        class="text-sm wrap-anywhere"
        data-test="vat-return-rate-changed"
      >
        {{
          t('vatReturn.rateChanged', {
            document: d.referenceName,
            old: num(d.history[0].rate),
            oldSource: d.history[0].source,
            rate: num(d.rate),
            source: d.source ?? '',
          })
        }}
      </p>
      <TaxDueLine
        v-if="ret.deadline"
        :deadline="ret.deadline"
        :today="today()"
      />
      <p v-if="notOver" class="text-sm" data-test="vat-return-not-over">
        {{ t('vatReturn.notOver', { date: ret.toDate }) }}
      </p>
      <p class="vat-return-print-only text-sm">
        {{ t('vatReturn.preview') }}
      </p>
      <p
        v-if="noticeCount"
        class="vat-return-print-only text-sm font-semibold"
        data-test="vat-return-notice-count"
      >
        {{ noticeCount }}
      </p>
    </header>

    <VatReturnChanges
      v-if="ret.changes"
      :changes="ret.changes"
      :currency="ret.currency"
    />
    <VatReturnContractorChanges
      v-if="ret.contractorChanges"
      :changes="ret.contractorChanges"
      :currency="ret.currency"
    />

    <!-- Issue 293: read before the figures, which it doesn't change. -->
    <NotByBankNotice
      v-if="ret.notByBank"
      :views="[ret.notByBank]"
      of="vat"
      :to-pay="toPay"
      class="vat-return-no-print"
    />

    <!-- Issue 258: asked before the figures, which it doesn't change. -->
    <SalesAcrossPeriods v-if="ret.salesAcross" :across="ret.salesAcross" />
    <BoughtBeforeDeduction v-if="ret.boughtBefore" :bought="ret.boughtBefore" />

    <!-- Issue 397: printed too, as it is about a figure on the form. -->
    <Notice v-if="fctVat" level="attention" data-test="vat-return-fct-paid">{{
      t('vatReturn.fctPaid', { amount: amt(fctVat, ret.currency) })
    }}</Notice>

    <!-- Issue 226: beside it, when that tax was paid. -->
    <ContractorTaxDays
      v-if="ret.fctInput?.taxDays"
      :days="ret.fctInput.taxDays"
      :currency="ret.currency"
    />

    <Notice v-if="below" level="note" data-test="vat-return-below-33311">{{
      below
    }}</Notice>

    <Card as="div" class="overflow-x-auto">
      <table class="tbl tbl-statement" data-test="vat-return-lines">
        <thead>
          <tr>
            <th scope="col">{{ t('vatReturn.col.indicator') }}</th>
            <th scope="col">{{ t('vatReturn.col.label') }}</th>
            <th scope="col" class="num">{{ t('vatReturn.col.value') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="i in ret.indicators"
            :key="i.id"
            :data-indicator="i.id"
            :data-secondary="isSecondary(i) ? 'true' : undefined"
          >
            <th
              scope="row"
              class="vat-return-id whitespace-nowrap font-semibold"
            >
              [{{ i.id }}]
            </th>
            <td>
              <span lang="vi">{{ i.label }}</span>
              <span
                v-if="translated(i)"
                class="block text-sm text-text-muted"
                >{{ translated(i) }}</span
              >
              <span
                v-if="i.formula"
                class="block text-xs text-text-muted"
                data-test="formula"
                >{{ formulaWords(i.formula) }}</span
              >
              <span
                v-if="sourceWords(i)"
                class="block text-xs text-text-muted"
                data-test="source"
                >{{ sourceWords(i) }}</span
              >
              <!-- Issue 455: printed too, as whoever copies the line needs it. -->
              <span
                v-for="words in namedOf(i.id)"
                :key="words"
                class="block text-sm font-medium"
                data-test="named-for"
                >{{ words }}</span
              >
              <!-- Issue 291: this figure can hold VAT declared elsewhere. -->
              <span
                v-if="i.id === '22' && earlierChanged"
                class="block text-sm vat-return-no-print"
                data-test="earlier-period-changed"
                >{{ t('vatReturn.issue.EARLIER_PERIOD_CHANGED') }}</span
              >
              <span
                v-if="i.ofWhichFct !== undefined && ['23', '24'].includes(i.id)"
                class="block text-xs text-text-muted"
                data-test="of-which-fct"
                >{{
                  t('fct.ofWhich', { amount: amt(i.ofWhichFct, ret.currency) })
                }}</span
              >
              <Badge
                v-if="isSecondary(i)"
                variant="warning"
                size="compact"
                class="mt-1"
                data-test="secondary"
                >{{ t('vatReturn.secondary') }}</Badge
              >
            </td>
            <td class="num whitespace-nowrap" data-test="value">
              {{ shown(i) }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>

    <section
      v-if="secondary.length && ret.reducedRate"
      class="space-y-1"
      data-test="vat-return-secondary"
    >
      <h2 class="text-lg font-semibold">
        {{ t('vatReturn.secondaryTitle') }}
      </h2>
      <p class="text-sm">
        {{
          t('vatReturn.secondaryWhy', {
            lines: secondary.join(', '),
            net: amt(ret.reducedRate.net, ret.currency),
            vat: amt(ret.reducedRate.vat, ret.currency),
          })
        }}
      </p>
    </section>

    <VatCutInvoices v-if="ret.vatCut" :invoices="vatCutLeft(ret)" />

    <section
      v-if="ret.notFilled.length"
      class="space-y-1"
      data-test="vat-return-not-filled"
    >
      <h2 class="text-lg font-semibold">
        {{ t('vatReturn.notFilledTitle') }}
      </h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li
          v-for="n in ret.notFilled"
          :key="n.ids.join()"
          :data-ids="n.ids.join(' ')"
        >
          <span class="font-semibold">{{ bracketIds(n.ids) }}</span>
          {{ whyWords(n) }}
          <!-- Issue 427: the return whose record fills them. -->
          <router-link
            v-if="n.period && !n.nothingBefore"
            :to="{ name: 'vat-return', query: { period: n.period } }"
            class="link mt-1 block"
            data-test="vat-return-not-filled-open"
            >{{
              t('vatReturn.issue.openReturn', {
                period: periodName(n.period, session.lang, t),
              })
            }}</router-link
          >
        </li>
      </ul>
    </section>

    <section class="space-y-2" data-test="vat-return-ledger">
      <h2 class="text-lg font-semibold">
        {{ t(plain('vatReturn.ledgerTitle')) }}
      </h2>
      <p
        v-if="ret.ledger.currency"
        class="text-sm"
        data-test="vat-return-ledger-currency"
      >
        {{ t('vatReturn.ledgerCurrency', { currency: ledgerCurrency }) }}
      </p>
      <p class="flex flex-wrap items-center gap-2 text-sm">
        <Badge
          :variant="ret.ledger.ties ? 'success' : 'warning'"
          data-test="vat-return-ties"
          >{{
            ret.ledger.ties
              ? t(plain('vatReturn.ties'))
              : t(plain('vatReturn.differs'))
          }}</Badge
        >
      </p>
      <!-- Task vn12 (issue 116): the accounts are the accountant's; an
           owner opens them, or finds them open when they differ. -->
      <component
        :is="hasOwnerMenu() ? 'details' : 'div'"
        ref="fold"
        class="space-y-2"
        :open="hasOwnerMenu() && !ret.ledger.ties ? true : undefined"
        data-test="vat-return-accountant"
      >
        <summary v-if="hasOwnerMenu()" class="link cursor-pointer text-sm">
          {{ t('nav.accountant') }}
        </summary>
        <Card as="div" class="overflow-x-auto">
          <!-- Transposed (an account a column): fits 390 px without a scroll. -->
          <table class="tbl tbl-statement" data-test="vat-return-tie">
            <thead>
              <tr>
                <th scope="col">
                  <span class="sr-only">{{ t('vatReturn.col.account') }}</span>
                </th>
                <th scope="col" class="num" data-side="output">
                  {{
                    accountCodes(
                      ret.ledger.outputVat.account,
                      ret.ledger.outputVat.otherAccounts
                    )
                  }}
                  · [28]
                </th>
                <th scope="col" class="num" data-side="input">
                  {{
                    accountCodes(
                      ret.ledger.inputVat.account,
                      ret.ledger.inputVat.otherAccounts
                    )
                  }}
                  · [24]
                </th>
              </tr>
            </thead>
            <tbody>
              <tr data-row="ledger">
                <th scope="row">{{ t('vatReturn.col.ledger') }}</th>
                <td class="num">
                  {{ amt(ret.ledger.outputVat.ledger, ledgerCurrency) }}
                </td>
                <td class="num">
                  {{ amt(ret.ledger.inputVat.ledger, ledgerCurrency) }}
                </td>
              </tr>
              <tr data-row="declared">
                <th scope="row">
                  {{
                    t(
                      ret.ledger.currency
                        ? 'vatReturn.col.postedInvoices'
                        : 'vatReturn.col.declared'
                    )
                  }}
                </th>
                <td class="num">
                  {{ amt(ret.ledger.outputVat.declared28, ledgerCurrency) }}
                </td>
                <td class="num">
                  {{ amt(ret.ledger.inputVat.declared24, ledgerCurrency) }}
                </td>
              </tr>
              <tr data-row="difference">
                <th scope="row">{{ t('vatReturn.col.difference') }}</th>
                <td class="num" data-test="tie-difference">
                  {{ amt(ret.ledger.outputVat.difference, ledgerCurrency) }}
                </td>
                <td class="num" data-test="tie-difference">
                  {{ amt(ret.ledger.inputVat.difference, ledgerCurrency) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <!-- The accounts an owner's note on imports leaves out. -->
        <p
          v-if="hasOwnerMenu() && ret.notFilled.some((n) => n.ids[0] === '23a')"
          class="text-sm"
          data-test="vat-return-imports"
        >
          {{ t('vatReturn.notFilled.23a') }}
        </p>
        <p class="text-sm text-text-muted" data-test="vat-return-accounts">
          {{
            [
              ret.ledger.outputVat.account,
              ...(ret.ledger.outputVat.otherAccounts ?? []),
              ret.ledger.inputVat.account,
              ...(ret.ledger.inputVat.otherAccounts ?? []),
            ].join(' · ')
          }}
        </p>
        <div v-if="ret.ledger.differences.length" class="space-y-1">
          <h3 class="font-semibold">{{ t('vatReturn.differencesTitle') }}</h3>
          <ul
            class="list-disc space-y-1 pl-5 text-sm"
            data-test="vat-return-differences"
          >
            <li
              v-for="d in ret.ledger.differences"
              :key="`${d.schemaName}/${d.name}`"
            >
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: d.schemaName, name: d.name },
                }"
                class="link wrap-anywhere"
                data-test="vat-return-entry"
                >{{ d.name }}</router-link
              >{{ ' ' }}–
              {{
                t('vatReturn.difference', {
                  output: amt(d.outputVat, ledgerCurrency),
                  input: amt(d.inputVat, ledgerCurrency),
                })
              }}
              <!-- issue 128 (task fc1): VAT withheld on a supplier's payable:
                   maybe a foreign contractor's, chosen above. -->
              <template v-if="fctSection">
                <a
                  v-for="party in withheldParties(d)"
                  :key="party"
                  href="#fct-contractors"
                  class="link vat-return-no-print ml-1"
                  data-test="vat-return-choose-contractor"
                  @click.prevent="emit('choose-contractor', party)"
                  >{{ t('fct.chooseAbove', { party }) }}</a
                >
              </template>
            </li>
          </ul>
        </div>
        <div v-if="ret.ledger.fct?.entries.length" class="space-y-1">
          <h3 class="font-semibold">{{ t('fct.tieEntries') }}</h3>
          <ul
            class="list-disc space-y-1 pl-5 text-sm"
            data-test="vat-return-fct-entries"
          >
            <li
              v-for="d in ret.ledger.fct.entries"
              :key="`${d.schemaName}/${d.name}`"
            >
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: d.schemaName, name: d.name },
                }"
                class="link wrap-anywhere"
                data-test="vat-return-entry"
                >{{ d.name }}</router-link
              >{{ ' ' }}–
              {{
                t('fct.tieEntry', {
                  parties: d.parties.join(', '),
                  vat: amt(d.vatWithheld, ledgerCurrency),
                })
              }}
            </li>
          </ul>
        </div>
        <div v-if="ret.ledger.settlementsLeftOut.length" class="space-y-1">
          <h3 class="font-semibold">{{ t('vatReturn.settlementsTitle') }}</h3>
          <ul
            class="list-disc space-y-1 pl-5 text-sm"
            data-test="vat-return-settlements"
          >
            <li
              v-for="d in ret.ledger.settlementsLeftOut"
              :key="`${d.schemaName}/${d.name}`"
            >
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: d.schemaName, name: d.name },
                }"
                class="link wrap-anywhere"
                data-test="vat-return-entry"
                >{{ d.name }}</router-link
              >{{ ' ' }}–
              {{
                d.kind === 'offset'
                  ? t('vatReturn.settlement.offset')
                  : t('vatReturn.settlement.payment')
              }}
            </li>
          </ul>
        </div>
      </component>
    </section>

    <section
      v-if="ret.issues.length"
      class="space-y-1"
      data-test="vat-return-issues"
    >
      <h2 class="text-lg font-semibold">{{ t('vatReturn.issuesTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li
          v-for="(i, n) in ret.issues"
          :key="`${i.code} ${n}`"
          :data-code="i.code"
        >
          <VatUnclearNotice
            v-if="unclearMonths(i)"
            :issue="i"
            :several="unclear > 1"
          />
          <template v-else>
            <span
              v-for="(line, k) in issueWords(i).split('\n')"
              :key="k"
              :class="k ? 'mt-1 block' : ''"
              data-test="vat-return-issue-line"
              >{{ line }}</span
            >
          </template>
          <span
            v-if="documentsOf(i).length"
            class="mt-1 flex flex-wrap gap-x-3 gap-y-1"
            data-test="vat-return-issue-invoices"
          >
            <router-link
              v-for="d in documentsOf(i)"
              :key="d.name"
              :to="{ name: 'document', params: d }"
              class="link wrap-anywhere"
              >{{ d.name }}</router-link
            >
          </span>
          <router-link
            v-if="i.code === 'FILED_WITH_OLDER_22' && i.period"
            :to="{ name: 'vat-return', query: { period: i.period } }"
            class="link mt-1 block"
            data-test="vat-return-issue-open"
            >{{
              t('vatReturn.issue.openReturn', {
                period: periodName(i.period, session.lang, t),
              })
            }}</router-link
          >
          <!-- Issue 298: the lines as earlier versions showed them, and now. -->
          <table
            v-if="i.earlier"
            class="tbl tbl-statement mt-2"
            data-test="vat-return-issue-earlier"
          >
            <thead>
              <tr>
                <th scope="col">{{ t('vatReturn.col.indicator') }}</th>
                <th scope="col" class="num">
                  {{ t('vatReturn.changes.before') }}
                </th>
                <th scope="col" class="num">
                  {{ t('vatReturn.changes.now') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in i.earlier.lines" :key="l.id" :data-line="l.id">
                <th scope="row" class="vat-return-id">[{{ l.id }}]</th>
                <td class="num">{{ amt(l.before, ret.currency) }}</td>
                <td class="num">{{ amt(l.now, ret.currency) }}</td>
              </tr>
            </tbody>
          </table>
        </li>
      </ul>
    </section>
  </div>
</template>

<style>
/* The form's numbers as printed ([32a], not the table's capitals). */
.vat-return-sheet th.vat-return-id {
  text-transform: none;
}
.vat-return-print-only {
  display: none;
}
/* Print: the browser's, the form alone (the preview sentence, the period,
   the lines in the form's order, the notes and the tie), without the app
   around it or the page's controls. */
@media print {
  body.vat-return-printing * {
    visibility: hidden;
  }
  body.vat-return-printing .vat-return-sheet,
  body.vat-return-printing .vat-return-sheet * {
    visibility: visible;
  }
  body.vat-return-printing .vat-return-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.vat-return-printing .vat-return-print-only {
    display: block;
  }
  body.vat-return-printing .vat-return-no-print {
    display: none;
  }
  body.vat-return-printing .vat-return-sheet tr {
    break-inside: avoid;
  }
}
</style>
