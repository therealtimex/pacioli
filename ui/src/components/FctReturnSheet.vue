<script setup lang="ts">
/**
 * issue 109 (task vn11; Product/UX vn11 ask 5): a month of the contractor
 * tax return, 01/NTNN, on screen (pages/ContractorReturn.vue). The paper is
 * FctReturnForm.
 *
 * - The month's tax first, and in the same box whatever makes it less than
 *   whole: a contractor left out, books that differ, tax with no contractor
 *   (S2-1). It's "the tax for the month", not "to pay": the page doesn't
 *   know what was paid. With nobody decided there is no figure at all.
 *   Under its heading, that the form is declared for each payment and when
 *   it is due: an owner who reads a month's total may wait for its end.
 *   Reinsurers are named there in ordinary text: another form's.
 * - A block for each contractor with something in the month, the form's
 *   columns (5) to (14) a line each (S3-1), the kind of work with the rates
 *   (S3-2), and a line when the terms changed after the month (S3-6).
 * - To look at: what can change the figures first, then suppliers not
 *   marked, five and "Show all" (S3-4). It stays in an empty month (S3-3).
 * - vn11 (Product/UX ask 16): which payment a tax entry is for. On a
 *   payment's page, the question in its own section under the box (the
 *   owner's), and, once linked, line B beside the ledger tie with Change in
 *   place (S3-1). On a month, a linked payment's line says where its tax
 *   is (S3-2); a link that moved an entry between months is named in that
 *   contractor's block, at the attention level, since the owner may have
 *   filed (C, D); a contractor with nothing left but the entry that moved
 *   out gets the note alone; a link that no longer holds is an amber line
 *   at the top, leading to its payment's page (S3-3).
 */
import { computed, nextTick, ref } from 'vue';
import { session, t, tn } from '../lib/session';
import { amt, day } from '../lib/format';
import { percentWords, runWords, termsLink } from '../lib/fctTerms';
import {
  ACCOUNTANT,
  BY_MONTH_ID,
  differing,
  differKey,
  inDoubt,
  inReturn,
  isEmptyMonth,
  leftOut,
  maybeReinsurers,
  nothingPaid,
  onOtherForm,
  payKey,
  goodsIssues,
  nextKey,
  rowsOf,
  POSSIBLE_SHOWN,
  sameMoney,
  tieLines,
  type FctReturn,
  type FctFormRow,
  type FctReturnContractor,
} from '../lib/fctReturn';
import {
  entryParts,
  linkedHere,
  stillOpen,
  movedFor,
  movedWords,
  onlyMovedOut,
  questionFor,
  staleFor,
  type LinkOutcome,
} from '../lib/fctTaxLink';
import type { DocRef, FctLink } from '../lib/fctReturn';
import FctLinkQuestion from './FctLinkQuestion.vue';
import FctNoFigures from './FctNoFigures.vue';
import FctPaymentLines from './FctPaymentLines.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  ret: FctReturn;
  /** The company's today: whether a due date has passed. */
  today: string;
  /** The owner decides terms; a named approver reads who does. */
  owner: boolean;
  /** Terms changed after the month ended: by party, the day. */
  changed: Map<string, string>;
  /** Whether any supplier is marked as a contractor. */
  anyMarked: boolean;
  /** For an empty month: the latest with something in it, or null. */
  latest: string | null;
  /** What the last link saved said, kept across the reload. */
  linkNotice?: { words: string; to?: DocRef; period?: string } | null;
}>();
const emit = defineEmits<{
  (e: 'linkSaved', party: string, outcomes: LinkOutcome[]): void;
}>();

const month = (m: string) => runWords({ from: m, to: m }, session.lang, t);
const money = (v: string, currency = props.ret.currency) =>
  `${amt(v, currency)} ${currency}`;
const list = (names: string[]) => names.join(', ');

