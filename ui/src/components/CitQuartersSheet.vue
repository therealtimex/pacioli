<script setup lang="ts">
/**
 * issue 109 part 2 (ui r143): Vietnam's provisional CIT by quarter, as the
 * view gives it (see pages/CitQuarters.vue): each quarter's last day to pay (no
 * date, nothing said to be on time), what each quarter set aside on 3334
 * and what was paid for it, the year against its estimate and the 80% the
 * four quarters must reach, with the caveat on an earlier
 * year's tax booked in Q1 when it isn't stated, the tie to 3334 with each
 * entry named, and what to look at. On paper (the page's Print) the
 * preview sentence heads it.
 */
import { computed } from 'vue';
import CitFirstYearsNotice from './CitFirstYearsNotice.vue';
import CitLedgerCheck from './CitLedgerCheck.vue';
import CitRowNotes from './CitRowNotes.vue';
import LinkedText from './LinkedText.vue';
import CitRateSources from './CitRateSources.vue';
import { session, t } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { provisionalShortWords } from '../lib/taxDue';
import { accountCode } from '../lib/vatReturn';
import {
  cameBackWords,
  exemptionIssueWords,
  paymentIssueWords,
  percentOf,
} from '../lib/citQuarters';
import type { CitQuarters } from '../lib/citQuarters';
import { formatAmount } from '../lib/money';
import type { TaxLedgerRow } from '../lib/pitReturn';
import WholeText from './WholeText.vue';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';

const focusSection = (id: string) => document.getElementById(id)?.focus();
const props = defineProps<{
  cit: CitQuarters;
  /** issue 128: the page shows its payments section (for the issue's link). */
  fctSection?: boolean;
  /** The company's today; given only by the gallery and tests. */
  asOf?: string;
}>();
const now = computed(() => props.asOf ?? today());
/** issue 128 (task fc1): the issue's link: the page focuses the section. */
const emit = defineEmits<{ (e: 'choose-payments'): void }>();

const money = (v: string | null | undefined) =>
  v === null || v === undefined ? '' : amt(v, props.cit.currency);
/**
 * ui r144 (Product/UX r143 S4-3): a share worked out from the amounts,
 * rounded (the view's percent is cut), in the reader's marks ("69,17%").
 */
const percent = (part: string, whole: string | null) => {
  const v = percentOf(part, whole);
  if (v === null) return '';
  const decimals = v.includes('.') ? v.split('.')[1].length : 0;
  return t('citQuarters.percent', {
    percent: formatAmount(v, decimals, session.lang),
  });
};
const isZero = (v: string) => Number(v) === 0;
const y = computed(() => props.cit.yearTotals);
/**
 * agent r186: the estimate is optional. With neither it nor the finalised
 * tax, the 80% isn't measured: the sheet says so in place of the share.
 */
const share = computed(() => y.value.requiredShare);
/** What the provisional payments are measured against. */
const measuredAgainst = computed(() =>
  share.value?.of === 'annualFinalised'
    ? y.value.annualFinalised
    : y.value.annualEstimate
);
/** "80% of the estimate" or "of the finalised tax". */
const shareOf = computed(() =>
  share.value
    ? t(
        share.value.of === 'annualFinalised'
          ? 'citQuarters.shareOfFinalised'
          : 'citQuarters.shareOfEstimate',
        {
          percent: share.value.percent,
          amount: money(share.value.amount),
        }
      )
    : ''
);
/**
 * ui r144 (Product/UX r143 S4-4): the caveat that Q1 may hold an earlier
 * year's tax, said once (not again under To look at), and only when Q1
 * set something aside: with nothing there, there's nothing to leave out.
 */
