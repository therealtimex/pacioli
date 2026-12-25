<script setup lang="ts">
/**
 * #21: a till session's section, as the approval core stores it in the
 * batch summary (`summary.till`), computed from the item snapshots and the
 * signed counts alone (lead's decision 1). Shown above the batch summary on
 * the approval page, on the session's page, and (marked as a preview) on
 * the closing page before the request. Its own sums are checked on the
 * page (lib/till.ts sectionProblems): a section that doesn't add up is
 * shown with a warning, never corrected.
 */
import { computed } from 'vue';
import {
  countLines,
  countTotal,
  minus,
  openingLineOf,
  outsideBooks,
  plus,
  sectionProblems,
  magnitude,
  sign,
  tillLabel,
  type TillSection,
} from '../../lib/till';
import { session, t, tn } from '../../lib/session';
import { splitAround } from '../../lib/association';
import { amt, num, when } from '../../lib/format';
import Alert from '../ui/Alert.vue';
import OutsideBooks from './OutsideBooks.vue';
import Card from '../ui/Card.vue';

const props = defineProps<{
  section: TillSection;
  /** stored: on an approval; preview: before the request. */
  source: 'stored' | 'preview';
  /**
   * #73 (lead r127): show the opening against the till's last close (the
   * batch page; the session's page has its own line above).
   */
  opening?: boolean;
  /** The page says above what is to be made again and recorded. */
  outsideSaid?: boolean;
  /**
   * #97 (lead): the till's notes, to tell a count by total from a count by
   * note. The page reads them (lib/useTillNotes; ui r140: the card reads
   * nothing, so the gallery draws it). Not given or unreadable: a count of
   * one row counted once reads as a total (lib/till.ts countLines).
   */
  denominations?: string[] | null;
}>();

const s = computed(() => props.section);
const notes = computed(() => props.denominations ?? null);
/**
 * #97 v2 (Product/UX S4 3): the counts' disclosure says what it holds: "The
 * count" when both were counted as a total, and a total's amount isn't
 * repeated under it.
 */
const lines = computed(() => ({
  opening: countLines(s.value.openingCount, notes.value),
  closing: countLines(s.value.closingCount, notes.value),
}));
const onlyTotal = (l: ReturnType<typeof countLines>) =>
  l.length === 1 && l[0].kind === 'total';
const allTotals = computed(
  () => onlyTotal(lines.value.opening) && onlyTotal(lines.value.closing)
);
const cur = computed(() => s.value.currency);
/**
 * Finding AN (v0.4.59): the cash-out entered on its own is a link to its
 * page, where it stands, for whoever may open a document (not a cashier).
 */