const blocks = computed(() => inReturn(props.ret));
const out = computed(() => leftOut(props.ret));
const differs = computed(() => differing(props.ret));
/** One payment's return: what's of the whole month isn't said. */
const one = computed(() => props.ret.payment ?? null);
const noFigures = computed(() => props.ret.unlinked ?? []);
const loose = computed(() =>
  one.value ? [] : props.ret.ledger.unattributed
);
const reinsurers = computed(() => maybeReinsurers(props.ret));
const elsewhere = computed(() => onOtherForm(props.ret));
const byMonth = computed(() => props.ret.declareByMonth.inForce);
const empty = computed(() => isEmptyMonth(props.ret));
const idle = computed(() => (one.value ? [] : nothingPaid(props.ret)));
/** When the payment's return is due: its own day, or the month's. */
const dueWords = computed(() => {
  if (!one.value) return '';
  const p = { date: day(one.value.dueOn), month: month(props.ret.period) };
  return byMonth.value
    ? t('fctReturn.payment.byMonth', p)
    : t(
        one.value.dueOn < props.today
          ? 'fctReturn.payment.wasDue'
          : 'fctReturn.payment.due',
        p
      );
});

const ID = 'fct-return';
const idOf = (party: string) =>
  `${ID}-${encodeURIComponent(party).replace(/%/g, '_')}`;
async function focus(id: string) {
  await nextTick();
  if (typeof document === 'undefined') return;
  const el = document.getElementById(id);
  el?.scrollIntoView?.({ block: 'start' });
  el?.focus();
}

/* ---- vn11: which payment a tax entry is for ---- */
/** The question under the box: the owner's, never by month. */
const asking = (party: string) =>
  props.owner && !byMonth.value ? questionFor(props.ret, party) : [];
/** Line B's Change, open for this contractor. */
const changing = ref<string | null>(null);
/**
 * What Change offers: the entries linked here, and those linked to no
 * payment yet, each on its saved choice (Product/UX ask 17 S2-1). An entry
 * left at "Neither, or not sure" is answered here later; once this payment
 * has figures, the question above is gone. Entries linked to another
 * payment are that payment's to change.
 */
const changeEntries = (party: string) =>
  questionFor(props.ret, party).filter(
    (e) =>
      one.value && (!e.linkedTo || payKey(e.linkedTo) === payKey(one.value))
  );
const bId = (party: string) => `${idOf(party)}-linked`;
const changeId = (party: string) => `${idOf(party)}-link-change`;
const changeForm = ref<InstanceType<typeof FctLinkQuestion>[]>([]);
async function openChange(party: string) {
  changing.value = party;
  await nextTick();
  changeForm.value[0]?.focusFirst();
}
async function closeChange(party: string) {
  changing.value = null;
  await focus(changeId(party));
}
function linkSaved(party: string, outcomes: LinkOutcome[]) {
  changing.value = null;
  emit('linkSaved', party, outcomes);
}
const bParts = (l: FctLink) =>
  entryParts(
    (entry) =>
      t('fctReturn.link.b', {
        entry,
        date: l.savedOn ? day(l.savedOn) : t('fctReturn.link.someDay'),
      }),
    l.withholding.name
  );
/** Line B: the contractor's entries still linked to no payment (S3-2). */
const openWords = (party: string) =>
  t('fctReturn.link.stillOpen', {
    names: stillOpen(props.ret, party)
      .map((e) => e.withholding.name)
      .join(', '),
  });
/** A moved entry, in that contractor's block (C, D). */
const movedLine = (l: FctLink, way: 'in' | 'out') =>
  movedWords(l, way, { t, day, month });
const movedOnly = computed(() =>
  one.value
    ? []
    : onlyMovedOut(
        props.ret,
        blocks.value.map((c) => c.party)
      )
);
/** Links that no longer hold, at the top: on a month, or with no box. */
const lostLinks = computed(() =>
  (props.ret.taxLinks?.stale ?? []).filter(
    (l) => !one.value || !noFigures.value.some((c) => c.party === l.party)
  )
);
const lostWords = (l: (typeof lostLinks.value)[number]) =>
  t('fctReturn.link.lost', {
    date: l.savedOn ? day(l.savedOn) : t('fctReturn.link.someDay'),
    entry: l.withholding.name,
    payment: l.payment.name,
    why: t(`fctReturn.link.why.${l.reason}`, {
      entry: l.withholding.name,
      payment: l.payment.name,
      party: l.party,
    }),
  });

const missingWords = (missing: string[]) =>
  missing.map((k) => t(`fctReturn.missing.${k}`)).join(', ');
const link = (party: string) =>
  termsLink(
    party,
    props.ret.period,
    'contractor-return',
    one.value ? payKey(one.value) : undefined
  );
const documentAt = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});

