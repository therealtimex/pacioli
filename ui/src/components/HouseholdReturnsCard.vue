<script setup lang="ts">
/**
 * issue 135 (task hh3, Product/UX hh3 ask 1): a Vietnamese household
 * business's returns for the year, a preview (`returns` of the household
 * view): which forms are due and by when, and what goes in each box.
 *
 * - The year shown is the year of the next return due (S2-2): in January
 *   the last year's notice and Q4 are still due, so it stays on that year.
 * - The year's list: one row per return (period · form code, the form's
 *   name, "due by …"). The row's first part opens it (Q2), into one place
 *   below the list; `?return=` keeps it in the address. Past rows are muted
 *   with no badge, and only the next one due is marked (S3-1): Pacioli
 *   doesn't know what was filed, so nothing reads "late".
 * - The opened return: its heading takes focus after a change (focus with
 *   preventScroll, then scrollIntoView: ga2 S2-1). The header lines as a
 *   label/value list (S3-3). The table's heads carry the form's box codes
 *   and wrap; the row's number is in the group cell (S2-1); cards below
 *   640 px. Notes where they apply (S3-4): the crossing note above the
 *   table, the leasing note under row 1.3, the rest under the table.
 * - 01/BK-STK is the list's own row, and opens the bank list (Q4); the row
 *   says when details are missing.
 * - The reading last (S3-2).
 * - issue 136 (task hh4, Product/UX hh4 ask 1): 01/CNKD's 30 % block
 *   (Decree 398/2026) under its totals, or the pay-back (form 03) in the
 *   period the year passes 10 billion (S2-2). 02/CNKD-TNCN-QTT, the PIT
 *   settlement, opens as Section A's code list in a two-cell table (Q3),
 *   the [15] and [21]–[24] muted lines after it, the 30 % block, the notes,
 *   then Section B and "not worked out" collapsed (S4-4).
 * - Task ga8 (Product/UX ga8 ask 4, 4b): a reread after the owner opened
 *   another return that failed (`failed`, in words) is said in place of
 *   the opened return, with Try again (`retry`); the list stays, marking
 *   the return asked for (`asked`), and focus stays on its link.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { session, t } from '../lib/session';
import { amt, day, when } from '../lib/format';
import { wordsIn } from '../lib/household';
import { percentText, quarterOfDay } from '../lib/householdTax';
import { hasNotByBank } from '../lib/notByBank';
import {
  CNKD_DRAWN,
  NOTE_PLACES,
  SETTLEMENT_NOTES,
  reductionShown,
  zeroColumns,
  type CnkdCells,
  type CnkdReturn,
  type HouseholdIncomeSettlement,
  type HouseholdReturnsCard,
  type ReturnEntry,
  type ReturnNote,
  type TknReturn,
  openedTakesFocus,
} from '../lib/householdReturns';
import HouseholdCited from './HouseholdCited.vue';
import LeftoverInvoices from './LeftoverInvoices.vue';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import WholeText from './WholeText.vue';
import NotByBankNotice from './NotByBankNotice.vue';
import WrongAmountsNotice from './WrongAmountsNotice.vue';

const props = withDefaults(
  defineProps<{
    card: HouseholdReturnsCard;
    /** The owner's sign-in: the links to fix what is missing. */
    canEdit?: boolean;
    /** A return read in progress (the list stays, the opened part dims). */
    busy?: boolean;
    /** Task ga8: the reread after opening a return failed, in words. */
    failed?: string;
    /** Task ga8: the return the owner asked for ('' for the next due). */
    asked?: string;
    /** issue 138: entries the owner hasn't answered yet, for this year. */
    ownerUnanswered?: number;
  }>(),
  { canEdit: false, busy: false, failed: '', asked: '', ownerUnanswered: 0 }
);
const emit = defineEmits<{
  /** The owner's link to the tax card's sector groups form (S3-5). */
  (e: 'groups'): void;
  /** issue 188: to the tax card, on this quarter. */
  (e: 'vatCut', quarter: string): void;
  /** issue 138: to the owner's money card (Product/UX vn9 ask 1 S3-1). */
  (e: 'owner-money'): void;
  (e: 'retry'): void;
  /** Another year: the return it opens on. */
  (e: 'open', key: string): void;
}>();
/** Task ga8: the return marked opened: the one asked for, while it failed. */
const currentKey = computed(() =>
  props.failed && props.asked ? props.asked : props.card.openedKey
);

const route = useRoute();
const lang = computed(() => session.lang);
const w = (x: { en: string; vi: string; pl: string }) => wordsIn(x, lang.value);
const money = (v: string | null) => (v === null ? '—' : amt(v, 'VND'));

const cal = computed(() => props.card.calendar);
/** Task vn12: the other years' lists (2026's from February 2027). */
const years = computed(() => props.card.years ?? []);
function toYear(v: string) {
  const y = years.value.find((x) => String(x.year) === v);
  if (y && y.year !== props.card.year) emit('open', y.key);
}
const entries = computed(() => cal.value?.entries ?? []);
const openedEntry = computed(
  () => entries.value.find((e) => e.key === props.card.openedKey) ?? null
);
const isBank = computed(
  () => !!props.card.openedKey?.endsWith('-bkstk')
);
const isSettlement = computed(
  () => !!props.card.openedKey?.endsWith('-qtt')
);
const ret = computed(() =>
  isBank.value || isSettlement.value ? null : props.card.opened
);
const cnkd = computed<CnkdReturn | null>(() =>
  ret.value?.form === '01/CNKD' ? ret.value : null
);
const tkn = computed<TknReturn | null>(() =>
  ret.value?.form === '01/TKN-CNKD' ? ret.value : null
);

const toEntry = (e: ReturnEntry) => ({
  query: { ...route.query, return: e.key },
});

/** Q2: a muted line when the first periods have no return of their own. */
const noEarlyReturn = computed(() => {
  const c = cal.value;
  if (!c?.over) return '';
  const first = c.entries.find((e) => e.form === '01/CNKD');
  if (!first) return '';
  const firstOfYear = first.period.kind === 'month' ? '-01' : '-Q1';
  if (first.period.key.endsWith(firstOfYear)) return '';
  return t('householdReturns.noEarlyReturn', { period: w(first.period.words) });
});

/** The heading of the opened part: "01/CNKD · Q4 2026". */
const openedHeading = computed(() => {
  const e = openedEntry.value;
  if (e) return `${e.form} · ${w(e.period.words)}`;
  // A period with no return of its own (before the crossing, under 1 bn).
  const r = ret.value;
  return r ? w(r.period.words) : '';
});
const openedEl = ref<HTMLElement | null>(null);
watch(
  () => props.card.openedKey,
  (now, before) => {
    const focused =
      typeof document === 'undefined' ? null : document.activeElement?.id;
    if (!openedTakesFocus(before, now, focused)) return;
    void nextTick(() => {
      const el = openedEl.value;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView?.({ block: 'start' });
    });
  }
);