const ENTRY = '\u0000ENTRY\u0000';
const cashOutLeftParts = computed(() => {
  const left = s.value.cashOutLeft;
  if (!left) return null;
  const [before, after] = splitAround(
    t('till.section.cashOutLeft', {
      amount: amt(left.amount, cur.value),
      account: left.account,
      entry: ENTRY,
    }),
    ENTRY
  );
  return { before, after, entry: left.entry };
});
const linksDocuments = computed(() => session.role !== 'cashier');
const outdated = computed(() =>
  (s.value.pointsReturns ?? []).some((r) => r.stillCounted)
);
const problems = computed(() => sectionProblems(s.value));
const openingLine = computed(() =>
  props.opening
    ? openingLineOf(s.value, (x: string) => amt(x, cur.value))
    : null
);
const diffKey = computed(() =>
  sign(s.value.difference) > 0
    ? 'till.section.over'
    : sign(s.value.difference) < 0
    ? 'till.section.short'
    : 'till.section.even'
);
const absDiff = computed(() =>
  sign(s.value.difference) < 0
    ? minus('0', s.value.difference)
    : s.value.difference
);
const cashTaken = computed(() =>
  s.value.byMethod
    .filter((m) => m.type === 'Cash')
    .reduce((a, m) => ({ taken: plus(a.taken, m.taken), refunded: plus(a.refunded, m.refunded) }), {
      taken: '0',
      refunded: '0',
    })
);
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-3" data-test="till-section">
    <div class="space-y-1">
      <h2 class="font-semibold text-lg">
        {{
          t(
            source === 'preview' ? 'till.section.preview' : 'till.section.title'
          )
        }}
      </h2>
      <p class="text-sm text-text-muted">
        {{
          t('till.section.who', {
            session: s.session,
            till: tillLabel(s.till),
            cashier: s.cashier,
          })
        }}
      </p>
      <p class="text-sm text-text-muted tnum">
        {{
          t('till.section.when', {
            from: when(s.openedAt),
            to: when(s.closedAt),
          })
        }}
      </p>
      <p class="text-sm">
        {{
          t(
            source === 'preview'
              ? 'till.section.previewHelp'
              : 'till.section.fromSnapshots'
          )
        }}
      </p>
    </div>

    <Alert
      v-if="problems.length"
      tone="error"
      data-test="till-section-problems"
    >
      <p class="font-bold">⚠ {{ t('till.problem.title') }}</p>
      <ul class="list-disc pl-5">
        <li v-for="p in problems" :key="p">{{ t(p) }}</li>
      </ul>
    </Alert>

    <!-- Task lp1 (issue 180): figures from before a return was discarded
         don't say how the count stands now. -->
    <p
      v-if="!outdated"
      class="text-lg font-semibold tnum"
      :class="{ 'text-status-warn-fg': sign(s.difference) !== 0 }"
      data-test="till-section-difference"
    >
      {{ t(diffKey, { amount: amt(absDiff, cur) }) }}
    </p>

    <!-- Task lp1 (issue 180): why it is short, read from the session. -->
    <p
      v-for="r in s.pointsReturns ?? []"
      :key="r.invoice"
      class="tnum text-status-warn-fg"
      :class="r.stillCounted ? 'font-semibold' : 'text-sm'"
      data-test="till-section-points-return"
    >
      {{
        t(
          r.stillCounted
            ? 'till.section.pointsReturnCounted'
            : `till.section.${r.overSale ? 'overReturn' : 'pointsReturn'}${
                sign(r.inCash) > 0 ? '' : 'NotCash'
              }`,
          {
            invoice: r.invoice,
            sale: r.returnAgainst,
            paid: amt(r.paidBack, cur),
            over: amt(r.tooMuch, cur),
            cash: amt(r.inCash, cur),
          }
        )
      }}
    </p>

    <OutsideBooks
      v-if="!outsideSaid"
      :rows="outsideBooks(s.pointsReturns ?? [])"
      :currency="cur"
    />

    <!-- #73 (lead r127): the opening against the till's last close, read
         from the session (agent r155), not part of the signed section. -->
    <p
      v-if="openingLine"
      class="text-sm tnum"
      :class="
        openingLine.tone === 'differs'
          ? 'text-status-warn-fg font-semibold'
          : 'text-text-muted'
      "
      data-test="till-section-opening"
      :data-tone="openingLine.tone"
    >
      {{ openingLine.words }}
    </p>

    <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
      <div class="flex justify-between gap-4">
        <dt class="text-text-muted">{{ t('till.section.sales') }}</dt>
        <dd class="tnum" data-test="till-section-sales">
          {{ tn('till.section.salesCount', s.sales.count) }} ·
          {{ amt(s.sales.total, cur) }}
        </dd>
      </div>
      <div class="flex justify-between gap-4">
        <dt class="text-text-muted">{{ t('till.section.returns') }}</dt>
        <dd class="tnum" data-test="till-section-returns">
          {{ tn('till.section.returnsCount', s.returns.count) }} ·
          {{ amt(s.returns.total, cur) }}
        </dd>
      </div>
      <div class="flex justify-between gap-4">
        <dt class="text-text-muted">{{ t('till.section.discounts') }}</dt>
        <dd class="tnum">{{ amt(s.discounts, cur) }}</dd>
      </div>
      <div class="flex justify-between gap-4">
        <dt class="text-text-muted">{{ t('till.section.taxes') }}</dt>
        <dd class="tnum">{{ amt(s.taxes, cur) }}</dd>
      </div>
      <!-- r29: the taxes per tax account (the tie's tax rows). -->
      <div
        v-for="tx in s.taxesByAccount ?? []"
        :key="tx.account"
        class="flex justify-between gap-4 pl-4 text-text-muted"
        data-test="till-section-tax-account"
      >
        <dt class="break-words">{{ tx.account }}</dt>
        <dd class="tnum">{{ amt(tx.amount, cur) }}</dd>
      </div>
    </dl>
    <!-- Issue 201 (Product/UX S3-2): the loyalty rows together, in the first
         column, whatever the number of tax rows above; both in points. -->
    <dl
      class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm"
      data-test="till-section-loyalty"
    >
      <div
        class="flex justify-between gap-4 sm:col-start-1"
        data-test="till-section-points-redeemed"
      >
        <dt class="text-text-muted">{{ t('till.section.loyalty') }}</dt>
        <dd class="tnum">
          {{
            t('till.section.loyaltyValue', {
              points: tn('till.points', Number(s.loyaltyRedeemed.points), {
                n: num(s.loyaltyRedeemed.points),
              }),
              amount: amt(s.loyaltyRedeemed.amount, cur),
            })
          }}
        </dd>
      </div>
      <!-- Issue 201: what the session's returns gave back. -->
      <div
        v-if="s.loyaltyReturned"
        class="flex justify-between gap-4 sm:col-start-1"
        data-test="till-section-points-back"
      >
        <dt class="text-text-muted">{{ t('till.section.loyaltyBack') }}</dt>
        <dd class="tnum">
          {{
            t('till.section.loyaltyValue', {
              points: tn('till.points', Number(s.loyaltyReturned.points), {
                n: num(s.loyaltyReturned.points),
              }),
              amount: amt(s.loyaltyReturned.amount, cur),
            })
          }}
        </dd>
      </div>
    </dl>

    <h3 class="font-semibold">{{ t('till.section.byMethod') }}</h3>
    <div class="overflow-x-auto">
      <table
        class="tbl tbl-cards"
        role="table"
        data-test="till-section-methods"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('till.col.method') }}</th>
            <th role="columnheader">{{ t('till.col.account') }}</th>
            <th class="num" role="columnheader">{{ t('till.col.taken') }}</th>
            <th class="num" role="columnheader">
              {{ t('till.col.refunded') }}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr v-for="m in s.byMethod" :key="m.method" role="row">
            <td role="cell">{{ m.method }}</td>
            <td
              class="break-words"
              role="cell"
              :data-label="t('till.col.account')"
            >
              {{ m.account }}
            </td>
            <td class="num" role="cell" :data-label="t('till.col.taken')">
              {{ amt(m.taken, cur) }}
            </td>
            <td class="num" role="cell" :data-label="t('till.col.refunded')">
              {{ amt(m.refunded, cur) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <h3 class="font-semibold">{{ t('till.section.cash') }}</h3>
    <dl class="text-sm space-y-1 tnum" data-test="till-section-cash">
      <div class="flex justify-between gap-4">
        <dt>{{ t('till.section.opening') }}</dt>
        <dd>{{ amt(s.openingTotal, cur) }}</dd>
      </div>
      <div class="flex justify-between gap-4">
        <dt>{{ t('till.section.cashTaken') }}</dt>
        <dd>+ {{ amt(cashTaken.taken, cur) }}</dd>
      </div>
      <div class="flex justify-between gap-4">
        <dt>{{ t('till.section.cashRefunded') }}</dt>
        <dd>− {{ amt(cashTaken.refunded, cur) }}</dd>
      </div>
      <div
        class="
          flex
          justify-between
          gap-4
          border-t border-border
          pt-1
          font-medium
        "
      >
        <dt>{{ t('till.section.expected') }}</dt>
        <dd data-test="till-section-expected">
          {{ amt(s.expectedCash, cur) }}
        </dd>
      </div>
      <div class="flex justify-between gap-4">
        <dt>{{ t('till.section.closing') }}</dt>
        <dd data-test="till-section-closing">{{ amt(s.closingTotal, cur) }}</dd>
      </div>
      <div
        class="
          flex
          justify-between
          gap-4
          border-t border-border
          pt-1
          font-semibold
        "
        :class="{ 'text-status-warn-fg': sign(s.difference) !== 0 }"
      >
        <dt>{{ t('till.section.difference') }}</dt>
        <dd>{{ amt(s.difference, cur) }}</dd>
      </div>
    </dl>
    <p v-if="s.overShort" class="text-sm" data-test="till-section-over-short">
      {{
        t(
          sign(s.difference) > 0
            ? 'till.section.entryOver'
            : 'till.section.entryShort',
          {
            amount: amt(magnitude(s.overShort.amount), cur),
            account: s.overShort.account,
          }
        )
      }}
    </p>
    <p v-if="s.cashOut" class="text-sm" data-test="till-section-cash-out">
      {{
        t('till.section.cashOut', {
          amount: amt(s.cashOut.amount, cur),
          account: s.cashOut.account,
        })
      }}
    </p>
    <p
      v-if="s.cashOutLeft"
      class="text-sm"
      data-test="till-section-cash-out-left"
    >
      <template v-if="cashOutLeftParts"
        >{{ cashOutLeftParts.before }}
        <router-link
          v-if="linksDocuments"
          :to="{
            name: 'document',
            params: {
              schemaName: 'JournalEntry',
              name: cashOutLeftParts.entry,
            },
          }"
          class="link"
          data-test="till-section-cash-out-entry"
          >{{ cashOutLeftParts.entry }}</router-link
        ><template v-else>{{ cashOutLeftParts.entry }}</template
        >{{ cashOutLeftParts.after }}</template
      >
    </p>
    <ul
      v-if="s.cashOutBefore?.length"
      class="text-sm"
      data-test="till-section-cash-out-before"
    >
      <li v-for="b in s.cashOutBefore" :key="b.at + b.account + b.amount">
        {{
          t('till.section.cashOutBefore', {
            amount: amt(b.amount, cur),
            account: b.account,
            at: when(b.at),
          })
        }}
      </li>
    </ul>

    <details class="text-sm">
      <summary class="link cursor-pointer">
        {{ t(allTotals ? 'till.section.countsTotal' : 'till.section.counts') }}
      </summary>
      <div class="grid gap-4 sm:grid-cols-2 mt-2">
        <table
          v-for="c in [
            {
              key: 'till.section.opening',
              count: s.openingCount,
              lines: lines.opening,
            },
            {
              key: 'till.section.closing',
              count: s.closingCount,
              lines: lines.closing,
            },
          ]"
          :key="c.key"
          class="tbl"
        >
          <caption class="text-left font-medium">
            {{
              t(c.key)
            }}
          </caption>
          <tbody>
            <tr
              v-for="(d, i) in c.lines"
              :key="i"
              :data-test="
                d.kind === 'total' ? 'till-section-count-total' : undefined
              "
            >
              <td v-if="d.kind === 'total'" class="tnum">
                {{ t('till.count.asTotal', { amount: amt(d.amount, cur) }) }}
              </td>
              <td v-else class="tnum">
                {{ amt(d.denomination, cur) }} × {{ d.count }}
              </td>
            </tr>
          </tbody>
          <tfoot v-if="!onlyTotal(c.lines)">
            <tr>
              <td class="tnum font-medium">
                {{ amt(countTotal(c.count), cur) }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </details>
  </Card>
</template>
