<script setup lang="ts">
/**
 * issue 109 part 3 (ui r144): the 03/TNDN return as get_cit_return gives
 * it: the indicators the books fill, with their Vietnamese labels (and the
 * session's words beside them outside Vietnamese), where each comes from,
 * the non-deductible accounts in [B4] and the payments in [G2]; what is
 * left to pay; the lines and appendices the books don't fill, grouped by
 * why; the 80% paid during the year; what to look at. Read-only.
 */
import { computed } from 'vue';
import CitFirstYearsNotice from './CitFirstYearsNotice.vue';
import CitLedgerCheck from './CitLedgerCheck.vue';
import LinkedText from './LinkedText.vue';
import CitRateSources from './CitRateSources.vue';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { markLink } from '../lib/relatedParties';
import { relatedYearLink } from '../lib/relatedYear';
import { amt, day, today } from '../lib/format';
import { formatAmount } from '../lib/money';
import { wordsIn } from '../lib/household';
import type { Words3 } from '../lib/household';
import { hasNotByBank } from '../lib/notByBank';
import { provisionalShortWords } from '../lib/taxDue';
import { RouterLink } from 'vue-router';
import {
  cameBackWords,
  exemptionIssueWords,
  paymentIssueWords,
} from '../lib/citQuarters';
import type { LateBill, WrongAmountList } from '../lib/view';
import { referenceLink } from '../lib/views';
import {
  aroundList,
  appendixCode,
  incomeStatementOf,
  profitLineOf,
  rateIssueWords,
  interestCapView,
  LIST_MARK,
  notFilledGroups,
  type CitReturn,
  type CitReturnIndicator,
  type CitReturnIssue,
} from '../lib/citReturn';
import CitExchangeOmission from './CitExchangeOmission.vue';
import LateBillsNotice from './LateBillsNotice.vue';
import NotByBankNotice from './NotByBankNotice.vue';
import WrongAmountsNotice from './WrongAmountsNotice.vue';
import WholeText from './WholeText.vue';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import TaxDueLine from './TaxDueLine.vue';
import { accountCode } from '../lib/vatReturn';

const focusSection = (id: string) => document.getElementById(id)?.focus();
const props = defineProps<{ ret: CitReturn; comparison?: boolean }>();

const money = (v: string | null | undefined) =>
  amt(v ?? '0', props.ret.currency);
const percent = (v: number) =>
  t('citQuarters.percent', {
    percent: formatAmount(
      String(v),
      String(v).includes('.') ? String(v).split('.')[1].length : 0,
      session.lang
    ),
  });
/** Issue 293: paid in cash this year and the year before, beside [B4]. */
const cashViews = computed(() => {
  const b4 = props.ret.indicators.find((i) => i.id === 'B4');
  return [b4?.notByBank, b4?.notByBankYearBefore].flatMap((v) => v ?? []);
});
const cashFound = computed(() => cashViews.value.filter(hasNotByBank));
function toCash() {
  const heading = document.querySelector<HTMLElement>(
    '[data-test="not-by-bank-heading"]'
  );
  heading?.closest('.ui-notice')?.scrollIntoView({ block: 'start' });
  heading?.focus({ preventScroll: true });
}
/** C7a and C8a are percents; every other indicator an amount. */
function shown(i: CitReturnIndicator) {
  if (i.value === null) return '—';
  if (typeof i.value === 'number') return percent(i.value);
  return money(i.value);
}
const translated = (id: string) => {
  if (session.lang === 'vi') return '';
  const key = `citReturn.line.${id}`;
  const w = t(key);
  return w === key ? '' : w;
};
/**
 * ui r148 (issue 110): the company's own income statement and its profit
 * line, B02-DN on Circular 99, B02-DNN on Circular 133, B02-DNSN for a
 * micro-enterprise (issue 116).
 */