/* ---------------- the opened return ---------------- */

/** The return's notes of these keys, in this order. */
const notesIn = (keys: readonly string[]) =>
  keys.flatMap((k) => (ret.value?.notes ?? []).filter((n) => n.key === k));
const note = (key: string): ReturnNote | null =>
  (ret.value?.notes ?? []).find((n) => n.key === key) ?? null;
const aboveNotes = computed(() => notesIn(NOTE_PLACES.above));
const belowNotes = computed(() => notesIn(NOTE_PLACES.below));
const noGroup = computed(() => note('noGroup'));
const reasonNote = computed(() => {
  const r = ret.value;
  if (!r || r.form !== null) return null;
  return note(r.reason);
});
/** PUX hh3 ask 2 S3-2: each difference in the reader's words and amounts. */
const failing = computed(() =>
  (ret.value && 'checks' in ret.value ? ret.value.checks : [])
    .filter((c) => !c.ties)
    .flatMap((c) =>
      c.items.map((d, i) => ({
        key: `${c.id}-${i}`,
        id: c.id,
        text:
          c.id === 'pitRate'
            ? t('householdReturns.tiePit', {
                row: d.row ?? '',
                shown: money(d.shown),
                worked: money(d.worked),
                percent: percentText(d.percent ?? '', lang.value),
              })
            : t('householdReturns.tieRevenue', {
                rows: money(d.shown),
                revenue: money(d.worked),
              }),
      }))
    )
);
const notCovered = computed(() => note('notCovered'));
const givenBackNote = computed(() => note('givenBack'));
/** The give-back's period in words, from the year's list. */
const givenBackPeriod = computed(() => {
  const by = tkn.value?.givenBack?.by;
  if (!by) return '';
  const e = entries.value.find((x) => x.key === by);
  return e ? w(e.period.words) : by;
});
const coveredOpen = ref(false);

const pitShown = computed(() => ret.value?.header.pitMethod === 'revenue');
const colHead = (key: keyof CnkdCells) => {
  const c = cnkd.value?.columns.find((x) => x.key === key);
  return c ? `${c.code} ${w(c)}` : key;
};
const drawn = computed(() => CNKD_DRAWN);
const zeros = computed(() => (cnkd.value ? zeroColumns(cnkd.value.rows) : []));
const leasingNote = computed(() => note('leasingRealEstate'));
const rowOfLeasing = computed(
  () => cnkd.value?.rows.find((r) => r.groups.includes('leasing'))?.row ?? null
);
const pitCell = (k: keyof CnkdCells) =>
  ['taxableRevenue', 'deducted', 'pit'].includes(k);
const cell = (v: string | null, k: keyof CnkdCells) =>
  v === null && pitCell(k) && !pitShown.value ? '—' : money(v);
/** [18]'s cell: [12] and [13] aren't drawn, so every drawn key has one. */
const totalCell = (k: keyof CnkdCells) => {
  const tot = cnkd.value?.totals.total;
  if (!tot) return '';
  const v =
    k === 'notSubject' || k === 'zeroRated' ? null : tot[k];
  return cell(v, k);
};
const groupCell = (r: CnkdReturn['rows'][number]) =>
  `${r.row} ${w(r.words)} (${r.letter})`;

/* ---------------- Decree 398/2026 on 01/CNKD (issue 136) ---------------- */

const cut = computed(() =>
  reductionShown(cnkd.value?.reduction) ? cnkd.value!.reduction! : null
);
const reductionLost = computed(() => note('reductionLost'));
/** issue 188: the owner's amount is more than the books hold now. */
const cutDropped = computed(() => note('vatCutDropped'));
/** Issue 388: sales whose shares of the lines of business are wrong. */
const leftover = computed(() => note('leftoverDiscounts'));
const CUT_COLUMNS = [
  'cutRevenue',
  'cutPercent',
  'cutAfter',
  'cutAmount',
] as const;
/** issue 188: Form 01, the VAT cut's list that goes with the return. */
const cutForm = computed(() => cnkd.value?.vatCut ?? null);

/* ---------------- 02/CNKD-TNCN-QTT (issue 136) ---------------- */

const qtt = computed<HouseholdIncomeSettlement | null>(() =>
  isSettlement.value ? props.card.settlement ?? null : null
);
const qttNotesIn = (keys: readonly string[]) =>
  keys.flatMap((k) => (qtt.value?.notes ?? []).filter((n) => n.key === k));
const qttNote = (key: string) =>
  (qtt.value?.notes ?? []).find((n) => n.key === key) ?? null;
/** Issue 312: its own notice, with links, instead of the note. */
const qttWrong = computed(() => qtt.value?.wrongAmounts ?? null);
const qttAbove = computed(() =>
  qttNotesIn(SETTLEMENT_NOTES.above).filter(
    (n) => n.key !== 'wrongAmounts' || !qttWrong.value
  )
);
const qttLine10 = computed(() => qttNotesIn(SETTLEMENT_NOTES.line10));
const qttLine13 = computed(() => qttNotesIn(SETTLEMENT_NOTES.line13));
const qttAfter = computed(() => qttNotesIn(SETTLEMENT_NOTES.after));
const qttInBlock = computed(() => qttNotesIn(SETTLEMENT_NOTES.reduction));
/**
 * issue 138 (Product/UX vn9 ask 2 S3-3): while an entry is unanswered, the
 * owner's money note comes first, above the figures, as attention.
 */
const qttOwner = computed(() =>
  props.ownerUnanswered > 0 ? qttNote('ownerToCheck') : null
);
const qttBelow = computed(() =>
  qttNotesIn(SETTLEMENT_NOTES.below).filter((n) => n !== qttOwner.value)
);
const qttNotCovered = computed(() => qttNote('notCovered'));
/** [21]–[24]: the muted line after [15]'s (verifier v3 S4-2: one wording). */
const qttRefund = computed(() => qttNote('refundOwner'));
/**
 * Task vn8 (Product/UX ask 1): [18]'s basis under it when [18] isn't 0
 * (Q1 b); 50,000 or less overpaid under [20], or in the 30 % block when the
 * overpayment is the block's (Q2, Q3).
 */