interface Line {
  n: string;
  label: string;
  value: string;
  about?: string;
  strong?: boolean;
}
/** Columns (7) to (14), a line each; (5) and (6) are in the template. */
function linesOf(
  c: FctReturnContractor,
  { part, columns: k }: FctFormRow
): Line[] {
  const percent = (n: number) => percentWords(n, session.lang);
  const goods = part === 'goods';
  return [
    {
      n: '7',
      label: t('fctReturn.col.7'),
      value: amt(k['7'], props.ret.currency),
      about: c.priceIncludesTax ? undefined : t('fctReturn.grossedUp'),
    },
    {
      n: '8',
      label: t('fctReturn.col.8'),
      value: percent(k['8']),
      about: goods
        ? t('fctGoods.noVat')
        : t(`fctTerms.vat.${c.vatGroup}.name`),
    },
    {
      n: '9',
      label: t('fctReturn.col.9'),
      value: amt(k['9'], props.ret.currency),
    },
    {
      n: '10',
      label: t('fctReturn.col.10'),
      value: amt(k['10'], props.ret.currency),
    },
    {
      n: '11',
      label: t('fctReturn.col.11'),
      value: percent(k['11']),
      about: goods ? t('fctGoods.goods') : t(`fctTerms.cit.${c.citLine}.name`),
    },
    {
      n: '12',
      label: t('fctReturn.col.12'),
      value: amt(k['12'], props.ret.currency),
    },
    {
      n: '13',
      label: t('fctReturn.col.13'),
      value: amt(k['13'], props.ret.currency),
    },
    {
      n: '14',
      label: t('fctReturn.col.14'),
      value: amt(k['14'], props.ret.currency),
      strong: true,
    },
  ];
}
interface RowCard {
  part: 'whole' | FctFormRow['part'];
  row: FctFormRow | null;
}
/**
 * issue 382: the cards of a contractor. With goods on a row of their own, the
 * payments come first, whole: each is for both.
 */
const cardsOf = (c: FctReturnContractor) =>
  rowsOf(c).flatMap<RowCard>((row) =>
    row.part === 'services' && c.payments.length
      ? [{ part: 'whole' as const, row: null }, { part: row.part, row }]
      : [{ part: row.part, row }]
  );
/** issue 382: why a payment to them wasn't split into goods and services. */
const goodsWords = (party: string) =>
  goodsIssues(props.ret)
    .filter((i) => i.parties?.includes(party))
    .map((i) => t(`fctGoods.issue.${i.code}`));
/** The books against the form, a sentence for each tax that differs. */
function differWords(c: FctReturnContractor): string[] {
  const tie = tieLines(c, props.ret.currency);
  return (
    [
      ['vat', tie.vat, props.ret.ledger.vatAccount],
      ['cit', tie.cit, props.ret.ledger.citAccount],
    ] as const
  )
    .filter(([, x]) => !sameMoney(x.books, x.expected))
    .map(([tax, x, account]) =>
      t(`fctReturn.differs.${tax}`, {
        account,
        books: money(x.books, tie.currency),
        expected: money(x.expected, tie.currency),
      })
    );
}
function tiesWords(c: FctReturnContractor): string {
  const tie = tieLines(c, props.ret.currency);
  return t('fctReturn.ties', {
    vat: money(tie.vat.books, tie.currency),
    vatAccount: props.ret.ledger.vatAccount,
    cit: money(tie.cit.books, tie.currency),
    citAccount: props.ret.ledger.citAccount,
  });
}

/* ---- to look at ---- */
const ledgerCurrency = computed(
  () => props.ret.ledger.currency ?? props.ret.currency
);
const rateChanges = computed(() =>
  (props.ret.vndFrom?.documents ?? []).filter((d) => d.history.length > 1)
);
const showAll = ref(false);
const possible = computed(() =>
  one.value ? [] : props.ret.possibleContractors
);
const possibleShown = computed(() =>
  showAll.value ? possible.value : possible.value.slice(0, POSSIBLE_SHOWN)
);
async function showEvery() {
  showAll.value = true;
  await focus(`${ID}-possible-${POSSIBLE_SHOWN}`);
}
const anythingToLookAt = computed(
  () =>
    loose.value.length > 0 ||
    props.ret.ledger.sharedEntries.length > 0 ||
    rateChanges.value.length > 0 ||
    possible.value.length > 0
);
</script>