const q1SetAside = computed(() => {
  const v = props.cit.quarters[0]?.setAside ?? '0';
  return /[1-9]/.test(v) && !v.trim().startsWith('-');
});
const shownIssues = computed(() =>
  props.cit.issues.filter(
    (i) =>
      ![
        'CIT_Q1_MAY_INCLUDE_PRIOR_YEAR',
        'VND_RATE_CHANGED',
        'CIT_EXCHANGE_LEFT_OUT',
        'CIT_FIRST_THREE_YEARS',
      ].includes(i.code)
  )
);
const firstYears = computed(() =>
  props.cit.issues.find((i) => i.code === 'CIT_FIRST_THREE_YEARS')
);
/** An issue in the session's words (the server's, if new). */
function issueWords(i: CitQuarters['issues'][number]) {
  if (i.code === 'FCT_SAVED_PAYMENT_GONE')
    return t('fct.issue.paymentGone', {
      names: (i.payments ?? []).join(', '),
      account: accountCode(i.account ?? props.cit.ledger.account),
    });
  if (i.code === 'CIT_EXEMPTION_SOURCE_INCOMPLETE')
    return t('citVnd.priorIncomplete');
  if (i.code === 'CIT_PROVISIONAL_SHORT')
    return provisionalShortWords(i, now.value, t, day, money);
  const exempt = exemptionIssueWords(
    i.code,
    props.cit.year,
    props.cit.exemption,
    t,
    money
  );
  if (exempt) return exempt;
  const payment = paymentIssueWords(i, t, money);
  if (payment) return payment;
  const key = `citQuarters.issue.${i.code}`;
  const w = t(key);
  return w === key ? i.message : w;
}
/** "Pay by …", or after the holidays of 30 April and 1 May. */
const payBy = (q: CitQuarters['quarters'][number]) =>
  q.onHoliday
    ? t('citQuarters.payHoliday', { year: String(q.dueOn).slice(0, 4) })
    : t('citQuarters.payBy', { date: day(q.dueOn) });
/** What a payment settles: "Q1 1,000,000; Q2 500,000". */
function settles(d: TaxLedgerRow) {
  return Object.entries(d.settles ?? {})
    .map(([k, v]) => `${t(`citQuarters.settles.${k}`)} ${money(v)}`)
    .join('; ');
}
/** The entry that brought money back, linked in its sentence. */
const entryOf = (x: { name: string }) => [
  { schemaName: 'JournalEntry', name: x.name },
];
function figureWords(
  kind: 'entries' | 'payments' | 'differences',
  d: TaxLedgerRow
) {
  const amount = money(d.amount);
  const date = day(d.date);
  if (kind === 'payments')
    return t(
      d.afterYearEnd
        ? 'citQuarters.ledger.paidAfter'
        : 'citQuarters.ledger.paid',
      { date, amount, settles: settles(d) }
    );
  if (kind === 'differences')
    return t('citQuarters.ledger.difference', { date, amount });
  return t(
    d.kind === 'reduced'
      ? 'citQuarters.ledger.reduced'
      : 'citQuarters.ledger.setAside',
    { date, amount, quarter: d.quarter ?? '' }
  );
}
const lists = computed(() =>
  (
    [
      ['entries', 'citQuarters.ledger.entriesTitle'],
      ['payments', 'citQuarters.ledger.paymentsTitle'],
      ['differences', 'citQuarters.ledger.differencesTitle'],
    ] as const
  )
    .map(([k, title]) => ({ k, title, rows: props.cit.ledger[k] }))
    .filter((x) => x.rows.length)
);
</script>