const qttExempt = computed(() => {
  const x = qtt.value?.exempt;
  const l18 = qtt.value?.lines?.find((l) => l.code === '18');
  return x && l18 && Number(l18.amount ?? 0) !== 0 ? x : null;
});
const qttSmall = computed(() => {
  const o = qtt.value?.offset;
  if (!o || !qttNote('smallOverpaid')) return null;
  // Product/UX vn8 ask 2 S3-1: the amount in the reader's number format.
  const amount = money(o.amount);
  const fill = (s: string) => s.split('{amount}').join(amount);
  const tpl = o.template;
  return {
    ...o,
    words: { en: fill(tpl.en), vi: fill(tpl.vi), pl: fill(tpl.pl) },
  };
});
/** The given-back taxes at 50,000 or less (01/TKN-CNKD). */
const givenBackSmall = computed(() => {
  const o = tkn.value?.givenBack?.offset;
  const n = note('givenBackSmall');
  return o && n ? { ...o, words: n.words } : null;
});
/**
 * Product/UX hh4 ask 2 S3-1: each difference in the reader's words and
 * amounts, as 01/CNKD's (the server's `differences` are for agents).
 */
const QTT_TIE_KEYS: Record<string, string> = {
  revenue: 'householdReturns.qtt.tieRevenue',
  line4: 'householdReturns.qtt.tieLine4',
  stockFlow: 'householdReturns.qtt.tieStock',
};
const qttFailing = computed(() =>
  (qtt.value?.checks ?? [])
    .filter((c) => !c.ties)
    .flatMap((c) => {
      if (c.words) return [{ key: c.id, id: c.id, text: w(c.words) }];
      const k = QTT_TIE_KEYS[c.id];
      if (!k || !c.items?.length)
        return [{ key: c.id, id: c.id, text: t('householdReturns.qtt.tieBook') }];
      return c.items.map((d, i) => ({
        key: `${c.id}-${i}`,
        id: c.id,
        text:
          c.id === 'line4' && d.worked === null
            ? t('householdReturns.qtt.tieNoLine4', { shown: money(d.shown) })
            : t(k, { shown: money(d.shown), worked: money(d.worked) }),
      }));
    })
);
const qttFigure = (l: { amount: string | null; percent?: string }) =>
  l.percent !== undefined
    ? `${percentText(l.percent, lang.value)}%`
    : money(l.amount);
const qttCut = computed(() => {
  const r = qtt.value?.reduction;
  return r && r.applies && !/^-?0+(\.0+)?$/.test(r.amount) ? r : null;
});
const bOpen = ref(false);
const qttCoveredOpen = ref(false);
const bCol = (key: string) => {
  const c = qtt.value?.sectionB?.columns.find((x) => x.key === key);
  return c ? `[${c.code}] ${w(c.words)}` : key;
};
const B_FIGURES = ['opening', 'in', 'out', 'closing'] as const;

/* ---------------- the bank list ---------------- */

const bank = computed(() => props.card.bank);
const bankEntryMissing = (e: ReturnEntry) =>
  e.form === '01/BK-STK' && (e.missing ?? 0) > 0
    ? t('householdReturns.bankMissing', { n: String(e.missing) })
    : e.form === '01/BK-STK' && e.accounts === 0
    ? t('householdReturns.bankNoneShort')
    : '';
const kindWords = (k: 'bank' | 'eWallet') =>
  t(k === 'bank' ? 'householdReturns.kindBank' : 'householdReturns.kindWallet');
const setLine = (r: { setBy: string | null; setAt: string | null }) =>
  r.setBy && r.setAt
    ? t('householdReturns.setBy', { who: r.setBy, when: when(r.setAt) })
    : '';
</script>

