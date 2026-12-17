<script setup lang="ts">
/**
 * issue 112 (task vn12): a household's income tax by each of its two
 * methods, from the same books. Built to Product/UX's answer on the sketch:
 *
 * - Neither is ever recommended: revenue first whatever the amounts, no
 *   colour, no "cheaper", no difference.
 * - Each column starts with its result, then how it's worked out. The
 *   income method has two results at the same weight, each with its "if",
 *   until it's confirmed whether the 1 billion also comes off there; one
 *   when both give the same, and then nothing about it above.
 * - A method that isn't open, or isn't confirmed, for the year the owner
 *   can still choose is said in that column's heading, above the figures.
 * - No figure: the reason in the result's place, with the link that fixes
 *   it. The costs line is in the income column, under the costs.
 * - 1 billion or less: no income tax by either, said once, "so far" while
 *   the year runs.
 * - One action, last: the tax status in Settings, only when there is a
 *   choice and it's the owner's sign-in.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import { wordsIn } from '../lib/household';
import { percentText } from '../lib/householdTax';
import {
  canChoose,
  monthRunWords,
  type HouseholdMethods,
  type IncomeReading,
} from '../lib/householdMethods';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = withDefaults(
  defineProps<{ m: HouseholdMethods; isOwner?: boolean }>(),
  { isOwner: false }
);

const money = (v: string) => amt(v, 'VND');
const minus = (v: string) => (Number(v) === 0 ? money(v) : `−${money(v)}`);
/** A figure that may be below zero, with the page's minus sign. */
const signed = (v: string) =>
  v.startsWith('-') ? `−${money(v.slice(1))}` : money(v);
const pct = (p: string) => percentText(p, session.lang);
const year = computed(() => String(props.m.year));
const rev = computed(() => props.m.onRevenue);
const inc = computed(() => props.m.onIncome);
const c = computed(() => props.m.choice);
const reduced = computed(() => props.m.reductionPercent !== null);
const resultLabel = computed(() =>
  t(reduced.value ? 'methods.resultReduced' : 'methods.result')
);
/** Both readings, or one when they give the same tax. */
const readings = computed<IncomeReading[]>(() =>
  inc.value.same
    ? (inc.value.readings ?? []).slice(0, 1)
    : inc.value.readings ?? []
);
const unconfirmed = computed(
  () => !props.m.under && !!inc.value.readings && !inc.value.same
);
/** The quarter whose tax card holds this year's sector groups. */
const groupsQuarter = computed(
  () =>
    `${props.m.year}-Q${Math.ceil(Number(props.m.asOf.slice(5, 7)) / 3)}`
);

/** In the revenue column's heading: not open, or not confirmed. */
const revenueOpen = computed(() => {
  const y = String(c.value.year);
  if (c.value.rule === 'incomeOnly')
    return t('methods.notOpen', { year: y, limit: money(c.value.limit ?? '0') });
  if (c.value.rule === 'locked')
    return t('methods.lockedHead', { date: day(c.value.freeFrom ?? '') });
  if (c.value.rule === 'unsure') return t('methods.unsureHead', { year: y });
  return '';
});
const holds = computed(() =>
  t('methods.holds', { years: String(c.value.holdsYears) })
);
const choiceWords = computed(() => {
  const y = String(c.value.year);
  const vars = {
    year: y,
    date: day(c.value.freeFrom ?? c.value.firstReturnDue ?? ''),
    before: String(c.value.year - 1),
    revenue: money(c.value.revenueBefore ?? '0'),
    limit: money(c.value.limit ?? '0'),
  };
  // The verifier, v14 S2: while the year before still runs, its revenue can
  // still pass a limit, so what is open is said as of now.
  if (
    c.value.revenueSoFar &&
    ['choice', 'unsure', 'incomeOnly'].includes(c.value.rule)
  )
    return t(`methods.choice.${c.value.rule}SoFar`, vars);
  return t(`methods.choice.${c.value.rule}`, vars);
});
</script>

