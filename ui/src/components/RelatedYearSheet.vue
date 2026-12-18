<script setup lang="ts">
/**
 * issue 111 A (task vn11; Product/UX ask 12): a year's transactions with
 * related parties, in Appendix I's own order and row numbers, as far as the
 * books fill it. At the top, and in section 3 with their documents, what is
 * left to place by hand on the form: the services, whose kind the books
 * don't tell, and what has no row (S2). It never says the company is
 * excused: two sums and their limits, and that the law asks for more.
 */
import { computed, nextTick } from 'vue';
import { session, t, tn } from '../lib/session';
import { amt, day } from '../lib/format';
import { partyRowLink, whyKey, yearRuns } from '../lib/relatedYear';
import type { RelatedYear, TwoSums, YearLine } from '../lib/relatedYear';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import RelatedYearDocs from './RelatedYearDocs.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  r: RelatedYear;
  /** Today in the company's time zone. */
  asOf: string;
  printing?: boolean;
  /** The year was opened from there: a party's row leads back through it. */
  from?: 'cit-return';
}>();

const money = (v: string) => amt(v, 'VND');
const isZero = (v: string) => !/[1-9]/.test(v);
const runs = computed(() => yearRuns(props.r.year, props.asOf));

/** "Sold 1,000; bought 200", leaving out a zero beside a figure. */
function sums(s: TwoSums): string {
  const sold = t('relYear.sold', { amount: money(s.sold) });
  const bought = t('relYear.bought', { amount: money(s.bought) });
  if (isZero(s.bought)) return sold;
  if (isZero(s.sold)) return bought;
  return `${sold}; ${bought}`;
}
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const docs = (
  list: (TwoSums & { schemaName: string; name: string; date: string })[]
) => list.map((d) => ({ ...d, words: sums(d) }));

const LEVEL: Record<string, string> = {
  '1.1': 'pl-4',
  '1.2': 'pl-4',
  '2.4.2': 'pl-4',
};
/** The services' parties are in section 3, where someone sorts them. */
const rows = computed(() =>
  props.r.rows.map((x) => ({
    ...x,
    parties: x.id === '2' ? [] : x.parties,
  }))
);

const toSort = computed(() => {
  const by = new Map<string, YearLine[]>();
  for (const l of props.r.servicesToSort.lines)
    by.set(l.party, [...(by.get(l.party) ?? []), l]);
  const sumOf = (party: string) =>
    props.r.rows
      .find((x) => x.id === '2')
      ?.parties.find((p) => p.party === party);
  return [...by].map(([party, lines]) => ({
    party,
    words: sums(sumOf(party) ?? { sold: '0', bought: '0' }),
    documents: lines.map((l) => ({
      ...l,
      words: [l.item, sums(l)].filter(Boolean).join(': '),
    })),
  }));
});
const left = computed(
  () => props.r.servicesToSort.lines.length + props.r.notPlaced.lines.length > 0
);
/** On row 1.2, but maybe services: not in the sum, they have a row. */
const toCheck = computed(() =>
  props.r.likelyServices.map((i) => ({
    item: i.item,
    words: sums(i),
    documents: i.lines.map((l) => ({ ...l, words: `${l.party}: ${sums(l)}` })),
  }))
);
/** On 335: in the total twice if the accrual named the party too. */
const accruals = computed(() =>
  props.r.onAccruals.map((l) => ({ ...l, words: `${l.party}: ${sums(l)}` }))
);
/** Which interest is on row 2.4.2 (lead, 12-17). */
const interestWords = computed(() =>
  (['paid', 'earned'] as const).map((k) =>
    t(
      `relYear.interestFrom.${k}.${
        props.r.interestAccounts.ticked[k] ? 'ticked' : 'all'
      }`
    )
  )
);
async function seeLeft() {
  await nextTick();
  document.getElementById('rel-year-left')?.focus();
}

const datesWords = (p: { since: string | null; until: string | null }) => {
  const v = { since: day(p.since), until: day(p.until) };
  if (p.since && p.until) return t('related.dates.both', v);
  if (p.since) return t('related.dates.since', v);
  return p.until ? t('related.dates.until', v) : '';
};
const missing = (what: string) =>
  props.r.parties.some((p) => p.missing.includes(what));