<template>
  <Card
    class="p-4 space-y-3 hh-ret"
    data-test="household-returns-card"
    :data-year="card.year"
    :aria-busy="busy ? 'true' : undefined"
  >
    <div class="hh-ret-head">
      <h2 class="text-lg font-semibold" data-test="household-returns-heading">
        {{ t('householdReturns.title', { year: String(card.year) }) }}
      </h2>
      <div v-if="years.length > 1" class="space-y-1">
        <Label for="household-returns-year">{{
          t('householdReturns.year')
        }}</Label>
        <Select
          id="household-returns-year"
          :model-value="String(card.year)"
          data-test="household-returns-year"
          @update:model-value="toYear"
        >
          <option v-for="y in years" :key="y.year" :value="String(y.year)">
            {{ y.year }}
          </option>
        </Select>
      </div>
    </div>

    <p
      v-if="card.askedIgnored"
      class="text-sm text-text-muted"
      data-test="household-returns-asked-ignored"
    >
      {{ t('householdReturns.askedIgnored', { asked: card.askedIgnored }) }}
    </p>
    <p
      v-if="card.tableOnly"
      class="text-sm text-text-muted"
      data-test="household-returns-table-only"
    >
      <WholeText :text="w(card.tableOnly)" />
    </p>

    <p v-if="card.refused" data-test="household-returns-refused">
      <WholeText :text="w(card.refused.words)" />
    </p>

    <template v-else-if="cal">
      <ul class="hh-ret-list" data-test="household-returns-list">
        <li
          v-for="e in entries"
          :key="e.key"
          class="hh-ret-entry"
          :data-when="e.when"
          :data-form="e.form"
          data-test="household-returns-entry"
        >
          <router-link
            :to="toEntry(e)"
            replace
            class="hh-ret-open"
            :aria-current="e.key === currentKey ? 'true' : undefined"
            data-test="household-returns-open"
            ><WholeText :text="w(e.period.words)" /> · {{ e.form }}</router-link
          >
          {{ ' ' }}
          <span class="hh-ret-name"><WholeText :text="w(e.formWords)" /></span>
          {{ ' ' }}
          <span
            :class="['hh-ret-due', e.when === 'past' ? 'text-text-muted' : '']"
            data-test="household-returns-due"
            >{{ t('householdReturns.dueBy', { date: day(e.due) }) }}
            <Badge
              v-if="e.when === 'next'"
              variant="info"
              size="compact"
              data-test="household-returns-next"
              >{{ t('householdReturns.next') }}</Badge
            ></span
          >
          {{ ' ' }}
          <span
            v-if="bankEntryMissing(e)"
            class="hh-ret-missing text-sm"
            data-test="household-returns-bank-missing"
            ><WholeText :text="bankEntryMissing(e)"
          /></span>
        </li>
      </ul>
      <p
        v-if="noEarlyReturn"
        class="text-sm text-text-muted"
        data-test="household-returns-no-early"
      >
        <WholeText :text="noEarlyReturn" />
      </p>

      <Alert v-if="failed" tone="error" data-test="household-card-failed">
        <p>{{ failed }}</p>
        <Button
          class="ui-state-retry"
          variant="outline"
          size="sm"
          data-test="household-card-retry"
          @click="emit('retry')"
          >{{ t('app.retry') }}</Button
        >
      </Alert>
      <section
        v-else-if="isBank || ret || qtt"
        class="hh-ret-opened space-y-3"
        data-test="household-returns-opened"
        :data-key="card.openedKey"
      >
        <h3
          ref="openedEl"
          tabindex="-1"
          class="text-base font-semibold"
          data-test="household-returns-opened-heading"
        >
          <WholeText :text="openedHeading" />
        </h3>

        <!-- 01/BK-STK: the bank list -->
        <template v-if="isBank">
          <p v-if="!bank.rows.length" data-test="household-returns-bank-none">
            <WholeText :text="w(bank.words)" />
          </p>
          <template v-else>
            <p class="text-sm"><WholeText :text="w(bank.words)" /></p>
            <table
              class="tbl tbl-cards tbl-cards-wide hh-ret-bank"
              role="table"
              data-test="household-returns-bank-table"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" class="th-wrap">
                    {{ t('householdReturns.bank.account') }}
                  </th>
                  <th role="columnheader" class="th-wrap">
                    {{ t('householdReturns.bank.number') }}
                  </th>
                  <th role="columnheader" class="th-wrap">
                    {{ t('householdReturns.bank.holder') }}
                  </th>
                  <th role="columnheader" class="th-wrap">
                    {{ t('householdReturns.bank.institution') }}
                  </th>
                  <th role="columnheader" class="th-wrap">
                    {{ t('householdReturns.bank.status') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="r in bank.rows"
                  :key="r.account"
                  role="row"
                  data-test="household-returns-bank-row"
                  :data-status="r.status"
                >
                  <td role="cell" class="hh-ret-wrap">{{ r.account }}</td>
                  <template v-if="r.details">
                    <td
                      role="cell"
                      class="hh-ret-fig"
                      :data-label="t('householdReturns.bank.number')"
                      data-test="household-returns-bank-number"
                    >
                      {{ r.details.number }}
                      <span class="block text-xs text-text-muted">{{
                        kindWords(r.details.kind)
                      }}</span>
                    </td>
                    <td
                      role="cell"
                      class="hh-ret-wrap"
                      :data-label="t('householdReturns.bank.holder')"
                    >
                      {{ r.details.holder }}
                    </td>
                    <td
                      role="cell"
                      class="hh-ret-wrap"
                      :data-label="t('householdReturns.bank.institution')"
                    >
                      {{ r.details.institution }}
                    </td>
                  </template>
                  <td
                    v-else
                    role="cell"
                    colspan="3"
                    class="hh-ret-wrap"
                    data-test="household-returns-bank-no-details"
                  >
                    {{
                      t(
                        canEdit
                          ? 'householdReturns.bank.noDetailsOwner'
                          : 'householdReturns.bank.noDetails'
                      )
                    }}
                  </td>
                  <td
                    role="cell"
                    class="hh-ret-wrap"
                    :data-label="t('householdReturns.bank.status')"
                    data-test="household-returns-bank-status"
                  >
                    <WholeText :text="w(r.statusWords)" />{{ ' '
                    }}<span
                      v-if="setLine(r)"
                      class="block text-xs text-text-muted"
                      data-test="household-returns-bank-set"
                      ><WholeText :text="setLine(r)"
                    /></span>
                  </td>
                </tr>
              </tbody>
            </table>
          </template>
        </template>

        <!-- a return -->
        <template v-else-if="ret">
          <dl class="hh-ret-header" data-test="household-returns-header">
            <dt>{{ t('householdReturns.taxpayer') }}</dt>
            <dd>{{ ret.header.taxpayer ?? '—' }}</dd>
            <dt>{{ t('householdReturns.taxCode') }}</dt>
            <dd data-test="household-returns-tax-code">
              <template v-if="ret.header.taxCode">{{
                ret.header.taxCode
              }}</template>
              <template v-else>
                {{ t('householdReturns.notSet') }}
                <router-link
                  v-if="canEdit"
                  :to="{ name: 'settings', query: { focus: 'company-tax' } }"
                  class="underline"
                  data-test="household-returns-tax-code-link"
                  >{{ t('householdReturns.setInSettings') }}</router-link
                >
              </template>
            </dd>
            <dt>{{ t('householdReturns.pitMethod') }}</dt>
            <dd>
              {{
                t(
                  ret.header.pitMethod === 'revenue'
                    ? 'householdReturns.pitOnRevenue'
                    : 'householdReturns.pitOnIncome'
                )
              }}
            </dd>
            <template v-if="ret.due">
              <dt>{{ t('householdReturns.due') }}</dt>
              <dd data-test="household-returns-opened-due">
                {{ day(ret.due.date) }}
                <span class="text-text-muted"
                  >(<WholeText :text="w(ret.due.basisWords)" />)</span
                >
              </dd>
            </template>
          </dl>

          <p v-if="reasonNote" data-test="household-returns-none">
            <WholeText :text="w(reasonNote.words)" />
          </p>

          <Notice
            v-if="noGroup || failing.length || reductionLost || cutDropped"
            level="attention"
            data-test="household-returns-attention"
          >
            <p
              v-if="reductionLost"
              data-test="household-returns-reduction-lost"
            >
              <WholeText :text="w(reductionLost.words)" />
            </p>
            <p v-if="cutDropped" data-test="household-returns-cut-dropped">
              <WholeText :text="w(cutDropped.words)" />
            </p>
            <p v-if="noGroup" data-test="household-returns-no-group">
              <WholeText :text="w(noGroup.words)" />
            </p>
            <p
              v-for="d in failing"
              :key="d.key"
              data-test="household-returns-tie"
              :data-check="d.id"
            >
              <WholeText :text="d.text" />
            </p>
            <template v-if="canEdit && (noGroup || cutDropped)" #action>
              <Button
                v-if="noGroup"
                variant="outline"
                size="sm"
                data-test="household-returns-groups"
                @click="emit('groups')"
                >{{ t('householdReturns.toGroups') }}</Button
              >
              <Button
                v-if="cutDropped && cnkd"
                variant="outline"
                size="sm"
                data-test="household-returns-to-cut"
                @click="emit('vatCut', quarterOfDay(cnkd.period.to))"
                >{{ t('householdReturns.toVatCut') }}</Button
              >
            </template>
          </Notice>

          <LeftoverInvoices
            v-if="leftover"
            :words="w(leftover.words)"
            schema-name="SalesInvoice"
            :invoices="leftover.invoices ?? []"
          />

          <Notice
            v-for="n in aboveNotes"
            :key="n.key"
            level="note"
            data-test="household-returns-note"
            :data-key="n.key"
            ><WholeText :text="w(n.words)"
          /></Notice>

          <!-- 01/CNKD -->
          <template v-if="cnkd">
            <table
              v-if="cnkd.rows.length"
              class="tbl tbl-cards tbl-cards-md hh-ret-cnkd"
              role="table"
              data-test="household-returns-cnkd"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" class="th-wrap hh-ret-group">
                    {{ t('householdReturns.col.group') }}
                  </th>
                  <th
                    v-for="k in drawn"
                    :key="k"
                    role="columnheader"
                    class="num th-wrap"
                    :data-col="k"
                  >
                    <WholeText :text="colHead(k)" />
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <template v-for="r in cnkd.rows" :key="r.row">
                  <tr
                    role="row"
                    data-test="household-returns-cnkd-row"
                    :data-row="r.row"
                  >
                    <td role="cell" class="hh-ret-wrap hh-ret-group">
                      <WholeText :text="groupCell(r)" />
                    </td>
                    <td
                      v-for="k in drawn"
                      :key="k"
                      role="cell"
                      class="num hh-ret-fig"
                      :data-label="colHead(k)"
                      :data-col="k"
                    >
                      {{ cell(r.cells[k], k) }}
                    </td>
                  </tr>
                  <tr
                    v-if="leasingNote && r.row === rowOfLeasing"
                    role="row"
                    data-test="household-returns-leasing"
                  >
                    <td
                      role="cell"
                      :colspan="drawn.length + 1"
                      class="text-sm text-text-muted hh-ret-wrap"
                    >
                      <WholeText :text="w(leasingNote.words)" />
                    </td>
                  </tr>
                </template>
              </tbody>
              <tfoot role="rowgroup">
                <tr
                  role="row"
                  class="font-semibold"
                  data-test="household-returns-cnkd-total"
                >
                  <td role="cell" class="hh-ret-group">
                    {{ cnkd.totals.total.code }}
                    <WholeText :text="w(cnkd.totals.total)" />
                  </td>
                  <td
                    v-for="k in drawn"
                    :key="k"
                    role="cell"
                    class="num hh-ret-fig"
                    :data-label="colHead(k)"
                  >
                    {{ totalCell(k) }}
                  </td>
                </tr>
                <tr role="row" data-test="household-returns-cnkd-exempted">
                  <td role="cell" class="hh-ret-group">
                    {{ cnkd.totals.exempted.code }}
                    <WholeText :text="w(cnkd.totals.exempted)" />
                  </td>
                  <td
                    v-for="k in drawn"
                    :key="k"
                    role="cell"
                    :class="[
                      'num hh-ret-fig',
                      k !== 'vat' && k !== 'pit' ? 'cell-none' : '',
                    ]"
                    :data-label="
                      k === 'vat' || k === 'pit' ? colHead(k) : undefined
                    "
                  >
                    {{
                      k === 'vat'
                        ? money(cnkd.totals.exempted.vat)
                        : k === 'pit'
                        ? cell(cnkd.totals.exempted.pit, k)
                        : ''
                    }}
                  </td>
                </tr>
                <tr
                  role="row"
                  class="font-semibold"
                  data-test="household-returns-cnkd-due"
                >
                  <td role="cell" class="hh-ret-group">
                    {{ cnkd.totals.due.code }}
                    <WholeText :text="w(cnkd.totals.due)" />
                  </td>
                  <td
                    v-for="k in drawn"
                    :key="k"
                    role="cell"
                    :class="[
                      'num hh-ret-fig',
                      k !== 'vat' && k !== 'pit' ? 'cell-none' : '',
                    ]"
                    :data-label="
                      k === 'vat' || k === 'pit' ? colHead(k) : undefined
                    "
                  >
                    {{
                      k === 'vat'
                        ? money(cnkd.totals.due.vat)
                        : k === 'pit'
                        ? cell(cnkd.totals.due.pit, k)
                        : ''
                    }}
                  </td>
                </tr>
              </tfoot>
            </table>
            <p
              v-if="zeros.length"
              class="text-sm text-text-muted"
              data-test="household-returns-zeros"
            >
              {{
                t('householdReturns.zeros', {
                  codes: zeros.map((k) => colHead(k)).join(', '),
                })
              }}
            </p>
            <div
              v-if="cut"
              class="hh-ret-refund space-y-1"
              data-test="household-returns-reduction"
              :data-kind="cut.payBack !== null ? 'payBack' : 'off'"
            >
              <h4 class="text-sm font-semibold">
                {{
                  t(
                    cut.payBack !== null
                      ? 'householdReturns.payBackTitle'
                      : 'householdReturns.reductionTitle'
                  )
                }}
              </h4>
              <p class="text-sm">
                <template v-if="cut.payBack !== null">
                  {{ t('householdReturns.payBack') }}
                  <strong class="tabular-nums">{{ money(cut.payBack) }}</strong>
                </template>
                <template v-else>
                  {{ t('householdReturns.reductionAmount') }}
                  <strong class="tabular-nums">{{ money(cut.amount) }}</strong>
                </template>
                · {{ t('householdReturns.pitAfter') }}
                <strong class="tabular-nums">{{ money(cut.net) }}</strong>
              </p>
            </div>
            <!-- issue 188: Form 01 by sector group, a preview. -->
            <div
              v-if="cutForm"
              class="space-y-1"
              data-test="household-returns-vat-cut"
            >
              <h4 class="text-sm font-semibold">
                {{ t('householdReturns.cutTitle') }}
              </h4>
              <p class="text-sm">
                <WholeText :text="t('householdReturns.cutList')" />
              </p>
              <table
                class="tbl tbl-cards tbl-cards-md"
                role="table"
                data-test="household-returns-vat-cut-table"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">
                      {{ t('householdReturns.col.group') }}
                    </th>
                    <th
                      v-for="c in CUT_COLUMNS"
                      :key="c"
                      role="columnheader"
                      class="num th-wrap"
                    >
                      {{ t(`householdReturns.${c}`) }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="r in cutForm.rows"
                    :key="r.group"
                    role="row"
                    data-test="household-returns-vat-cut-row"
                    :data-group="r.group"
                  >
                    <td role="cell" class="hh-ret-wrap">
                      <WholeText :text="w(r.words)" />
                    </td>
                    <td
                      role="cell"
                      class="num hh-ret-fig"
                      :data-label="t('householdReturns.cutRevenue')"
                    >
                      {{ money(r.revenue) }}
                    </td>
                    <td
                      role="cell"
                      class="num hh-ret-fig"
                      :data-label="t('householdReturns.cutPercent')"
                    >
                      {{ percentText(r.percent, lang) }}%
                    </td>
                    <td
                      role="cell"
                      class="num hh-ret-fig"
                      :data-label="t('householdReturns.cutAfter')"
                    >
                      {{ percentText(r.percentAfter, lang) }}%
                    </td>
                    <td
                      role="cell"
                      class="num hh-ret-fig"
                      :data-label="t('householdReturns.cutAmount')"
                    >
                      {{ money(r.cut) }}
                    </td>
                  </tr>
                </tbody>
                <tfoot role="rowgroup">
                  <tr
                    role="row"
                    class="font-semibold"
                    data-test="household-returns-vat-cut-total"
                  >
                    <td role="cell">{{ t('householdReturns.cutTotal') }}</td>
                    <td
                      role="cell"
                      class="num hh-ret-fig"
                      :data-label="t('householdReturns.cutRevenue')"
                    >
                      {{ money(cutForm.totals.revenue) }}
                    </td>
                    <td role="cell" class="cell-none"></td>
                    <td role="cell" class="cell-none"></td>
                    <td
                      role="cell"
                      class="num hh-ret-fig"
                      :data-label="t('householdReturns.cutAmount')"
                    >
                      {{ money(cutForm.totals.cut) }}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </template>

          <!-- 01/TKN-CNKD -->
          <template v-if="tkn">
            <table
              class="tbl tbl-cards"
              role="table"
              data-test="household-returns-tkn"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" class="th-wrap">
                    {{ t('householdReturns.col.group') }}
                  </th>
                  <th role="columnheader" class="num th-wrap">
                    {{ t('householdReturns.col.tknRevenue') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="l in tkn.lines"
                  :key="`${l.line}|${l.group}`"
                  role="row"
                  data-test="household-returns-tkn-row"
                  :data-line="l.line"
                >
                  <td role="cell" class="hh-ret-wrap">
                    {{ l.line }} ({{ l.group }})
                    <WholeText :text="w(l.words)" />
                  </td>
                  <td
                    role="cell"
                    class="num hh-ret-fig"
                    :data-label="t('householdReturns.col.tknRevenue')"
                  >
                    {{ money(l.cells.revenue) }}
                  </td>
                </tr>
                <tr
                  v-if="tkn.agents"
                  role="row"
                  data-test="household-returns-tkn-row"
                  :data-line="tkn.agents.line"
                >
                  <td role="cell" class="hh-ret-wrap">
                    {{ tkn.agents.line }}
                    <WholeText :text="w(tkn.agents.words)" />
                  </td>
                  <td
                    role="cell"
                    class="num hh-ret-fig"
                    :data-label="t('householdReturns.col.tknRevenue')"
                  >
                    {{ money(tkn.agents.cells.revenue) }}
                  </td>
                </tr>
              </tbody>
              <tfoot role="rowgroup">
                <tr
                  role="row"
                  class="font-semibold"
                  data-test="household-returns-tkn-total"
                >
                  <td role="cell">
                    {{ tkn.total.code }} <WholeText :text="w(tkn.total)" />
                  </td>
                  <td
                    role="cell"
                    class="num hh-ret-fig"
                    :data-label="t('householdReturns.col.tknRevenue')"
                  >
                    {{ money(tkn.total.revenue) }}
                  </td>
                </tr>
              </tfoot>
            </table>
            <div
              v-if="tkn.givenBack"
              class="hh-ret-refund space-y-1"
              data-test="household-returns-given-back"
            >
              <h4 class="text-sm font-semibold">
                {{
                  t('householdReturns.givenBackTitle', {
                    period: givenBackPeriod,
                  })
                }}
              </h4>
              <p class="text-sm">
                {{ t('householdReturns.vat') }}
                <strong class="tabular-nums">{{
                  money(tkn.givenBack.vat)
                }}</strong>
                <template v-if="tkn.givenBack.pit !== null">
                  · {{ t('householdReturns.pit') }}
                  <strong class="tabular-nums">{{
                    money(tkn.givenBack.pit)
                  }}</strong>
                </template>
              </p>
              <p
                v-if="givenBackNote"
                class="text-sm text-text-muted"
                data-test="household-returns-given-back-words"
              >
                <WholeText :text="w(givenBackNote.words)" />
              </p>
              <p
                v-if="givenBackSmall"
                class="text-sm text-text-muted"
                data-test="household-returns-given-back-small"
              >
                <HouseholdCited
                  :text="w(givenBackSmall.words)"
                  :basis="w(givenBackSmall.basisWords)"
                  :url="givenBackSmall.url"
                />
              </p>
            </div>
          </template>

          <Notice
            v-for="n in belowNotes"
            :key="n.key"
            level="note"
            data-test="household-returns-note"
            :data-key="n.key"
            ><WholeText :text="w(n.words)"
          /></Notice>

          <div v-if="notCovered">
            <Button
              variant="ghost"
              size="sm"
              :aria-expanded="coveredOpen ? 'true' : 'false'"
              aria-controls="household-returns-not-covered"
              data-test="household-returns-not-covered-toggle"
              @click="coveredOpen = !coveredOpen"
              >{{ t('householdReturns.notCovered') }}</Button
            >
            <p
              v-show="coveredOpen"
              id="household-returns-not-covered"
              class="text-sm text-text-muted"
              data-test="household-returns-not-covered"
            >
              <WholeText :text="w(notCovered.words)" />
            </p>
          </div>
        </template>

        <!-- 02/CNKD-TNCN-QTT (issue 136) -->
        <template v-else-if="qtt">
          <dl class="hh-ret-header" data-test="household-returns-header">
            <dt>{{ t('householdReturns.taxpayer') }}</dt>
            <dd>{{ qtt.header.taxpayer ?? '—' }}</dd>
            <dt>{{ t('householdReturns.taxCode') }}</dt>
            <dd data-test="household-returns-tax-code">
              <template v-if="qtt.header.taxCode">{{
                qtt.header.taxCode
              }}</template>
              <template v-else>
                {{ t('householdReturns.notSet') }}
                <router-link
                  v-if="canEdit"
                  :to="{ name: 'settings', query: { focus: 'company-tax' } }"
                  class="underline"
                  data-test="household-returns-tax-code-link"
                  >{{ t('householdReturns.setInSettings') }}</router-link
                >
              </template>
            </dd>
            <dt>{{ t('householdReturns.pitMethod') }}</dt>
            <dd>{{ t('householdReturns.pitOnIncome') }}</dd>
            <dt>{{ t('householdReturns.due') }}</dt>
            <dd data-test="household-returns-opened-due">
              {{ day(qtt.due.date) }}
              <span class="text-text-muted"
                >(<WholeText :text="w(qtt.due.basisWords)" />)</span
              >
            </dd>
          </dl>

          <p v-if="!qtt.form" data-test="household-returns-none">
            <WholeText :text="qtt.notes.map((n) => w(n.words)).join(' ')" />
          </p>

          <template v-else>
            <Notice
              v-if="qttFailing.length"
              level="attention"
              data-test="household-returns-attention"
            >
              <p
                v-for="d in qttFailing"
                :key="d.key"
                data-test="household-returns-tie"
                :data-check="d.id"
              >
                <WholeText :text="d.text" />
              </p>
            </Notice>

            <Notice
              v-if="qttOwner"
              level="attention"
              data-test="household-returns-note"
              :data-key="qttOwner.key"
              ><WholeText :text="w(qttOwner.words)" /><template #action
                ><Button
                  variant="link"
                  size="sm"
                  data-test="household-returns-owner-money"
                  @click="emit('owner-money')"
                  >{{ t('ownerMoney.fromReturn') }}</Button
                ></template
              ></Notice
            >
            <Notice
              v-for="n in qttAbove"
              :key="n.key"
              level="note"
              data-test="household-returns-note"
              :data-key="n.key"
              ><WholeText :text="w(n.words)"
            /></Notice>
            <WrongAmountsNotice v-if="qttWrong" :list="qttWrong" />
            <NotByBankNotice
              v-if="qtt.notByBank?.some(hasNotByBank)"
              :views="qtt.notByBank"
              of="cost"
              household
            />

            <table
              class="tbl hh-qtt"
              role="table"
              data-test="household-returns-qtt"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" class="th-wrap">
                    {{ t('householdReturns.qtt.line') }}
                  </th>
                  <th role="columnheader" class="num th-wrap">
                    {{ t('householdReturns.qtt.amount') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <template v-for="l in qtt.lines ?? []" :key="l.code">
                  <tr
                    role="row"
                    data-test="household-returns-qtt-row"
                    :data-code="l.code"
                    :class="
                      ['13', '17', '19', '20'].includes(l.code)
                        ? 'font-semibold'
                        : ''
                    "
                  >
                    <td
                      role="cell"
                      :class="['hh-ret-wrap', l.sub ? 'hh-qtt-sub' : '']"
                    >
                      [{{ l.code }}] <WholeText :text="w(l.words)" />
                    </td>
                    <td role="cell" class="num hh-ret-fig">
                      {{ qttFigure(l) }}
                    </td>
                  </tr>
                  <!-- Issue 272: payments closed for less, in the costs. -->
                  <template v-if="l.code === '10e'">
                    <tr
                      v-for="n in qttLine10"
                      :key="n.key"
                      role="row"
                      data-test="household-returns-qtt-line10"
                      :data-key="n.key"
                    >
                      <td role="cell" colspan="2">
                        <span class="hh-qtt-note text-sm text-text-muted"
                          ><WholeText :text="w(n.words)"
                        /></span>
                      </td>
                    </tr>
                  </template>
                  <tr
                    v-if="l.code === '13' && qttLine13.length"
                    role="row"
                    data-test="household-returns-qtt-line13"
                  >
                    <td role="cell" colspan="2">
                      <span class="hh-qtt-note text-sm text-text-muted"
                        ><WholeText
                          :text="qttLine13.map((n) => w(n.words)).join(' ')"
                      /></span>
                    </td>
                  </tr>
                  <tr
                    v-if="l.code === '18' && qttExempt"
                    role="row"
                    data-test="household-returns-qtt-exempt"
                  >
                    <td role="cell" colspan="2">
                      <span class="hh-qtt-note text-sm text-text-muted"
                        ><HouseholdCited
                          :text="w(qttExempt.words)"
                          :basis="w(qttExempt.basisWords)"
                          :url="qttExempt.url"
                      /></span>
                    </td>
                  </tr>
                  <tr
                    v-if="l.code === '20' && qttSmall && qttSmall.on === '20'"
                    role="row"
                    data-test="household-returns-qtt-small"
                  >
                    <td role="cell" colspan="2">
                      <span class="hh-qtt-note text-sm text-text-muted"
                        ><HouseholdCited
                          :text="w(qttSmall.words)"
                          :basis="w(qttSmall.basisWords)"
                          :url="qttSmall.url"
                      /></span>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
            <p
              v-for="n in qttAfter"
              :key="n.key"
              class="text-sm text-text-muted"
              data-test="household-returns-qtt-after"
              :data-key="n.key"
            >
              <WholeText :text="w(n.words)" />
            </p>
            <p
              v-if="qttRefund"
              class="text-sm text-text-muted"
              data-test="household-returns-qtt-refund"
            >
              <WholeText :text="w(qttRefund.words)" />
            </p>

            <div
              v-if="qttCut"
              class="hh-ret-refund space-y-1"
              data-test="household-returns-qtt-reduction"
            >
              <h4 class="text-sm font-semibold">
                {{ t('householdReturns.qtt.reductionTitle') }}
              </h4>
              <p class="text-sm">
                {{ t('householdReturns.reductionAmount') }}
                <strong class="tabular-nums">{{ money(qttCut.amount) }}</strong>
                ·
                <template v-if="Number(qttCut.overpaid) > 0">
                  {{ t('householdReturns.qtt.overpaid') }}
                  <strong class="tabular-nums">{{
                    money(qttCut.overpaid)
                  }}</strong>
                </template>
                <template v-else>
                  {{ t('householdReturns.qtt.stillDue') }}
                  <strong class="tabular-nums">{{
                    money(qttCut.stillDue)
                  }}</strong>
                </template>
              </p>
              <p
                v-for="n in qttInBlock"
                :key="n.key"
                class="text-sm text-text-muted"
                :data-key="n.key"
              >
                <WholeText :text="w(n.words)" />
              </p>
              <p
                v-if="qttSmall && qttSmall.on === 'reduction'"
                class="mt-2 text-sm text-text-muted"
                data-test="household-returns-qtt-small"
              >
                <HouseholdCited
                  :text="w(qttSmall.words)"
                  :basis="w(qttSmall.basisWords)"
                  :url="qttSmall.url"
                />
              </p>
            </div>

            <Notice
              v-for="n in qttBelow"
              :key="n.key"
              level="note"
              data-test="household-returns-note"
              :data-key="n.key"
              ><WholeText :text="w(n.words)" /><template
                v-if="n.key === 'ownerToCheck'"
                #action
                ><Button
                  variant="link"
                  size="sm"
                  data-test="household-returns-owner-money"
                  @click="emit('owner-money')"
                  >{{ t('ownerMoney.fromReturn') }}</Button
                ></template
              ></Notice
            >

            <div v-if="qtt.sectionB">
              <Button
                variant="ghost"
                size="sm"
                :aria-expanded="bOpen ? 'true' : 'false'"
                aria-controls="household-returns-qtt-b"
                data-test="household-returns-qtt-b-toggle"
                @click="bOpen = !bOpen"
                >{{
                  t('householdReturns.qtt.sectionB', {
                    n: String(qtt.sectionB.rows.length),
                  })
                }}</Button
              >
              <div
                v-show="bOpen"
                id="household-returns-qtt-b"
                class="space-y-2"
                data-test="household-returns-qtt-b"
              >
                <p class="text-sm">
                  <WholeText :text="w(qtt.sectionB.words)" />
                </p>
                <!-- task hh6 (hh4 follow-up 7): the stock ledger's items only. -->
                <p
                  v-if="qtt.sectionB.note"
                  class="text-xs text-text-muted"
                  data-test="household-returns-qtt-b-note"
                >
                  <WholeText :text="w(qtt.sectionB.note)" />
                </p>
                <p
                  v-if="!qtt.sectionB.rows.length"
                  class="text-sm text-text-muted"
                  data-test="household-returns-qtt-b-none"
                >
                  {{
                    qtt.sectionB.ledgerOnly
                      ? t('householdReturns.qtt.noStockLedger', {
                          amount: money(qtt.sectionB.ledgerOnly.stockAccounts),
                          date: qtt.sectionB.ledgerOnly.asOf,
                        })
                      : t('householdReturns.qtt.noStock')
                  }}
                </p>
                <table v-else class="tbl tbl-cards tbl-cards-wide" role="table">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader" class="th-wrap">
                        {{ bCol('item') }}
                      </th>
                      <th
                        v-for="k in B_FIGURES"
                        :key="k"
                        role="columnheader"
                        class="num th-wrap"
                      >
                        {{ bCol(k) }}
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <tr
                      v-for="r in qtt.sectionB.rows"
                      :key="r.no"
                      role="row"
                      data-test="household-returns-qtt-b-row"
                    >
                      <td role="cell" class="hh-ret-wrap">
                        {{ r.no }}. {{ r.item }}
                      </td>
                      <td
                        v-for="k in B_FIGURES"
                        :key="k"
                        role="cell"
                        class="num hh-ret-fig"
                        :data-label="bCol(k)"
                      >
                        {{ money(r[k]) }}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot role="rowgroup">
                    <tr role="row" class="font-semibold">
                      <td role="cell">
                        {{ t('householdReturns.qtt.bTotal') }}
                      </td>
                      <td
                        v-for="k in B_FIGURES"
                        :key="k"
                        role="cell"
                        class="num hh-ret-fig"
                        :data-label="bCol(k)"
                      >
                        [{{ qtt.sectionB.totals[k].code }}]
                        {{ money(qtt.sectionB.totals[k].value) }}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div v-if="qttNotCovered">
              <Button
                variant="ghost"
                size="sm"
                :aria-expanded="qttCoveredOpen ? 'true' : 'false'"
                aria-controls="household-returns-qtt-not-covered"
                data-test="household-returns-not-covered-toggle"
                @click="qttCoveredOpen = !qttCoveredOpen"
                >{{ t('householdReturns.notCovered') }}</Button
              >
              <p
                v-show="qttCoveredOpen"
                id="household-returns-qtt-not-covered"
                class="text-sm text-text-muted"
                data-test="household-returns-not-covered"
              >
                <WholeText :text="w(qttNotCovered.words)" />
              </p>
            </div>
          </template>
        </template>
      </section>
    </template>

    <Notice level="note" data-test="household-returns-reading"
      ><WholeText :text="w(card.reading)"
    /></Notice>
  </Card>
</template>

<style>
.hh-ret {
  overflow-wrap: anywhere;
}
.hh-ret-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.75rem;
}
.hh-ret-list {
  display: grid;
  gap: 0.25rem;
}
.hh-ret-entry {
  display: grid;
  grid-template-columns: minmax(9rem, auto) 1fr auto;
  gap: 0 0.75rem;
  align-items: baseline;
  padding: 0.25rem 0;
  border-bottom: 1px solid var(--color-border-subtle);
}
.hh-ret-missing {
  grid-column: 2 / -1;
}
.hh-ret-open {
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.hh-ret-open[aria-current='true'] {
  font-weight: 700;
  text-decoration: none;
}
.hh-ret-open[aria-current='true']::before {
  content: '▸ ';
}
.hh-ret-due {
  white-space: nowrap;
}
.hh-ret-fig {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
/* verdict-v1 S2-2, PUX hh3 ask 2 S2-1: as cards (below 640 px) a cell
   carries its column's label ("[16] Doanh thu được trừ …:") in ::before,
   which inherits the cell's nowrap: the label wraps, the figure doesn't. */
@media (max-width: 639px) {
  .hh-ret-fig::before {
    white-space: normal;
  }
}
.hh-ret-wrap {
  overflow-wrap: anywhere;
}
/* hh6 item 7 (Product/UX S2, issue 135): 01/CNKD's group column. The table
   is cards up to 767 px (`tbl-cards-md`); from 768 px the group column keeps
   7.5 rem, so a group's name wraps in a few lines, not two letters a line,
   while the five figure columns' headings wrap instead. */
@media (min-width: 768px) {
  .hh-ret-group {
    min-width: 7.5rem;
  }
  /* Product/UX hh6 ask 1 S3-1: the card's `overflow-wrap: anywhere` let
     the headings split inside words once the group column kept its floor;
     whole words (measured: 0 split words, shorter headings). Not below
     768, where the header row is hidden. */
  .hh-ret-cnkd thead th {
    overflow-wrap: break-word;
  }
}
/* Task ga8 follow-up (Product/UX ga8 ask 5): the bank list's headings split
   inside words ("Acco/unt", "(ledg/er)") in en at 640–1024 under the
   card's `overflow-wrap: anywhere`; whole words, as 01/CNKD's (hh6 S3-1).
   Below that the header row is hidden. */
.hh-ret-bank thead th {
  overflow-wrap: break-word;
}
.hh-ret-header {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.125rem 1rem;
  font-size: 0.875rem;
}
.hh-ret-header dt {
  color: var(--color-text-muted);
}
/* issue 136 (Product/UX hh4 Q3, S3-2): Section A hugs its content, so
   each amount sits by its code; the note row wraps at the table's width
   and never widens it. */
.hh-qtt {
  width: auto;
  max-width: 100%;
}
/* Product/UX hh4 ask 2 S3-2: beats .tbl td's padding (0,1,1). */
.tbl td.hh-qtt-sub {
  padding-left: 1.5rem;
}
.hh-qtt-note {
  display: block;
  width: 0;
  min-width: 100%;
  white-space: normal;
}
.hh-ret[aria-busy='true'] .hh-ret-opened {
  opacity: 0.6;
}
@media (max-width: 479px) {
  .hh-ret-entry {
    grid-template-columns: 1fr;
  }
  .hh-ret-open {
    display: block;
    padding: 0.5rem 0;
  }
  .hh-ret-missing {
    grid-column: auto;
  }
}
</style>