const incomeStatement = computed(() =>
  incomeStatementOf(props.ret, session.companyView?.organizationType)
);
/** Where a line comes from, said under it ('' for the plain books). */
function fromWords(i: CitReturnIndicator) {
  if (i.id === 'A1')
    return t('citReturn.from.A1', {
      form: incomeStatement.value,
      line: profitLineOf(props.ret, incomeStatement.value),
    });
  if (i.id === 'G1') return t('citReturn.from.G1');
  return '';
}
const ids = (list: readonly string[]) => list.map((x) => `[${x}]`).join(' ');
const notOver = computed(() => props.ret.period.to >= today());
const groups = computed(() => notFilledGroups(props.ret.notFilled));
function groupWords(g: { group: string | null; why: string }) {
  return g.group ? t(`citReturn.why.${g.group}`) : g.why;
}
function appendixWords(form: string) {
  const code = appendixCode(form);
  const key = `citReturn.appendix.${code ?? ''}`;
  const w = code ? t(key) : key;
  return w === key ? form : w;
}
const resultWords = computed(() =>
  t(`citReturn.result.${props.ret.result.kind}`, {
    year: props.ret.year,
    amount: money(props.ret.result.amount),
  })
);
/** The 80% check against [E], as the quarters say it. */
function provisionalWords(i: CitReturnIssue) {
  if (i.code === 'CIT_PROVISIONAL_SHORT')
    return provisionalShortWords(i, today(), t, day, money);
  return i.message;
}
/**
 * What to look at, in the session's words. The loss is said above, with
 * the result (not again here).
 */