<template>
  <div class="space-y-4" data-test="methods-sheet" :data-year="m.year">
    <p data-test="methods-revenue">
      <WholeText
        :text="
          t(m.inProgress ? 'methods.revenueSoFar' : 'methods.revenueYear', {
            year,
            date: day(m.asOf),
            amount: money(m.revenue),
          })
        "
      />
      {{ ' ' }}
      <span v-if="m.vat !== null" data-test="methods-vat">{{
        t('methods.vat', { amount: money(m.vat) })
      }}</span>
      <span v-else data-test="methods-vat-none">{{
        t('methods.vatNone')
      }}</span>
    </p>

    <Card v-if="m.under" class="p-4" data-test="methods-under">
      <p>
        <WholeText
          :text="
            t(m.inProgress ? 'methods.underSoFar' : 'methods.under', { year })
          "
        />
      </p>
    </Card>

    <template v-else>
      <Notice
        v-if="unconfirmed"
        level="attention"
        data-test="methods-unconfirmed"
        ><WholeText :text="t('methods.unconfirmed')"
      /></Notice>

      <div class="grid gap-4 sm:grid-cols-2 items-start">
        <Card
          class="p-4 space-y-3 min-w-0"
          data-test="methods-on-revenue"
          aria-labelledby="methods-revenue-heading"
        >
          <div>
            <h2 id="methods-revenue-heading" class="text-lg font-semibold">
              {{ t('methods.onRevenue') }}
            </h2>
            <div class="hm-state" :data-other="holds">
              <p v-if="revenueOpen" data-test="methods-revenue-open">
                <WholeText :text="revenueOpen" />
              </p>
            </div>
          </div>
          <div class="hm-result" data-test="methods-revenue-result">
            <p class="text-sm">{{ resultLabel }}</p>
            <p v-if="rev.figures" class="hm-amount">
              {{ money(rev.figures.result) }}
            </p>
            <template v-else>
              <p>
                {{
                  rev.noGroup.length
                    ? t('methods.noGroup', {
                        lines: rev.noGroup.map((l) => `“${l}”`).join(', '),
                      })
                    : t('methods.noLine', { amount: money(rev.noLine ?? '0') })
                }}
              </p>
              <p v-if="rev.noGroup.length && isOwner">
                <router-link
                  class="link"
                  :to="{
                    name: 'household',
                    query: { quarter: groupsQuarter, focus: 'sector-groups' },
                  }"
                  data-test="methods-to-groups"
                  >{{ t('methods.toGroups') }}</router-link
                >
              </p>
            </template>
          </div>
          <dl v-if="rev.figures" class="hm-steps">
            <div>
              <dt>{{ t('methods.revenue') }}</dt>
              <dd>{{ money(m.revenue) }}</dd>
            </div>
            <div>
              <dt>{{ t('methods.taxFree') }}</dt>
              <dd>{{ minus(rev.figures.takenOff) }}</dd>
            </div>
            <div>
              <dt>{{ t('methods.taxed') }}</dt>
              <dd>{{ money(rev.figures.taxed) }}</dd>
            </div>
            <div v-for="g in rev.figures.groups" :key="g.group">
              <dt>
                {{
                  t('methods.groupTax', {
                    group: wordsIn(g.words, session.lang),
                    percent: pct(g.percent),
                  })
                }}
              </dt>
              <dd>{{ money(g.pit) }}</dd>
            </div>
            <div v-if="rev.figures.groups.length > 1">
              <dt>{{ t('methods.taxBefore') }}</dt>
              <dd>{{ money(rev.figures.pit) }}</dd>
            </div>
            <div v-if="reduced">
              <dt>{{ t('methods.reduction') }}</dt>
              <dd>{{ minus(rev.figures.reduction) }}</dd>
            </div>
          </dl>
          <p class="text-sm text-text-muted">{{ t('methods.revenueNeeds') }}</p>
        </Card>

        <Card
          class="p-4 space-y-3 min-w-0"
          data-test="methods-on-income"
          aria-labelledby="methods-income-heading"
        >
          <div>
            <h2 id="methods-income-heading" class="text-lg font-semibold">
              {{ t('methods.onIncome') }}
            </h2>
            <div class="hm-state" :data-other="revenueOpen">
              <p data-test="methods-holds">{{ holds }}</p>
            </div>
          </div>
          <div class="hm-result" data-test="methods-income-result">
            <p class="text-sm">{{ resultLabel }}</p>
            <p v-if="!inc.readings">
              {{
                t(m.inProgress ? 'methods.noCostsSoFar' : 'methods.noCosts', {
                  year,
                })
              }}
            </p>
            <p v-else-if="inc.same" class="hm-amount">
              {{ money(inc.readings[0].result) }}
            </p>
            <template v-else>
              <p v-for="r in readings" :key="r.id" :data-reading="r.id">
                <span class="hm-amount">{{ money(r.result) }}</span>
                {{ ' ' }}
                <span>{{ t(`methods.if.${r.id}`) }}</span>
              </p>
            </template>
          </div>
          <template v-if="inc.readings">
            <dl class="hm-steps">
              <div>
                <dt>{{ t('methods.revenue') }}</dt>
                <dd>{{ money(m.revenue) }}</dd>
              </div>
              <div>
                <dt>{{ t('methods.costs') }}</dt>
                <dd>{{ minus(inc.costs) }}</dd>
              </div>
            </dl>
            <p class="text-sm" data-test="methods-costs-line">
              {{ t('methods.costsNeed') }}
              <template v-if="inc.monthsWithoutCosts.length">
                {{
                  t('methods.costsMonths', {
                    months: monthRunWords(inc.monthsWithoutCosts, session.lang),
                  })
                }}
              </template>
              <template v-if="Number(inc.outsideCosts) > 0">
                {{
                  t('methods.costsOutside', { amount: money(inc.outsideCosts) })
                }}
              </template>
            </p>
            <div
              v-for="r in readings"
              :key="r.id"
              data-test="methods-working"
              :data-reading="r.id"
            >
              <h3 v-if="!inc.same" class="text-sm font-semibold">
                {{ t(`methods.ifHead.${r.id}`) }}
              </h3>
              <dl class="hm-steps">
                <div v-if="Number(r.takenOff) > 0">
                  <dt>{{ t('methods.taxFree') }}</dt>
                  <dd>{{ minus(r.takenOff) }}</dd>
                </div>
                <div>
                  <dt>
                    {{
                      t(Number(r.income) < 0 ? 'methods.loss' : 'methods.taxed')
                    }}
                  </dt>
                  <dd>{{ signed(r.income) }}</dd>
                </div>
                <div>
                  <dt>
                    {{ t('methods.incomeTax', { percent: pct(r.percent) }) }}
                  </dt>
                  <dd>{{ money(r.pit) }}</dd>
                </div>
                <div v-if="reduced">
                  <dt>{{ t('methods.reduction') }}</dt>
                  <dd>{{ minus(r.reduction) }}</dd>
                </div>
              </dl>
            </div>
          </template>
          <p v-else class="text-sm text-text-muted">
            {{ t('methods.costsNeed') }}
          </p>
        </Card>
      </div>
    </template>

    <Card
      class="p-4 space-y-2"
      data-test="methods-choice"
      :data-rule="c.rule"
      aria-labelledby="methods-choice-heading"
    >
      <h2 id="methods-choice-heading" class="text-lg font-semibold">
        {{ t('methods.choice.title', { year: String(c.year) }) }}
      </h2>
      <p data-test="methods-choice-words"><WholeText :text="choiceWords" /></p>
      <p v-if="canChoose(c) && c.firstReturnDue" data-test="methods-choice-how">
        <WholeText
          :text="
            t('methods.choice.how', {
              year: String(c.year),
              date: day(c.firstReturnDue),
            })
          "
        />
      </p>
      <p v-if="m.year <= c.madeThrough" data-test="methods-choice-made">
        {{ t('methods.choice.made', { year }) }}
      </p>
      <p v-if="isOwner && canChoose(c)">
        <router-link
          class="link"
          :to="{ name: 'settings', query: { focus: 'household-tax-status' } }"
          data-test="methods-to-settings"
          >{{ t('methods.toSettings') }}</router-link
        >
      </p>
    </Card>
  </div>
</template>

<style>
.hm-state {
  display: grid;
  font-size: 0.875rem;
  line-height: 1.25rem;
  font-weight: 500;
}
/* Product/UX vn12 ask 112b S4-1: side by side, the two results are level:
   each heading's line takes the height of the taller one's words, laid
   unseen (and unread) in the same cell. */
@media (min-width: 640px) {
  .hm-state > p,
  .hm-state::after {
    grid-area: 1 / 1;
  }
  .hm-state::after {
    content: attr(data-other);
    visibility: hidden;
  }
}
.hm-result {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.hm-amount {
  font-size: 1.25rem;
  line-height: 1.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.hm-steps > div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.25rem 0;
  border-bottom: 1px solid var(--color-border-subtle);
  font-size: 0.875rem;
}
.hm-steps dt {
  min-width: 0;
}
.hm-steps dd {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
</style>