<template>
  <div class="cit-quarters-sheet space-y-4" data-test="cit-quarters-sheet">
    <header class="space-y-1">
      <p class="font-semibold" data-test="cit-quarters-year">
        {{ t('citQuarters.heading', { year: cit.year }) }}
      </p>
      <p class="text-sm text-text-muted">
        {{ t('citQuarters.what', { currency: cit.currency }) }}
      </p>
      <p
        v-if="cit.vndFrom"
        class="text-sm text-text-muted"
        data-test="cit-vnd-units"
      >
        {{ t('citVnd.units', { currency: cit.ledger?.currency ?? 'USD' }) }}
        {{
          t('citVnd.counts', {
            entered: cit.vndFrom.asEntered,
            converted: cit.vndFrom.converted,
          })
        }}
        <a
          href="#cit-rate-heading"
          class="link"
          @click.prevent="focusSection('cit-rate-heading')"
          >{{ t('citVnd.sources') }}</a
        >
      </p>
      <p class="tax-print-only text-sm">{{ t('vatReturn.preview') }}</p>
    </header>
    <CitFirstYearsNotice
      v-if="firstYears?.registeredFrom"
      :year="cit.year"
      :registered-from="firstYears.registeredFrom"
    />

    <Card
      as="div"
      class="overflow-x-auto"
      tabindex="0"
      role="region"
      :aria-label="t('statement.frame', { title: t('citQuarters.title') })"
    >
      <!-- A card for each quarter below 640 px: every amount in the screen. -->
      <table
        class="tbl tbl-statement tbl-cards-wide"
        role="table"
        data-test="cit-quarters-table"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">
              {{ t('citQuarters.col.quarter') }}
            </th>
            <th role="columnheader" scope="col" class="num">
              {{ t('citQuarters.col.setAside') }}
            </th>
            <th role="columnheader" scope="col" class="num">
              {{ t('citQuarters.col.paid') }}
            </th>
            <th role="columnheader" scope="col" class="num">
              {{ t('citQuarters.col.unpaid') }}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            role="row"
            v-for="q in cit.quarters"
            :key="q.quarter"
            :data-quarter="q.quarter"
          >
            <th
              role="rowheader"
              scope="row"
              class="th-row block text-left sm:table-cell"
            >
              <span class="font-semibold">{{ q.quarter }}</span>
              <span class="block text-xs text-text-muted"
                ><span class="whitespace-nowrap">{{ day(q.fromDate) }} –</span
                >{{ ' '
                }}<span class="whitespace-nowrap">{{
                  day(q.toDate)
                }}</span></span
              >
              <span
                v-if="q.dueOn"
                class="block text-xs"
                data-test="cit-quarters-due"
                ><WholeText :text="payBy(q)"
              /></span>
            </th>
            <td
              role="cell"
              class="num"
              :data-label="t('citQuarters.col.setAside')"
            >
              {{ money(q.setAside) }}
              <span
                v-if="q.ofWhichPriorYear !== undefined"
                class="block text-xs text-text-muted"
                data-test="cit-quarters-prior-of"
                >{{
                  t('citQuarters.ofWhichPriorYear', {
                    amount: money(q.ofWhichPriorYear),
                  })
                }}</span
              >
            </td>
            <td role="cell" class="num" :data-label="t('citQuarters.col.paid')">
              {{ money(q.paid) }}
              <span
                v-if="!isZero(q.paidAfterYearEnd)"
                class="block text-xs text-text-muted"
                data-test="cit-quarters-after"
                >{{
                  t('citQuarters.ofWhichAfter', {
                    amount: money(q.paidAfterYearEnd),
                  })
                }}</span
              >
            </td>
            <td
              role="cell"
              class="num"
              :data-label="t('citQuarters.col.unpaid')"
            >
              {{ money(q.unpaid) }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
    <p
      v-if="!isZero(cit.openingOwed.amount)"
      class="text-sm"
      data-test="cit-quarters-opening"
    >
      {{
        t('citQuarters.opening', {
          amount: money(cit.openingOwed.amount),
          paid: money(cit.openingOwed.paid),
        })
      }}
    </p>
    <ul
      v-if="cit.openingOwed.takenBack?.length || cit.openingOwed.reopened"
      class="list-disc space-y-1 pl-5 text-sm"
      data-test="cit-quarters-opening-back"
    >
      <li v-for="x in cit.openingOwed.takenBack ?? []" :key="x.name">
        <LinkedText
          :text="cameBackWords(x, t, money, day)"
          :documents="entryOf(x)"
        />
      </li>
      <li v-for="x in cit.openingOwed.reopened ?? []" :key="`again ${x.name}`">
        <LinkedText
          :text="
            t('citQuarters.reopened', {
              amount: money(x.amount),
              date: day(x.date),
              name: x.name,
            })
          "
          :documents="entryOf(x)"
        />
      </li>
      <li v-if="cit.openingOwed.reopened">
        {{
          t('citQuarters.earlierUnpaid', {
            amount: money(cit.openingOwed.unpaid ?? '0'),
          })
        }}
      </li>
    </ul>
    <p v-if="cit.priorYearInQ1" class="text-sm" data-test="cit-quarters-prior">
      {{
        t('citQuarters.priorYear', {
          amount: money(cit.priorYearInQ1.amount),
          paid: money(cit.priorYearInQ1.paid),
          unpaid: money(cit.priorYearInQ1.unpaid),
        })
      }}
    </p>
    <div
      class="space-y-1 text-sm text-text-muted"
      data-test="cit-quarters-deadline"
    >
      <p>{{ t('taxDue.note') }}</p>
      <p v-if="cit.quarters.some((q) => !q.dueOn)">
        {{ t('citQuarters.deadline') }}
      </p>
    </div>
    <p class="text-sm text-text-muted">{{ t('citQuarters.perQuarter') }}</p>

    <section class="space-y-2" data-test="cit-quarters-year-totals">
      <h2 class="text-lg font-semibold">{{ t('citQuarters.yearTitle') }}</h2>
      <Card
        as="div"
        class="overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="
          t('statement.frame', { title: t('citQuarters.yearTitle') })
        "
      >
        <table class="tbl tbl-statement">
          <tbody>
            <tr
              v-if="y.annualEstimate !== null"
              data-test="cit-quarters-estimate"
            >
              <th scope="row" class="th-row">
                {{ t('citQuarters.estimate') }}
              </th>
              <td class="num">{{ money(y.annualEstimate) }}</td>
            </tr>
            <tr v-if="y.annualFinalised !== null">
              <th scope="row" class="th-row">
                {{ t('citQuarters.finalised') }}
              </th>
              <td class="num">{{ money(y.annualFinalised) }}</td>
            </tr>
            <tr>
              <th scope="row" class="th-row">
                {{ t('citQuarters.setAside') }}
                <span
                  v-if="y.setAsidePercentOfEstimate !== null"
                  class="block text-xs text-text-muted"
                  >{{
                    t(
                      share?.of === 'annualFinalised'
                        ? 'citQuarters.ofFinalised'
                        : 'citQuarters.ofEstimate',
                      { percent: percent(y.setAside, measuredAgainst) }
                    )
                  }}</span
                >
              </th>
              <td class="num">{{ money(y.setAside) }}</td>
            </tr>
            <tr>
              <th scope="row" class="th-row">
                {{ t('citQuarters.paid') }}
                <span
                  v-if="y.provisionalPaidPercent !== null"
                  class="block text-xs text-text-muted"
                  >{{
                    t(
                      share?.of === 'annualFinalised'
                        ? 'citQuarters.ofFinalised'
                        : 'citQuarters.ofEstimate',
                      { percent: percent(y.provisionalPaid, measuredAgainst) }
                    )
                  }}</span
                >
                <span
                  v-if="!isZero(y.paidAfterYearEnd)"
                  class="block text-xs text-text-muted"
                  >{{
                    t('citQuarters.ofWhichAfter', {
                      amount: money(y.paidAfterYearEnd),
                    })
                  }}</span
                >
              </th>
              <td class="num">{{ money(y.provisionalPaid) }}</td>
            </tr>
            <tr v-if="!isZero(y.paidAhead)">
              <th scope="row" class="th-row">
                {{ t('citQuarters.ahead') }}
              </th>
              <td class="num">{{ money(y.paidAhead) }}</td>
            </tr>
            <tr v-if="!share" data-test="cit-quarters-not-measured">
              <td colspan="2">{{ t('citQuarters.notMeasured') }}</td>
            </tr>
            <tr v-else data-test="cit-quarters-share">
              <th scope="row" class="th-row">
                {{ shareOf }}
                <span class="block text-xs text-text-muted"
                  ><WholeText
                    :text="
                      t('citQuarters.payBy', { date: day(cit.deadline.date) })
                    "
                /></span>
              </th>
              <td class="num">
                <Badge
                  :variant="y.meetsShare ? 'success' : 'warning'"
                  data-test="cit-quarters-meets"
                  >{{
                    y.meetsShare
                      ? t('citQuarters.meets')
                      : now > cit.deadline.date && isZero(y.stillShort ?? '1')
                      ? t('citQuarters.reachedLate')
                      : t('citQuarters.short')
                  }}</Badge
                >
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <p class="text-sm text-text-muted">{{ t('citQuarters.shareWhy') }}</p>
      <p
        v-if="!cit.priorYearInQ1 && q1SetAside"
        class="text-sm"
        data-test="cit-quarters-caveat"
      >
        {{ t('citQuarters.priorYearCaveat') }}
      </p>
    </section>

    <CitLedgerCheck
      v-if="cit.vndFrom || cit.ledger.fctWithheld !== undefined"
      :ledger="cit.ledger"
      :currency="cit.ledger.currency ?? cit.currency"
      :choose="fctSection ? 'here' : undefined"
      @choose-payments="emit('choose-payments')"
    />
    <section v-else class="space-y-2" data-test="cit-quarters-ledger">
      <h2 class="text-lg font-semibold">
        {{
          t('citQuarters.ledgerTitle', {
            account: accountCode(cit.ledger.account),
          })
        }}
      </h2>
      <p class="flex flex-wrap items-center gap-2 text-sm">
        <Badge
          :variant="cit.ledger.ties ? 'success' : 'warning'"
          data-test="cit-quarters-ties"
          >{{
            cit.ledger.ties ? t('vatReturn.ties') : t('vatReturn.differs')
          }}</Badge
        >
        <span data-test="cit-quarters-check">{{
          t('citQuarters.ledgerCheck', {
            opening: money(cit.ledger.opening),
            setAside: money(cit.ledger.setAside),
            paid: money(cit.ledger.paidInYear),
            closing: money(cit.ledger.closing),
          })
        }}</span>
      </p>
      <div
        v-for="l in lists"
        :key="l.k"
        class="space-y-1"
        :data-test="`cit-quarters-${l.k}`"
      >
        <h3 class="font-semibold">{{ t(l.title) }}</h3>
        <ul class="list-disc space-y-1 pl-5 text-sm">
          <li v-for="d in l.rows" :key="`${d.schemaName}/${d.name}`">
            <router-link
              :to="{
                name: 'document',
                params: { schemaName: d.schemaName, name: d.name },
              }"
              class="link wrap-anywhere"
              data-test="cit-quarters-entry"
              >{{ d.name }}</router-link
            >{{ ' ' }}– {{ figureWords(l.k, d)
            }}<CitRowNotes
              :row="d"
              :money="money"
              :choose="fctSection ? 'here' : undefined"
              @choose-payments="emit('choose-payments')"
            />
          </li>
        </ul>
      </div>
    </section>

    <!-- issue 128 (task fc1): the page's payments of foreign contractors'
         CIT, right after the ledger check (Product/UX fc1 B1). -->
    <slot name="after-ledger" />

    <CitRateSources v-if="cit.vndFrom" :source="cit.vndFrom" />

    <p class="text-sm" data-test="cit-quarters-finalisation">
      {{ t('citQuarters.finalisation') }}
      <router-link
        :to="{ path: '/cit-return', query: { year: String(cit.year) } }"
        class="link"
        data-test="cit-quarters-return-link"
        >{{ t('nav.reports') }} → {{ t('nav.citReturn') }}</router-link
      >
    </p>

    <section
      v-if="shownIssues.length"
      class="space-y-1"
      data-test="cit-quarters-issues"
    >
      <h2 class="text-lg font-semibold">{{ t('vatReturn.issuesTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="i in shownIssues" :key="i.code" :data-code="i.code">
          <WholeText :text="issueWords(i)" />{{ ' ' }}
          <!-- issue 128 (task fc1, Product/UX S3-2): to the section. -->
          <a
            v-if="
              ['CIT_FCT_PAYMENTS_UNSTATED', 'FCT_SAVED_PAYMENT_GONE'].includes(
                i.code
              ) && fctSection
            "
            href="#fct-payments"
            class="link cit-quarters-no-print"
            data-test="cit-quarters-choose-payments"
            @click.prevent="emit('choose-payments')"
            >{{ t('fct.choosePayments') }}</a
          >
          <span
            v-if="i.entries?.length"
            class="mt-1 flex flex-wrap gap-x-3 gap-y-1"
          >
            <router-link
              v-for="e in i.entries"
              :key="e"
              :to="{
                name: 'document',
                params: { schemaName: 'JournalEntry', name: e },
              }"
              class="link wrap-anywhere"
              >{{ e }}</router-link
            >
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style>
.cit-quarters-sheet .tax-print-only {
  display: none;
}
/* Print: the browser's, the quarters alone, headed by the preview sentence
   (as the VAT return's). */
@media print {
  body.cit-quarters-printing * {
    visibility: hidden;
  }
  body.cit-quarters-printing .cit-quarters-sheet,
  body.cit-quarters-printing .cit-quarters-sheet * {
    visibility: visible;
  }
  body.cit-quarters-printing .cit-quarters-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.cit-quarters-printing .cit-quarters-sheet .tax-print-only {
    display: block;
  }
  /* issue 128 (task fc1): the owner's section and its links stay off paper. */
  body.cit-quarters-printing .cit-quarters-sheet .fct-payments,
  body.cit-quarters-printing .cit-quarters-sheet .cit-quarters-no-print {
    display: none;
  }
  body.cit-quarters-printing .cit-quarters-sheet tr {
    break-inside: avoid;
  }
}
</style>