/** A question, so above the figures and not in the list of issues. */
const firstYears = computed(
  () =>
    props.ret.issues.find((i) => i.code === 'CIT_FIRST_THREE_YEARS') as
      | { registeredFrom?: number }
      | undefined
);
const issues = computed(() =>
  props.ret.issues.filter((i) =>
    !['CIT_LOSS_YEAR', 'CIT_EXCHANGE_LEFT_OUT', 'VND_RATE_CHANGED', 'LATE_BILL_OTHER_YEAR', 'WRONG_AMOUNTS_ON_GOODS', 'CIT_EARLIER_LOSSES', 'CIT_FIRST_THREE_YEARS', 'CIT_EARLIER_LOSSES_NOT_TAKEN'].includes(i.code) &&
    (!props.comparison || !['CIT_PROVISIONAL_SHORT', 'CIT_PAID_AFTER_FILING_DEADLINE'].includes(i.code))
  )
);
/** Issue 277: losses of earlier years in the books, said with the result. */
const earlierLosses = computed(() => {
  const i = props.ret.issues.find((x) => x.code === 'CIT_EARLIER_LOSSES') as
    | { words?: Words3; rules?: Words3[] }
    | undefined;
  return i?.words
    ? [i.words, ...(i.rules ?? [])].map((w) => wordsIn(w, session.lang))
    : [];
});
/** Issue 277: beside this year's loss, when the year may be exempt. */
const lossRules = computed(() => {
  const i = props.ret.issues.find((x) => x.code === 'CIT_LOSS_YEAR') as
    | { rules?: Words3[] }
    | undefined;
  return (i?.rules ?? []).map((w) => wordsIn(w, session.lang)).join(' ');
});
/** Issue 301: bills with a part in another year's costs, said above. */
const lateBills = computed(
  () =>
    (props.ret.issues.find((i) => i.code === 'LATE_BILL_OTHER_YEAR')?.bills ??
      []) as LateBill[]
);
/** Receipts with a bill's part in the wrong place, said above too. */
const wrongAmounts = computed(
  () =>
    props.ret.issues.find((i) => i.code === 'WRONG_AMOUNTS_ON_GOODS') as
      | (CitReturnIssue & WrongAmountList)
      | undefined
);
function issueWords(i: CitReturnIssue) {
  if (i.code === 'FCT_SAVED_PAYMENT_GONE')
    return t('fct.issue.paymentGone', {
      names: ((i.payments as string[] | undefined) ?? []).join(', '),
      // Task w1215b (fc1 FU 8): the CIT account get_cit_quarters names.
      account: typeof i.account === 'string' ? accountCode(i.account) : '3334',
    });
  if (i.code === 'CIT_EXEMPTION_SOURCE_INCOMPLETE') return t('citVnd.priorIncomplete');
  if (i.code === 'CIT_RATE_CHECK')
    return rateIssueWords(i, props.ret.year, t, money);
  if (i.code === 'CIT_RATE_RELATED_COMPANY')
    return t('citReturn.issue.rate.related', { year: props.ret.year });
  if (i.code === 'CIT_RATE_COOPERATIVE')
    return t('citReturn.issue.rate.cooperative');
  if (i.code === 'CIT_PAID_AFTER_FILING_DEADLINE')
    return t('citReturn.issue.paidLate', {
      year: props.ret.year,
      date: day(`${props.ret.year + 1}-03-31`),
    });
  if (i.code === 'CIT_BACK_AFTER_FILING_DEADLINE')
    return t('citReturn.issue.backLate', {
      date: day(`${props.ret.year + 1}-03-31`),
    });
  const exempt = exemptionIssueWords(
    i.code,
    props.ret.year,
    props.ret.exemption,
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
/**
 * ui r188 (issue 111 P3, core2 r184): the interest cap, for a company with
 * related parties; the view's English never shown (Product/UX
 * words-core2-r184, words-interestcap).
 */
const cap = computed(() =>
  props.ret.interestCap ? interestCapView(props.ret.interestCap) : null
);
const capRowLabel = (r: { key: string | null; label: string }) =>
  r.key ? t(r.key) : r.label;
/**
 * Task pw1 (fx111 Product/UX S4-1): the left-out note names each entry,
 * linked to its page: "(2 entries: JV-1006, JV-1008)".
 */
const exchangeNote = computed(() => {
  if (!cap.value?.exchangeEntries) return null;
  const n = cap.value.exchangeEntries;
  const around = aroundList(
    tn('citReturn.cap.exchangeLeftOut', n, { list: LIST_MARK })
  );
  return around
    ? { before: around[0], after: around[1] }
    : {
        before: tn('citReturn.cap.exchangeLeftOut', n, {
          list: cap.value.exchangeEntryNames.join(', '),
        }),
        after: null,
      };
});
const entryLink = (name: string) => referenceLink('JournalEntry', name);
</script>

<template>
  <div
    class="cit-return-sheet space-y-4"
    :class="comparison ? 'rounded-lg border-2 border-border p-4' : ''"
    :data-test="comparison ? 'cit-return-comparison-frame' : 'cit-return-sheet'"
  >
    <div
      v-if="comparison"
      class="space-y-1"
      data-test="cit-return-comparison-heading"
    >
      <h2 class="text-lg font-semibold">
        {{ t('coopRevenue.profitSheetTitle') }}
      </h2>
      <p class="text-sm">{{ t('coopRevenue.profitSheetHelp') }}</p>
    </div>
    <header class="space-y-1">
      <p class="font-semibold" data-test="cit-return-form">
        <span lang="vi">{{ ret.form }} · {{ ret.year }}</span>
      </p>
      <p class="text-sm text-text-muted">
        {{
          t('citReturn.period', {
            from: day(ret.period.from),
            to: day(ret.period.to),
            currency: ret.currency,
          })
        }}
      </p>
      <p
        v-if="ret.vndFrom"
        class="text-sm text-text-muted"
        data-test="cit-vnd-units"
      >
        {{ t('citVnd.units', { currency: ret.ledger?.currency ?? 'USD' }) }}
        {{
          t('citVnd.counts', {
            entered: ret.vndFrom.asEntered,
            converted: ret.vndFrom.converted,
          })
        }}
        <a
          href="#cit-rate-heading"
          class="link"
          @click.prevent="focusSection('cit-rate-heading')"
          >{{ t('citVnd.sources') }}</a
        >
      </p>
      <TaxDueLine
        v-if="ret.deadline && !comparison"
        :deadline="ret.deadline"
        :today="today()"
      />
      <p v-if="notOver" class="text-sm" data-test="cit-return-not-over">
        {{ t('citReturn.notOver') }}
      </p>
      <p class="tax-print-only text-sm">{{ t('vatReturn.preview') }}</p>
    </header>

    <p
      v-if="!comparison"
      class="text-lg font-semibold"
      :data-kind="ret.result.kind"
      data-test="cit-return-result"
    >
      {{ resultWords }}
    </p>
    <p v-if="ret.loss" class="text-sm" data-test="cit-return-loss">
      {{ t('citReturn.loss', { amount: money(ret.loss) }) }}
      <template v-if="lossRules">{{ lossRules }}</template>
    </p>

    <CitFirstYearsNotice
      v-if="firstYears?.registeredFrom && !comparison"
      :year="ret.year"
      :registered-from="firstYears.registeredFrom"
    />
    <Notice
      v-if="earlierLosses.length && !comparison"
      level="attention"
      data-test="cit-return-earlier-losses"
    >
      <p v-for="(line, k) in earlierLosses" :key="k" :class="k ? 'mt-2' : ''">
        {{ line }}
      </p>
    </Notice>
    <!-- Issue 277: the page's own block on losses of earlier years. -->
    <slot v-if="!comparison" name="earlier" />
    <LateBillsNotice v-if="lateBills.length" :bills="lateBills" />
    <WrongAmountsNotice v-if="wrongAmounts" :list="wrongAmounts" />
    <CitExchangeOmission
      v-if="ret.vndFrom?.excluded.length"
      :rows="ret.vndFrom.excluded"
      :currency="ret.ledger?.currency ?? 'USD'"
    />

    <Card
      as="div"
      class="overflow-x-auto"
      :class="comparison ? '-mx-4 sm:mx-0' : ''"
      tabindex="0"
      role="region"
      :aria-label="t('statement.frame', { title: ret.form })"
    >
      <!-- A card for each line below 640 px: every amount in the screen. -->
      <table
        class="tbl tbl-statement tbl-cards-wide cit-return-lines"
        role="table"
        data-test="cit-return-lines"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">
              {{ t('vatReturn.col.indicator') }}
            </th>
            <th role="columnheader" scope="col">
              {{ t('vatReturn.col.label') }}
            </th>
            <th role="columnheader" scope="col" class="num">
              {{ t('vatReturn.col.value') }}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            role="row"
            v-for="i in ret.indicators"
            :key="i.id"
            :data-indicator="i.id"
            :data-basis="i.basis"
          >
            <th
              role="rowheader"
              scope="row"
              class="
                th-row
                block
                text-left
                sm:table-cell
                whitespace-nowrap
                font-semibold
              "
            >
              [{{ i.id }}]
            </th>
            <td role="cell">
              <span lang="vi">{{ i.label }}</span>
              <span
                v-if="translated(i.id)"
                class="block text-sm text-text-muted"
                >{{ translated(i.id) }}</span
              >
              <span
                v-if="fromWords(i)"
                class="block text-xs text-text-muted"
                data-test="from"
                >{{ fromWords(i) }}</span
              >
              <!-- [B4]: the accounts named, each with its year's amount. -->
              <template v-if="i.id === 'B4'">
                <span
                  v-if="!i.accounts?.length"
                  class="block text-xs text-text-muted"
                  data-test="cit-return-b4-none"
                  >{{ t('citReturn.b4.none') }}</span
                >
                <ul
                  v-else
                  class="mt-1 space-y-0.5 text-xs"
                  data-test="cit-return-b4"
                >
                  <li v-for="a in i.accounts" :key="a.code" :data-code="a.code">
                    <span class="whitespace-nowrap"
                      >{{ a.code }}: {{ money(a.amount) }}</span
                    >{{ ' ' }}
                    <span
                      v-if="a.accounts.length"
                      class="text-text-muted wrap-anywhere"
                      >{{
                        t('citReturn.b4.accounts', {
                          list: a.accounts.join(', '),
                        })
                      }}</span
                    >
                    <span
                      v-if="a.alreadyCounted?.length"
                      class="block text-text-muted wrap-anywhere"
                      data-test="cit-return-b4-already"
                      >{{
                        t('citReturn.b4.already', {
                          list: a.alreadyCounted.join(', '),
                        })
                      }}</span
                    >
                  </li>
                </ul>
                <!-- Task co1: a fact about [B4] whatever is ticked. -->
                <span
                  v-if="i.notChecked"
                  class="block text-sm mt-1"
                  data-test="cit-return-b4-cash"
                  >{{ t('citReturn.b4.cash') }}</span
                >
                <!-- Issue 293: what was found, beside the value. -->
                <span
                  v-if="cashFound.length && !comparison"
                  class="block text-sm mt-1"
                  data-test="cit-return-b4-found"
                  ><span
                    v-if="i.notByBank?.off.rows.length"
                    class="block font-semibold"
                    >{{
                      t('citReturn.b4.cashSeen', {
                        year: String(ret.year),
                        amount: money(i.notByBank?.off.total),
                      })
                    }}</span
                  ><button type="button" class="link" @click="toCash">
                    {{ t('citReturn.b4.cashList') }}
                  </button></span
                >
              </template>
              <ul
                v-if="i.id === 'G1' && i.takenBack?.length"
                class="mt-1 space-y-0.5 text-xs"
                data-test="cit-return-g1-back"
              >
                <li v-for="x in i.takenBack" :key="x.name">
                  <LinkedText
                    :text="cameBackWords(x, t, money, day)"
                    :documents="[{ schemaName: 'JournalEntry', name: x.name }]"
                  />
                </li>
              </ul>
              <!-- [G2]: the payments counted, and their window. -->
              <template v-if="i.id === 'G2' && i.window">
                <span
                  class="block text-xs text-text-muted"
                  data-test="cit-return-g2-window"
                  >{{
                    t('citReturn.g2.window', {
                      from: day(i.window.from),
                      to: day(i.window.to),
                    })
                  }}</span
                >
                <ul
                  v-if="i.payments?.length"
                  class="mt-1 space-y-0.5 text-xs"
                  data-test="cit-return-g2"
                >
                  <li v-for="p in i.payments" :key="p.name">
                    <span class="wrap-anywhere">{{ p.name }}</span
                    >{{ ' ' }}
                    <span class="whitespace-nowrap"
                      >{{ day(p.date) }}: {{ money(p.forYear) }}</span
                    >
                  </li>
                </ul>
                <span
                  v-else
                  class="block text-xs text-text-muted"
                  data-test="cit-return-g2-none"
                  >{{ t('citReturn.g2.none') }}</span
                >
              </template>
              <Badge
                v-if="i.basis === 'secondary'"
                variant="warning"
                size="compact"
                class="mt-1"
                data-test="secondary"
                >{{ t('vatReturn.secondary') }}</Badge
              >
              <Badge
                v-else-if="i.basis === 'stated'"
                variant="info"
                size="compact"
                class="mt-1"
                data-test="stated"
                >{{ t('citReturn.stated') }}</Badge
              >
            </td>
            <td
              role="cell"
              class="num whitespace-nowrap"
              :data-label="t('vatReturn.col.value')"
              data-test="value"
            >
              {{ shown(i) }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>

    <!-- Issue 293: the bills [B4]'s sentence is about. -->
    <NotByBankNotice
      v-if="cashFound.length && !comparison"
      :views="cashViews"
      of="cost"
    />
    <p class="text-xs text-text-muted" data-test="cit-return-source">
      {{ t('citReturn.source') }}
    </p>

    <section v-if="cap" class="space-y-2" data-test="cit-return-interest-cap">
      <h2 class="text-lg font-semibold">{{ t('citReturn.cap.title') }}</h2>
      <p class="text-sm">
        {{ t('citReturn.cap.why') }}
        <RouterLink
          v-if="session.role === 'approver'"
          :to="relatedYearLink(String(ret.year), 'cit-return')"
          class="link cit-return-no-print"
          data-test="cit-return-related-year"
          >{{ t('relYear.open', { year: ret.year }) }}</RouterLink
        >
      </p>
      <!-- Product/UX vn11 ask 2, question 4: long, so closed. -->
      <details
        class="text-sm text-text-muted"
        data-test="cit-return-cap-except"
      >
        <summary class="cursor-pointer">
          {{ t('citReturn.cap.except') }}
        </summary>
        <p class="mt-1">{{ t('citReturn.cap.help') }}</p>
      </details>
      <p v-if="cap.prompt" class="text-sm" data-test="cit-return-cap-prompt">
        {{ t('citReturn.cap.prompt') }}
      </p>
      <Card
        v-else
        as="div"
        class="overflow-x-auto"
        tabindex="0"
        role="region"
        :aria-label="t('citReturn.cap.title')"
      >
        <table class="tbl tbl-statement" data-test="cit-return-cap-rows">
          <tbody>
            <tr
              v-for="r in cap.rows"
              :key="r.id"
              :data-row="r.id"
              :data-sub="r.sub ? 'true' : undefined"
            >
              <th
                scope="row"
                class="th-row font-normal"
                :class="r.sub ? 'pl-4 text-xs text-text-muted' : ''"
              >
                {{ capRowLabel(r)
                }}<span
                  v-if="r.accounts?.length"
                  class="block text-xs text-text-muted wrap-anywhere"
                  data-test="accounts"
                  >{{
                    t('citReturn.b4.accounts', { list: r.accounts.join(', ') })
                  }}</span
                ><span
                  v-else-if="r.id === 'interestIncome'"
                  class="block text-xs text-text-muted"
                  data-test="cit-return-cap-income-none"
                  >{{ t('citReturn.cap.incomeNone') }}</span
                >
              </th>
              <td
                class="num whitespace-nowrap"
                :class="r.sub ? 'text-xs text-text-muted' : ''"
                data-test="value"
              >
                {{ money(r.value) }}
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
      <p v-if="ret.vndFrom?.excluded.length" class="text-sm text-text-muted">
        {{ t('citVnd.capOmission') }}
        <a
          href="#cit-exchange-heading"
          class="link"
          @click.prevent="focusSection('cit-exchange-heading')"
          >{{ t('citVnd.exchangeTitle') }}</a
        >
      </p>
      <p v-if="!cap.prompt" class="text-sm" data-test="cit-return-cap-note">
        <template v-if="cap.over"
          ><template v-if="cap.baseNotPositive"
            >{{ t('citReturn.cap.baseZero') }}{{ ' ' }}</template
          >{{ t('citReturn.cap.over', { over: money(cap.over) }) }}</template
        ><template v-else>{{ t('citReturn.cap.within') }}</template>
      </p>
      <p
        v-if="exchangeNote"
        class="text-sm"
        data-test="cit-return-cap-exchange"
      >
        <!-- A real space before each name (testDesign), the comma after
             the one before. -->
        <template v-if="exchangeNote.after === null">{{
          exchangeNote.before
        }}</template>
        <template v-else
          >{{ exchangeNote.before.trimEnd() }}{{ ' '
          }}<template v-for="(name, at) in cap.exchangeEntryNames" :key="name"
            ><template v-if="at">,{{ ' ' }}</template
            ><RouterLink
              v-if="entryLink(name)"
              :to="entryLink(name)!"
              class="link whitespace-nowrap"
              data-test="cit-return-cap-exchange-entry"
              >{{ name }}</RouterLink
            ><template v-else>{{ name }}</template></template
          >{{ exchangeNote.after }}</template
        >
      </p>
    </section>

    <!-- task vn11: in the cap's place when none is marked for the year. It
         never says the company has none. -->
    <p
      v-if="!cap"
      class="text-sm text-text-muted"
      data-test="cit-return-cap-none"
    >
      {{ t('citReturn.cap.none') }}
      <RouterLink
        v-if="isOwnerSignIn()"
        :to="markLink(String(ret.year))"
        class="link cit-return-no-print"
        data-test="cit-return-mark-related"
        >{{ t('related.mark') }}</RouterLink
      >
    </p>

    <section
      v-if="!comparison"
      class="space-y-1"
      data-test="cit-return-provisional"
    >
      <h2 class="text-lg font-semibold">
        {{ t('citReturn.provisionalTitle') }}
      </h2>
      <!-- Short of the share with its shortfall below: said there, once. -->
      <p
        v-if="ret.provisional.meetsShare || !ret.provisional.issues.length"
        class="text-sm"
      >
        {{
          t(
            ret.provisional.meetsShare
              ? 'citReturn.provisional.meets'
              : 'citReturn.provisional.short',
            {
              percent: percent(ret.provisional.share.percent),
              amount: money(ret.provisional.share.amount),
            }
          )
        }}
        <Badge
          v-if="ret.provisional.share.basis === 'secondary'"
          variant="warning"
          size="compact"
          >{{ t('vatReturn.secondary') }}</Badge
        >
      </p>
      <ul
        v-if="ret.provisional.issues.length"
        class="list-disc space-y-1 pl-5 text-sm"
      >
        <li
          v-for="i in ret.provisional.issues"
          :key="i.code"
          :data-code="i.code"
        >
          {{ provisionalWords(i) }}
        </li>
      </ul>
    </section>

    <CitLedgerCheck
      v-if="ret.ledger"
      :ledger="ret.ledger"
      :currency="ret.ledger.currency ?? 'USD'"
      :choose="ret.year"
    />
    <CitRateSources v-if="ret.vndFrom" :source="ret.vndFrom" />
    <section class="space-y-1" data-test="cit-return-not-filled">
      <h2 class="text-lg font-semibold">
        {{ t('vatReturn.notFilledTitle') }}
      </h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="g in groups" :key="g.ids.join()" :data-ids="g.ids.join(' ')">
          <span class="font-semibold">{{ ids(g.ids) }}</span>
          {{ groupWords(g) }}
          <!-- Issue 270: a cooperative's exempt income, beside C2. -->
          <template v-if="g.noted && g.ids[0] === 'C2'"
            >{{ ' '
            }}<span data-test="cit-return-c2-fund">{{
              t('citReturn.c2.fund')
            }}</span></template
          >
        </li>
      </ul>
    </section>

    <section class="space-y-1" data-test="cit-return-appendices">
      <h2 class="text-lg font-semibold">
        {{ t('citReturn.appendicesTitle') }}
      </h2>
      <p class="text-sm">{{ t('citReturn.appendicesWhy') }}</p>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="a in ret.appendices" :key="a.form">
          {{ appendixWords(a.form) }}
        </li>
      </ul>
    </section>

    <section
      v-if="issues.length"
      class="space-y-1"
      data-test="cit-return-issues"
    >
      <h2 class="text-lg font-semibold">{{ t('vatReturn.issuesTitle') }}</h2>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="i in issues" :key="i.code" :data-code="i.code">
          <WholeText :text="issueWords(i)" />{{ ' ' }}
          <!-- issue 128 (task fc1, Product/UX S3-2): the contractors' CIT
               payments are chosen on the quarters page, at its section. -->
          <router-link
            v-if="
              ['CIT_FCT_PAYMENTS_UNSTATED', 'FCT_SAVED_PAYMENT_GONE'].includes(
                i.code
              )
            "
            :to="{
              path: '/cit-quarters',
              query: { year: String(ret.year) },
              hash: '#fct-payments',
            }"
            class="link cit-return-no-print"
            data-test="cit-return-choose-payments"
            >{{ t('fct.choosePaymentsThere') }}</router-link
          >{{ ' ' }}
          <Badge
            v-if="i.basis === 'secondary'"
            variant="warning"
            size="compact"
            >{{ t('vatReturn.secondary') }}</Badge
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
              data-test="cit-return-entry"
              >{{ e }}</router-link
            >
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<style>
.cit-return-sheet .tax-print-only {
  display: none;
}
/* On a phone the amount stands beside the line's number, above its words
   (Product/UX, issue 400), and under the number where both don't fit. */
@media (max-width: 639px) {
  .cit-return-sheet .cit-return-lines tbody tr {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
  }
  .cit-return-sheet .cit-return-lines td {
    order: 2;
    flex-basis: 100%;
  }
  .cit-return-sheet .cit-return-lines td.num {
    order: 1;
    flex-basis: auto;
  }
}
/* Print: the browser's, the return alone, headed by the preview sentence
   (as the VAT return's). */
@media print {
  body.cit-return-printing * {
    visibility: hidden;
  }
  body.cit-return-printing .cit-return-sheet,
  body.cit-return-printing .cit-return-sheet * {
    visibility: visible;
  }
  body.cit-return-printing .cit-return-sheet .cit-return-no-print {
    display: none;
  }
  body.cit-return-printing .cit-return-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.cit-return-printing .cit-return-sheet .tax-print-only {
    display: block;
  }
  body.cit-return-printing .cit-return-sheet tr {
    break-inside: avoid;
  }
}
</style>