<template>
  <div class="space-y-6" data-test="fct-return-sheet">
    <Notice
      v-if="lostLinks.length"
      level="attention"
      data-test="fct-return-lost-links"
    >
      <p v-for="l in lostLinks" :key="l.withholding.name">
        <WholeText :text="lostWords(l)" />
        <template
          v-if="l.payment.date && (!one || payKey(one) !== payKey(l.payment))"
          >{{ ' ' }}
          <router-link
            :to="{
              path: '/contractor-return',
              query: {
                period: l.payment.date.slice(0, 7),
                payment: payKey(l.payment),
              },
            }"
            class="link"
            data-test="fct-return-lost-to"
            >{{
              t('fctReturn.link.openOther', { name: l.payment.name })
            }}</router-link
          ></template
        >
      </p>
    </Notice>
    <section v-if="empty" class="space-y-1" data-test="fct-return-empty">
      <p>{{ t('fctReturn.empty', { month: month(ret.period) }) }}</p>
      <p v-if="!anyMarked" data-test="fct-return-none-marked">
        {{ t('fctReturn.noneMarked') }}{{ ' ' }}
        <router-link
          :to="{
            path: '/contractor-tax',
            query: { from: 'contractor-return', period: ret.period },
          }"
          class="link"
          >{{ t('fctReturn.openContractors') }}</router-link
        >
      </p>
      <p v-else-if="latest">
        <router-link
          :to="{ path: '/contractor-return', query: { period: latest } }"
          class="link"
          data-test="fct-return-latest"
          >{{ t('fctReturn.latest', { month: month(latest) }) }}</router-link
        >
      </p>
    </section>

    <!-- One payment without figures and nothing to total: the notices below
         are the answer, with the due date. -->
    <Card
      v-else-if="blocks.length || !noFigures.length"
      class="p-4 space-y-3"
      :aria-labelledby="`${ID}-total`"
      data-test="fct-return-total"
    >
      <h2 :id="`${ID}-total`" class="text-lg font-semibold">
        {{
          one
            ? t('fctReturn.payment.total')
            : t('fctReturn.total', { month: month(ret.period) })
        }}
      </h2>
      <div
        v-if="blocks.length || out.length"
        class="space-y-1 text-sm"
        data-test="fct-return-basis"
      >
        <template v-if="one">
          <p data-test="fct-return-one-due"><WholeText :text="dueWords" /></p>
          <p v-if="!byMonth">
            {{ t('fctReturn.payment.ifMonth')
            }}<template v-if="owner"
              >{{ ' ' }}
              <router-link
                :to="{
                  path: '/contractor-return',
                  query: { period: ret.period, to: 'declares' },
                }"
                class="link"
                data-test="fct-return-declares"
                >{{ t('fctReturn.declares') }}</router-link
              ></template
            >
          </p>
        </template>
        <p v-else-if="byMonth" data-test="fct-return-by-month">
          <WholeText
            :text="t('fctReturn.dueByMonth', { date: day(ret.dueOn) })"
          />
        </p>
        <template v-else>
          <p>
            {{ t('fctReturn.basis')
            }}<template v-if="blocks.length"
              >{{ ' ' }}{{ t('fctReturn.basisOpen') }}</template
            >
          </p>
          <p>
            <WholeText
              :text="t('fctReturn.basisMonth', { date: day(ret.dueOn) })"
            />{{ ' ' }}{{ t('fctReturn.basisMonthNot')
            }}<template v-if="owner"
              >{{ ' ' }}
              <a
                class="link"
                :href="`#${BY_MONTH_ID}`"
                data-test="fct-return-declares"
                @click.prevent="focus(BY_MONTH_ID)"
                >{{ t('fctReturn.declares') }}</a
              ></template
            >
          </p>
        </template>
        <p>{{ t('fctReturn.holiday') }}</p>
      </div>
      <p
        v-if="!blocks.length && !out.length"
        data-test="fct-return-only-elsewhere"
      >
        {{
          one
            ? t('fctReturn.payment.onlyElsewhere')
            : t('fctReturn.onlyElsewhere', { month: month(ret.period) })
        }}
      </p>
      <p v-else-if="!blocks.length" data-test="fct-return-no-total">
        {{ t(one ? 'fctReturn.payment.noTotal' : 'fctReturn.noTotal') }}
      </p>
      <dl v-else class="fct-total">
        <div data-test="fct-return-total-vat">
          <dt>{{ t('fctReturn.vat') }}</dt>
          <dd class="tnum whitespace-nowrap">{{ money(ret.totals['9']) }}</dd>
        </div>
        <div data-test="fct-return-total-cit">
          <dt>{{ t('fctReturn.cit') }}</dt>
          <dd class="tnum whitespace-nowrap">{{ money(ret.totals['13']) }}</dd>
        </div>
        <div class="font-semibold" data-test="fct-return-total-all">
          <dt>{{ t('fctReturn.sum') }}</dt>
          <dd class="tnum whitespace-nowrap">{{ money(ret.totals['14']) }}</dd>
        </div>
      </dl>
      <!-- Decided, so it's no warning (S3-7). -->
      <p
        v-if="elsewhere.length"
        class="text-sm"
        data-test="fct-return-elsewhere"
      >
        <WholeText
          :text="
            t('fctReturn.elsewhere', {
              names: list(elsewhere.map((c) => c.party)),
            })
          "
        />
      </p>
      <div
        v-if="
          out.length ||
          noFigures.length ||
          differs.length ||
          loose.length ||
          reinsurers.length
        "
        class="space-y-1 text-sm text-status-warn-fg"
        data-test="fct-return-not-whole"
      >
        <p v-if="out.length && blocks.length" data-test="fct-return-without">
          <WholeText
            :text="
              out.length > 2
                ? tn('fctReturn.withoutCount', out.length)
                : t('fctReturn.without', {
                    names: list(out.map((c) => c.party)),
                  })
            "
          />
        </p>
        <p v-for="c in noFigures" :key="c.party">
          <WholeText
            :text="t('fctReturn.withoutFigures', { party: c.party })"
          />
        </p>
        <p v-for="c in differs" :key="c.party" data-test="fct-return-differ">
          <WholeText :text="t(differKey(c), { party: c.party })" />
          {{ ' ' }}
          <a
            class="link"
            :href="`#${idOf(c.party)}`"
            :aria-label="t('fctReturn.seeFor', { party: c.party })"
            @click.prevent="focus(idOf(c.party))"
            >{{ t('fctReturn.see') }}</a
          >
        </p>
        <p v-if="loose.length" data-test="fct-return-loose">
          {{ t('fctReturn.loose', { account: ret.ledger.citAccount })
          }}{{ ' ' }}
          <a
            class="link"
            :href="`#${ID}-look`"
            @click.prevent="focus(`${ID}-look`)"
            >{{ t('fctReturn.see') }}</a
          >
        </p>
        <p
          v-for="c in reinsurers"
          :key="c.party"
          data-test="fct-return-reinsurer"
        >
          <WholeText :text="t('fctReturn.reinsurer', { party: c.party })" />
          {{ ' ' }}
          <router-link
            v-if="owner"
            :to="link(c.party)"
            class="link"
            :aria-label="t('fctReturn.answerFor', { party: c.party })"
            >{{ t('fctReturn.answer') }}</router-link
          >
        </p>
      </div>
    </Card>
    <p
      v-if="ret.vatCut && blocks.length"
      class="text-sm text-text-muted"
      data-test="fct-return-vat-cut"
    >
      {{ t('fctTerms.vatCut') }}
    </p>

    <template v-for="c in noFigures" :key="c.party">
      <FctNoFigures
        :of="c"
        :due="dueWords"
        :month="
          byMonth ? { period: ret.period, name: month(ret.period) } : undefined
        "
        :owner="owner"
        :offered="byMonth ? [] : questionFor(ret, c.party)"
        :stale="
          one ? staleFor(ret, one).filter((l) => l.party === c.party) : []
        "
      />
      <FctLinkQuestion
        v-if="one && asking(c.party).length"
        :party="c.party"
        :payment="one"
        :entries="asking(c.party)"
        :currency="ret.currency"
        :notice="linkNotice"
        @saved="(o) => linkSaved(c.party, o)"
      />
    </template>

    <Notice v-if="out.length" level="attention" data-test="fct-return-left-out">
      <p>{{ t('fctReturn.leftOut') }}</p>
      <ul class="mt-1 space-y-1">
        <li
          v-for="c in out"
          :key="c.party"
          :data-test="`fct-return-left-out-${c.party}`"
        >
          <WholeText
            :text="
              t('fctReturn.leftOutOne', {
                party: c.party,
                missing: missingWords(c.missing),
                paid: money(c.paid),
              })
            "
          />{{ ' ' }}
          <router-link
            v-if="owner"
            :to="link(c.party)"
            class="link font-semibold"
            :aria-label="t('fctReturn.decideFor', { party: c.party })"
            >{{ t('fctReturn.decide') }}</router-link
          >
          <FctPaymentLines
            v-if="!one"
            class="mt-1"
            :payments="c.payments"
            :period="ret.period"
            :currency="ret.currency"
            :today="today"
            :by-month="byMonth"
            plain
          />
        </li>
      </ul>
      <p v-if="!owner" class="mt-1" data-test="fct-return-owner-decides">
        {{ t('fctReturn.ownerDecides') }}
      </p>
    </Notice>

    <section
      v-for="c in blocks"
      :key="c.party"
      class="space-y-2"
      :aria-labelledby="idOf(c.party)"
      :data-test="`fct-return-block-${c.party}`"
    >
      <h2
        :id="idOf(c.party)"
        tabindex="-1"
        class="text-lg font-semibold wrap-anywhere"
      >
        <WholeText :text="c.party" />
      </h2>
      <Card
        v-for="r in cardsOf(c)"
        :key="r.part ?? 'all'"
        as="div"
        class="p-4"
        :data-test="r.part ? `fct-return-${r.part}` : undefined"
      >
        <h3 v-if="r.part" class="pb-2 font-semibold">
          {{ t(`fctGoods.${r.part}`) }}
        </h3>
        <dl class="fct-lines">
          <div v-if="r.row" data-col="5">
            <dt>
              <span class="fct-n">(5)</span>{{ ' ' }}{{ t('fctReturn.col.5') }}
            </dt>
            <dd class="tnum">{{ amt(r.row.columns['5'], ret.currency) }}</dd>
          </div>
          <div
            v-if="c.payments.length && (!r.part || !r.row)"
            data-col="6"
            class="fct-many"
          >
            <dt>
              <span class="fct-n">(6)</span>{{ ' ' }}{{ t('fctReturn.col.6') }}
            </dt>
            <dd>
              <template v-if="one">{{ day(one.date) }}</template>
              <FctPaymentLines
                v-else
                :payments="c.payments"
                :period="ret.period"
                :currency="ret.currency"
                :today="today"
                :by-month="byMonth"
                :withholdings="c.withholdings"
                :stale="ret.taxLinks?.stale ?? []"
              />
            </dd>
          </div>
          <div
            v-for="l in r.row ? linesOf(c, r.row) : []"
            :key="l.n"
            :data-col="l.n"
            :class="{ 'font-semibold': l.strong }"
          >
            <dt>
              <span class="fct-n">({{ l.n }})</span>{{ ' ' }}{{ l.label }}
              <span v-if="l.about" class="fct-about">{{ l.about }}</span>
            </dt>
            <dd class="tnum">{{ l.value }}</dd>
          </div>
        </dl>
      </Card>

      <Notice
        v-if="goodsWords(c.party).length"
        level="attention"
        data-test="fct-return-goods-whole"
      >
        <p v-for="words in goodsWords(c.party)" :key="words">{{ words }}</p>
      </Notice>
      <p v-if="c.ledger.ties" class="text-sm" data-test="fct-return-ties">
        <WholeText :text="tiesWords(c)" />
      </p>
      <p
        v-else-if="c.ledger.compared === false"
        class="text-sm"
        data-test="fct-return-not-compared"
      >
        <WholeText
          :text="
            t('fctReturn.payment.notCompared', {
              names: list((c.ledger.elsewhere ?? []).map((d) => d.name)),
            })
          "
        />
      </p>
      <Notice v-else level="attention" data-test="fct-return-differs">
        <p v-for="line in differWords(c)" :key="line">
          <WholeText :text="line" />
        </p>
        <p v-if="c.withholdings.length" class="mt-1">
          {{ t('fctReturn.withheldIn') }}{{ ' ' }}
          <template
            v-for="(d, i) in c.withholdings"
            :key="`${d.schemaName}/${d.name}`"
            ><template v-if="i">, </template
            ><router-link
              :to="documentAt(d.schemaName, d.name)"
              class="link wrap-anywhere"
              >{{ d.name }}</router-link
            ></template
          >
        </p>
        <p v-else class="mt-1">{{ t('fctReturn.withheldNowhere') }}</p>
        <p v-if="inDoubt(c)" class="mt-1" data-test="fct-return-in-doubt">
          {{ t(`${differKey(c)}Why`) }}
        </p>
        <!-- None for tax with no payment: the sentence above ends with it. -->
        <p v-if="nextKey(c)" class="mt-1" data-test="fct-return-differs-next">
          {{ t(nextKey(c)!) }}
        </p>
      </Notice>
      <div
        v-if="one && linkedHere(ret, c.party).length"
        :id="bId(c.party)"
        tabindex="-1"
        class="space-y-2 text-sm"
        data-test="fct-return-linked"
      >
        <p v-for="l in linkedHere(ret, c.party)" :key="l.withholding.name">
          <WholeText :text="bParts(l).before" />{{ ' '
          }}<router-link
            :to="documentAt(l.withholding.schemaName, l.withholding.name)"
            class="link"
            data-test="fct-return-linked-entry"
            ><WholeText :text="bParts(l).link" /></router-link
          ><template v-if="bParts(l).after"
            >{{ ' ' }}<WholeText :text="bParts(l).after"
          /></template>
        </p>
        <p
          v-if="stillOpen(ret, c.party).length"
          data-test="fct-return-linked-open"
        >
          <WholeText :text="openWords(c.party)" />
        </p>
        <Button
          v-if="owner && changing !== c.party && changeEntries(c.party).length"
          :id="changeId(c.party)"
          variant="outline"
          size="sm"
          :aria-label="t('fctReturn.link.changeFor', { name: one.name })"
          data-test="fct-return-linked-change"
          @click="openChange(c.party)"
          >{{ t('fctTerms.change') }}</Button
        >
        <FctLinkQuestion
          v-if="owner && changing === c.party"
          ref="changeForm"
          :party="c.party"
          :payment="one"
          :entries="changeEntries(c.party)"
          :currency="ret.currency"
          change
          @saved="(o) => linkSaved(c.party, o)"
          @close="closeChange(c.party)"
        />
      </div>
      <Notice
        v-if="
          !one &&
          (movedFor(ret, c.party).linkedIn.length ||
            movedFor(ret, c.party).linkedOut.length)
        "
        level="attention"
        data-test="fct-return-moved"
      >
        <p
          v-for="l in movedFor(ret, c.party).linkedIn"
          :key="`in-${l.withholding.name}`"
        >
          <WholeText :text="movedLine(l, 'in')" />
        </p>
        <p
          v-for="l in movedFor(ret, c.party).linkedOut"
          :key="`out-${l.withholding.name}`"
        >
          <WholeText :text="movedLine(l, 'out')" />
        </p>
      </Notice>
      <p
        v-if="changed.get(c.party)"
        class="text-sm"
        data-test="fct-return-changed"
      >
        <WholeText
          :text="
            t('fctReturn.changedSince', { date: day(changed.get(c.party)) })
          "
        />
      </p>
      <p class="text-sm">
        <router-link
          :to="link(c.party)"
          class="link"
          :aria-label="t('fctReturn.termsFor', { party: c.party })"
          >{{ t('fctReturn.terms') }}</router-link
        >
      </p>
    </section>

    <section
      v-for="party in movedOnly"
      :key="party"
      class="space-y-2"
      :aria-labelledby="idOf(party)"
      :data-test="`fct-return-moved-only-${party}`"
    >
      <h2
        :id="idOf(party)"
        tabindex="-1"
        class="text-lg font-semibold wrap-anywhere"
      >
        <WholeText :text="party" />
      </h2>
      <Notice level="attention" data-test="fct-return-moved">
        <p
          v-for="l in movedFor(ret, party).linkedOut"
          :key="`out-${l.withholding.name}`"
        >
          <WholeText :text="movedLine(l, 'out')" />
        </p>
      </Notice>
    </section>

    <p
      v-if="idle.length && !empty"
      class="text-sm text-text-muted"
      data-test="fct-return-idle"
    >
      <WholeText :text="t('fctReturn.idle', { names: list(idle) })" />
    </p>
    <div
      v-if="blocks.length"
      class="text-sm text-text-muted"
      data-test="fct-return-accountant"
    >
      <p>{{ t('fctReturn.accountant') }}</p>
      <ul class="list-disc space-y-1 pl-5">
        <li v-for="k in ACCOUNTANT" :key="k">
          {{ t(`fctReturn.accountant.${k}`) }}
        </li>
      </ul>
    </div>

    <section
      v-if="anythingToLookAt"
      class="space-y-2"
      :aria-labelledby="`${ID}-look`"
      data-test="fct-return-look"
    >
      <h2 :id="`${ID}-look`" tabindex="-1" class="text-lg font-semibold">
        {{ t('vatReturn.issuesTitle') }}
      </h2>
      <ul class="list-disc space-y-2 pl-5 text-sm">
        <li
          v-for="d in loose"
          :key="`${d.schemaName}/${d.name}`"
          data-test="fct-return-unattributed"
        >
          <router-link
            :to="documentAt(d.schemaName, d.name)"
            class="link wrap-anywhere"
            >{{ d.name }}</router-link
          >{{ ' ' }}
          <WholeText
            :text="
              t('fctReturn.look.unattributed', {
                date: day(d.date),
                amount: money(d.amount, ledgerCurrency),
                account: d.account,
              })
            "
          />
        </li>
        <li
          v-for="d in ret.ledger.sharedEntries"
          :key="`${d.schemaName}/${d.name}`"
          data-test="fct-return-shared"
        >
          <router-link
            :to="documentAt(d.schemaName, d.name)"
            class="link wrap-anywhere"
            >{{ d.name }}</router-link
          >{{ ' ' }}
          <WholeText
            :text="
              t('fctReturn.look.shared', {
                date: day(d.date),
                names: list(d.parties),
              })
            "
          />
        </li>
        <li
          v-for="d in rateChanges"
          :key="`${d.referenceType}/${d.referenceName}`"
          data-test="fct-return-rate-changed"
        >
          <router-link
            :to="documentAt(d.referenceType, d.referenceName)"
            class="link wrap-anywhere"
            >{{ d.referenceName }}</router-link
          >{{ ' ' }}{{ t('fctReturn.look.rateChanged') }}
        </li>
      </ul>
      <div
        v-if="possible.length"
        class="space-y-1 text-sm text-text-muted"
        data-test="fct-return-possible"
      >
        <p>{{ t('fctReturn.look.possible') }}</p>
        <ul class="list-disc space-y-1 pl-5">
          <li
            v-for="(p, i) in possibleShown"
            :id="`${ID}-possible-${i}`"
            :key="p.party"
            tabindex="-1"
          >
            <WholeText :text="`${p.party}: ${money(p.paid)}`" />{{ ' ' }}
            <router-link
              v-if="owner"
              :to="link(p.party)"
              class="link"
              :aria-label="t('fctTerms.markFor', { party: p.party })"
              >{{ t('fctTerms.mark') }}</router-link
            >
          </li>
        </ul>
        <Button
          v-if="possible.length > possibleShown.length"
          variant="outline"
          size="sm"
          data-test="fct-return-possible-all"
          @click="showEvery"
          >{{
            t('fctTerms.showAll', { count: String(possible.length) })
          }}</Button
        >
      </div>
    </section>
  </div>
</template>

<style>
.fct-total > div,
.fct-lines > div {
  display: flex;
  justify-content: space-between;
  column-gap: 1rem;
}
.fct-total > div {
  padding: 0.125rem 0;
}
.fct-lines > div {
  padding: 0.5rem 0;
  border-bottom: 1px solid var(--color-border);
}
.fct-lines > div:last-child {
  border-bottom-width: 0;
  padding-bottom: 0;
}
.fct-lines > div:first-child {
  padding-top: 0;
}
.fct-lines > .fct-many {
  display: block;
}
.fct-lines .fct-many dd {
  margin-top: 0.25rem;
}
.fct-lines dt {
  min-width: 0;
}
.fct-lines dd {
  text-align: right;
}
.fct-lines .fct-many dd {
  text-align: left;
}
.fct-lines > div:not(.fct-many) > dd {
  flex-shrink: 0;
}
.fct-n {
  color: var(--color-text-muted);
}
.fct-about {
  display: block;
  font-size: 0.875rem;
  font-weight: 400;
  color: var(--color-text-muted);
}
</style>