const loans = computed(() =>
  props.r.notOnForm.loans.map((l) => ({
    party: l.party,
    words: (['borrowed', 'repaid', 'lent', 'collected'] as const)
      .filter((k) => !isZero(l[k]))
      .map((k) => t(`relYear.loan.${k}`, { amount: money(l[k]) }))
      .join('; '),
    documents: l.documents.map((d) => ({
      ...d,
      words: t(`relYear.loan.${d.kind}`, { amount: money(d.amount) }),
    })),
  }))
);
const side = (c: { debit: string; credit: string }) =>
  (['debit', 'credit'] as const)
    .filter((k) => !isZero(c[k]))
    .map((k) => t(`relYear.${k}`, { amount: money(c[k]) }))
    .join('; ');
const capital = computed(() =>
  props.r.notOnForm.capital.map((c) => ({
    party: c.party,
    words: `${c.account}: ${side(c)}`,
    documents: c.documents.map((d) => ({ ...d, words: side(d) })),
  }))
);
const nameless = computed(() => ({
  words: [
    isZero(props.r.interestNoParty.paid)
      ? ''
      : t('relYear.interest.paid', {
          amount: money(props.r.interestNoParty.paid),
        }),
    isZero(props.r.interestNoParty.earned)
      ? ''
      : t('relYear.interest.earned', {
          amount: money(props.r.interestNoParty.earned),
        }),
  ]
    .filter(Boolean)
    .join('; '),
  documents: props.r.interestNoParty.documents.map((d) => ({
    ...d,
    words: [
      isZero(d.paid)
        ? ''
        : t('relYear.interest.paid', { amount: money(d.paid) }),
      isZero(d.earned)
        ? ''
        : t('relYear.interest.earned', { amount: money(d.earned) }),
    ]
      .filter(Boolean)
      .join('; '),
  })),
}));
/** What an entry with several parties doesn't put on a line of theirs. */
const several = computed(() =>
  props.r.severalParties.map((d) => ({
    ...d,
    who: d.parties.join(', '),
    words: [
      ...(
        [
          ['relYear.interest.paidWhole', d.interestPaid],
          ['relYear.interest.earnedWhole', d.interestEarned],
          ['relYear.sold', d.sold],
          ['relYear.bought', d.bought],
        ] as const
      )
        .filter(([, v]) => !isZero(v))
        .map(([key, v]) => t(key, { amount: money(v) })),
      ...d.loans.map((l) =>
        t(`relYear.loan.${l.kind}`, { amount: money(l.amount) })
      ),
      ...d.capital.map((c) => `${c.account}: ${side(c)}`),
    ].join('; '),
  }))
);
const apart = computed(
  () =>
    loans.value.length +
    capital.value.length +
    several.value.length +
    nameless.value.documents.length
);
</script>

