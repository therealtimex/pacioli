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
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { session, t } from '../lib/session';
import { amt, day, when } from '../lib/format';
import { wordsIn } from '../lib/household';
import { percentText } from '../lib/householdTax';
import {
  CNKD_DRAWN,
  NOTE_PLACES,
  zeroColumns,
  type CnkdCells,
  type CnkdReturn,
  type HouseholdReturnsCard,
  type ReturnEntry,
  type ReturnNote,
  type TknReturn,
} from '../lib/householdReturns';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';

const props = withDefaults(
  defineProps<{
    card: HouseholdReturnsCard;
    /** The owner's sign-in: the links to fix what is missing. */
    canEdit?: boolean;
    /** A return read in progress (the list stays, the opened part dims). */
    busy?: boolean;
  }>(),
  { canEdit: false, busy: false }
);
const emit = defineEmits<{
  /** The owner's link to the tax card's sector groups form (S3-5). */
  (e: 'groups'): void;
}>();

const route = useRoute();
const lang = computed(() => session.lang);
const w = (x: { en: string; vi: string; pl: string }) => wordsIn(x, lang.value);
const money = (v: string | null) => (v === null ? '—' : amt(v, 'VND'));

const cal = computed(() => props.card.calendar);
const entries = computed(() => cal.value?.entries ?? []);
const openedEntry = computed(
  () => entries.value.find((e) => e.key === props.card.openedKey) ?? null
);
const isBank = computed(
  () => !!props.card.openedKey?.endsWith('-bkstk')
);
const ret = computed(() => (isBank.value ? null : props.card.opened));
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
    if (before === undefined || now === before) return;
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
    <h2 class="text-lg font-semibold" data-test="household-returns-heading">
      {{ t('householdReturns.title', { year: String(card.year) }) }}
    </h2>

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
      {{ w(card.tableOnly) }}
    </p>

    <p v-if="card.refused" data-test="household-returns-refused">
      {{ w(card.refused.words) }}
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
            :aria-current="e.key === card.openedKey ? 'true' : undefined"
            data-test="household-returns-open"
            >{{ w(e.period.words) }} · {{ e.form }}</router-link
          >
          {{ ' ' }}
          <span class="hh-ret-name">{{ w(e.formWords) }}</span>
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
            >{{ bankEntryMissing(e) }}</span
          >
        </li>
      </ul>
      <p
        v-if="noEarlyReturn"
        class="text-sm text-text-muted"
        data-test="household-returns-no-early"
      >
        {{ noEarlyReturn }}
      </p>

      <section
        v-if="isBank || ret"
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
          {{ openedHeading }}
        </h3>

        <!-- 01/BK-STK: the bank list -->
        <template v-if="isBank">
          <p v-if="!bank.rows.length" data-test="household-returns-bank-none">
            {{ w(bank.words) }}
          </p>
          <template v-else>
            <p class="text-sm">{{ w(bank.words) }}</p>
            <table
              class="tbl tbl-cards tbl-cards-wide"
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
                    {{ w(r.statusWords) }}
                    <span
                      v-if="setLine(r)"
                      class="block text-xs text-text-muted"
                      data-test="household-returns-bank-set"
                      >{{ setLine(r) }}</span
                    >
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
                  >({{ w(ret.due.basisWords) }})</span
                >
              </dd>
            </template>
          </dl>

          <p v-if="reasonNote" data-test="household-returns-none">
            {{ w(reasonNote.words) }}
          </p>

          <Notice
            v-if="noGroup || failing.length"
            level="attention"
            data-test="household-returns-attention"
          >
            <p v-if="noGroup" data-test="household-returns-no-group">
              {{ w(noGroup.words) }}
            </p>
            <p
              v-for="d in failing"
              :key="d.key"
              data-test="household-returns-tie"
              :data-check="d.id"
            >
              {{ d.text }}
            </p>
            <template v-if="canEdit && noGroup" #action>
              <Button
                variant="outline"
                size="sm"
                data-test="household-returns-groups"
                @click="emit('groups')"
                >{{ t('householdReturns.toGroups') }}</Button
              >
            </template>
          </Notice>

          <Notice
            v-for="n in aboveNotes"
            :key="n.key"
            level="note"
            data-test="household-returns-note"
            :data-key="n.key"
            >{{ w(n.words) }}</Notice
          >

          <!-- 01/CNKD -->
          <template v-if="cnkd">
            <table
              v-if="cnkd.rows.length"
              class="tbl tbl-cards tbl-cards-wide"
              role="table"
              data-test="household-returns-cnkd"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" class="th-wrap">
                    {{ t('householdReturns.col.group') }}
                  </th>
                  <th
                    v-for="k in drawn"
                    :key="k"
                    role="columnheader"
                    class="num th-wrap"
                    :data-col="k"
                  >
                    {{ colHead(k) }}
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
                    <td role="cell" class="hh-ret-wrap">{{ groupCell(r) }}</td>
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
                      {{ w(leasingNote.words) }}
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
                  <td role="cell">
                    {{ cnkd.totals.total.code }} {{ w(cnkd.totals.total) }}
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
                  <td role="cell">
                    {{ cnkd.totals.exempted.code }}
                    {{ w(cnkd.totals.exempted) }}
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
                  <td role="cell">
                    {{ cnkd.totals.due.code }} {{ w(cnkd.totals.due) }}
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
                    {{ l.line }} ({{ l.group }}) {{ w(l.words) }}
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
                    {{ tkn.agents.line }} {{ w(tkn.agents.words) }}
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
                  <td role="cell">{{ tkn.total.code }} {{ w(tkn.total) }}</td>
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
                {{ w(givenBackNote.words) }}
              </p>
            </div>
          </template>

          <Notice
            v-for="n in belowNotes"
            :key="n.key"
            level="note"
            data-test="household-returns-note"
            :data-key="n.key"
            >{{ w(n.words) }}</Notice
          >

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
              {{ w(notCovered.words) }}
            </p>
          </div>
        </template>
      </section>
    </template>

    <Notice level="note" data-test="household-returns-reading">{{
      w(card.reading)
    }}</Notice>
  </Card>
</template>

<style>
.hh-ret {
  overflow-wrap: anywhere;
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
.hh-ret-header {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.125rem 1rem;
  font-size: 0.875rem;
}
.hh-ret-header dt {
  color: var(--color-text-muted);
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