<template>
  <div class="rel-year-sheet space-y-6" data-test="rel-year-sheet">
    <header class="space-y-1">
      <p class="tax-print-only text-lg font-semibold">
        {{ t('relYear.title') }}
      </p>
      <p class="tax-print-only" data-test="rel-year-company">
        {{ session.companyView?.companyName }}
      </p>
      <p class="font-semibold" data-test="rel-year-heading">
        {{
          runs
            ? t('relYear.headingSoFar', { year: r.year, date: day(asOf) })
            : t('relYear.heading', { year: r.year })
        }}
      </p>
      <p class="text-sm text-text-muted">{{ t('relYear.what') }}</p>
      <p class="tax-print-only text-sm">{{ t('vatReturn.preview') }}</p>
    </header>

    <p v-if="!r.parties.length" data-test="rel-year-none">
      {{ t('relYear.none', { year: r.year }) }}
      <router-link to="/related-parties" class="link rel-year-no-print">{{
        t('relYear.toList')
      }}</router-link>
    </p>

    <template v-else>
      <Notice
        v-if="left || toCheck.length || accruals.length"
        level="attention"
        data-test="rel-year-left-said"
      >
        <p v-if="left">{{ t('relYear.left', { sums: sums(r.toPlace) }) }}</p>
        <p v-if="toCheck.length" data-test="rel-year-check-said">
          {{ tn('relYear.check', toCheck.length, { count: toCheck.length }) }}
        </p>
        <p v-if="accruals.length" data-test="rel-year-accruals-said">
          {{ t('relYear.accrualsSaid') }}
        </p>
        <template v-if="!printing" #action>
          <a
            href="#rel-year-left"
            class="link rel-year-no-print"
            data-test="rel-year-left-link"
            @click.prevent="seeLeft"
            >{{ t('relYear.leftLink') }}</a
          >
        </template>
      </Notice>

      <section class="space-y-2" data-test="rel-year-parties">
        <h2 class="text-lg font-semibold">{{ t('relYear.s1') }}</h2>
        <ul class="space-y-2">
          <li
            v-for="p in r.parties"
            :key="p.party"
            class="border-b border-border-subtle pb-2 text-sm"
            :data-test="`rel-year-party-${p.party}`"
          >
            <p>
              <router-link
                :to="partyRowLink(p.party, String(r.year), from)"
                class="link wrap-anywhere font-medium"
                ><WholeText :text="p.party" /></router-link
              >{{ ' '
              }}<span class="whitespace-nowrap">{{
                p.letters.map((l) => `(${l})`).join(' ')
              }}</span>
            </p>
            <p class="flex flex-wrap gap-x-4">
              <span :class="{ 'text-status-warn-fg': !p.country }">{{
                p.country
                  ? t('relYear.country', { country: p.country })
                  : t('relYear.noCountry')
              }}</span>
              <span :class="{ 'text-status-warn-fg': !p.taxId }">{{
                p.taxId
                  ? t('relYear.taxId', { taxId: p.taxId })
                  : t('relYear.noTaxId')
              }}</span>
              <span v-if="datesWords(p)"
                ><WholeText :text="datesWords(p)"
              /></span>
              <span v-if="!p.hasTransactions" class="text-text-muted">{{
                t('relYear.noTransactions')
              }}</span>
            </p>
          </li>
        </ul>
        <p
          v-if="missing('country')"
          class="text-sm text-text-muted"
          data-test="rel-year-fix-country"
        >
          {{ t('relYear.fixCountry') }}
        </p>
        <p
          v-if="missing('taxId')"
          class="text-sm text-text-muted"
          data-test="rel-year-fix-tax-id"
        >
          {{ t('relYear.fixTaxId') }}
        </p>
      </section>

      <section class="space-y-2" data-test="rel-year-rows">
        <h2 class="text-lg font-semibold">{{ t('relYear.s3') }}</h2>
        <Card as="div" class="overflow-x-auto">
          <table class="tbl tbl-statement tbl-cards">
            <thead>
              <tr>
                <th scope="col">{{ t('relYear.col.row') }}</th>
                <th scope="col" class="num">{{ t('relYear.col.sold') }}</th>
                <th scope="col" class="num">{{ t('relYear.col.bought') }}</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="x in rows" :key="x.id">
                <tr :data-row="x.id">
                  <td class="cell-account">
                    <span class="block font-semibold" :class="LEVEL[x.id]"
                      >{{ x.id }}{{ ' ' }}{{ t(`relYear.row.${x.id}`) }}</span
                    >
                    <span
                      v-if="x.id === '2' && r.servicesToSort.lines.length"
                      class="block text-sm text-text-muted"
                      data-test="rel-year-kinds"
                      >{{
                        t('relYear.kinds', {
                          rows: r.accountantRows.join(', '),
                          sums: sums(r.servicesToSort),
                        })
                      }}</span
                    >
                  </td>
                  <td class="num" :data-label="t('relYear.col.sold')">
                    {{ money(x.sold) }}
                  </td>
                  <td class="num" :data-label="t('relYear.col.bought')">
                    {{ money(x.bought) }}
                  </td>
                </tr>
                <tr
                  v-for="p in x.parties"
                  :key="`${x.id} ${p.party}`"
                  :data-row-party="`${x.id} ${p.party}`"
                >
                  <td class="cell-account">
                    <div class="pl-8">
                      <span class="wrap-anywhere"
                        ><WholeText :text="p.party"
                      /></span>
                      <RelatedYearDocs
                        :documents="docs(p.documents)"
                        :open="printing"
                      />
                    </div>
                  </td>
                  <td class="num" :data-label="t('relYear.col.sold')">
                    {{ money(p.sold) }}
                  </td>
                  <td class="num" :data-label="t('relYear.col.bought')">
                    {{ money(p.bought) }}
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </Card>
        <p class="text-sm text-text-muted">{{ t('relYear.otherColumns') }}</p>
        <p class="text-sm text-text-muted" data-test="rel-year-row-one">
          {{ t('relYear.rowOne') }}
        </p>
        <p class="text-sm text-text-muted" data-test="rel-year-interest-from">
          {{ interestWords.join(' ') }}
        </p>
      </section>

      <section
        v-if="left || toCheck.length || accruals.length"
        class="space-y-3"
        data-test="rel-year-left"
      >
        <h2 id="rel-year-left" tabindex="-1" class="text-lg font-semibold">
          {{ t('relYear.s3left') }}
        </h2>
        <div v-if="toSort.length" class="space-y-2" data-test="rel-year-sort">
          <h3 class="font-medium">{{ t('relYear.sort') }}</h3>
          <p class="text-sm">
            {{ t('relYear.sortHow', { rows: r.accountantRows.join(', ') }) }}
          </p>
          <ul class="space-y-2">
            <li v-for="p in toSort" :key="p.party" class="text-sm">
              <p>
                <span class="wrap-anywhere font-medium"
                  ><WholeText :text="p.party" /></span
                >: {{ p.words }}
              </p>
              <RelatedYearDocs :documents="p.documents" :open="printing" />
            </li>
          </ul>
        </div>
        <div
          v-if="r.notPlaced.lines.length"
          class="space-y-2"
          data-test="rel-year-unplaced"
        >
          <h3 class="font-medium">{{ t('relYear.unplaced') }}</h3>
          <ul class="space-y-2">
            <li
              v-for="(l, i) in r.notPlaced.lines"
              :key="i"
              class="text-sm"
              :data-why="l.why"
            >
              <p>
                <router-link
                  :to="{
                    name: 'document',
                    params: { schemaName: l.schemaName, name: l.name },
                  }"
                  class="link wrap-anywhere"
                  >{{ l.name }}</router-link
                >{{ ' '
                }}<span class="whitespace-nowrap">{{ day(l.date) }}</span
                >{{ ' '
                }}<span class="wrap-anywhere"
                  ><WholeText :text="l.party" /></span
                >: {{ sums(l) }}
              </p>
              <p class="text-text-muted">{{ t(whyKey(l.why)) }}</p>
            </li>
          </ul>
        </div>
        <div
          v-if="toCheck.length"
          class="space-y-2"
          data-test="rel-year-likely"
        >
          <h3 class="font-medium">{{ t('relYear.checkThese') }}</h3>
          <p class="text-sm">{{ t('relYear.likely') }}</p>
          <ul class="space-y-2">
            <li v-for="i in toCheck" :key="i.item" class="text-sm">
              <p>
                <span class="wrap-anywhere font-medium">{{ i.item }}</span
                >: {{ i.words }}
              </p>
              <RelatedYearDocs :documents="i.documents" :open="printing" />
            </li>
          </ul>
        </div>
        <div
          v-if="accruals.length"
          class="space-y-1 text-sm"
          data-test="rel-year-accruals"
        >
          <h3 class="font-medium">{{ t('relYear.accruals') }}</h3>
          <p>{{ t('relYear.accrualsHow') }}</p>
          <RelatedYearDocs :documents="accruals" :open="printing" />
        </div>
      </section>

      <section class="space-y-2" data-test="rel-year-limits">
        <h2 class="text-lg font-semibold">{{ t('relYear.s2') }}</h2>
        <dl class="space-y-2 text-sm">
          <div>
            <dt>{{ t('relYear.revenue') }}</dt>
            <dd>
              <span class="font-medium">{{
                money(r.sectionII.revenue.total)
              }}</span
              >{{ ' '
              }}<span class="text-text-muted">{{
                t('relYear.under', { limit: money(r.sectionII.revenueLimit) })
              }}</span>
            </dd>
          </div>
          <div>
            <dt>{{ t('relYear.all') }}</dt>
            <dd>
              <span class="font-medium">{{ money(r.sectionII.related) }}</span
              >{{ ' '
              }}<span class="text-text-muted">{{
                t('relYear.under', { limit: money(r.sectionII.relatedLimit) })
              }}</span>
            </dd>
          </div>
        </dl>
        <p
          v-if="several.length || nameless.documents.length"
          class="text-sm"
          data-test="rel-year-not-in-total"
        >
          {{ t('relYear.notInTotal', { heading: t('relYear.s5') }) }}
        </p>
        <p class="text-sm">
          {{ runs ? t('relYear.limitsSoFar') : t('relYear.limits') }}
        </p>
      </section>

      <section v-if="apart" class="space-y-3" data-test="rel-year-apart">
        <h2 class="text-lg font-semibold">{{ t('relYear.s5') }}</h2>
        <div
          v-if="loans.length"
          class="space-y-1 text-sm"
          data-test="rel-year-loans"
        >
          <h3 class="font-medium">{{ t('relYear.loans') }}</h3>
          <p>{{ t('relYear.loansWhy') }}</p>
          <div v-for="l in loans" :key="l.party">
            <p>
              <span class="wrap-anywhere"><WholeText :text="l.party" /></span>:
              {{ l.words }}
            </p>
            <RelatedYearDocs :documents="l.documents" :open="printing" />
          </div>
        </div>
        <div
          v-if="capital.length"
          class="space-y-1 text-sm"
          data-test="rel-year-capital"
        >
          <h3 class="font-medium">{{ t('relYear.capital') }}</h3>
          <p>{{ t('relYear.capitalWhy') }}</p>
          <div v-for="(c, i) in capital" :key="i">
            <p class="wrap-anywhere">
              <WholeText :text="c.party" />, {{ c.words }}
            </p>
            <RelatedYearDocs :documents="c.documents" :open="printing" />
          </div>
        </div>
        <div
          v-if="several.length"
          class="space-y-1 text-sm"
          data-test="rel-year-several"
        >
          <h3 class="font-medium">{{ t('relYear.several') }}</h3>
          <p>{{ t('relYear.severalHow') }}</p>
          <ul class="space-y-2">
            <li v-for="d in several" :key="d.name">
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: d.schemaName, name: d.name },
                }"
                class="link wrap-anywhere"
                >{{ d.name }}</router-link
              >{{ ' ' }}<span class="whitespace-nowrap">{{ day(d.date) }}</span
              >{{ ' '
              }}<span class="wrap-anywhere"><WholeText :text="d.who" /></span>:
              {{ d.words }}
            </li>
          </ul>
        </div>
        <div
          v-if="nameless.documents.length"
          class="space-y-1 text-sm"
          data-test="rel-year-nameless"
        >
          <h3 class="font-medium">{{ t('relYear.nameless') }}</h3>
          <p>{{ sentence(nameless.words) }}. {{ t('relYear.namelessHow') }}</p>
          <RelatedYearDocs :documents="nameless.documents" :open="printing" />
        </div>
      </section>
      <p class="text-xs text-text-muted" data-test="rel-year-source">
        {{ t('relYear.source') }}
      </p>
    </template>
  </div>
</template>

<style>
.rel-year-sheet .tax-print-only {
  display: none;
}
/* Print: the browser's, the sheet alone, headed by the preview sentence (as
   the VAT return's), every document listed. */
@media print {
  body.rel-year-printing * {
    visibility: hidden;
  }
  body.rel-year-printing .rel-year-sheet,
  body.rel-year-printing .rel-year-sheet * {
    visibility: visible;
  }
  body.rel-year-printing .rel-year-sheet {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
  }
  body.rel-year-printing .rel-year-sheet .tax-print-only {
    display: block;
  }
  body.rel-year-printing .rel-year-sheet .rel-year-no-print {
    display: none;
  }
  body.rel-year-printing .rel-year-sheet tr,
  body.rel-year-printing .rel-year-sheet li {
    break-inside: avoid;
  }
}
</style>
