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
 * - A block for each contractor with something in the month, the form's
 *   columns (5) to (14) a line each (S3-1), the kind of work with the rates
 *   (S3-2), and a line when the terms changed after the month (S3-6).
 * - To look at: what can change the figures first, then suppliers not
 *   marked, five and "Show all" (S3-4). It stays in an empty month (S3-3).
 */
import { computed, nextTick, ref } from 'vue';
import { session, t, tn } from '../lib/session';
import { amt, day } from '../lib/format';
import { percentWords, runWords, termsLink } from '../lib/fctTerms';
import {
  differing,
  differKey,
  inDoubt,
  inReturn,
  isEmptyMonth,
  leftOut,
  maybeReinsurers,
  monthDue,
  nothingPaid,
  paymentsIn,
  POSSIBLE_SHOWN,
  sameMoney,
  tieLines,
  type FctReturn,
  type FctReturnContractor,
} from '../lib/fctReturn';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  ret: FctReturn;
  /** The owner decides terms; a named approver reads who does. */
  owner: boolean;
  /** Terms changed after the month ended: by party, the day. */
  changed: Map<string, string>;
  /** Whether any supplier is marked as a contractor. */
  anyMarked: boolean;
  /** For an empty month: the latest with something in it, or null. */
  latest: string | null;
}>();

const month = (m: string) => runWords({ from: m, to: m }, session.lang, t);
const money = (v: string, currency = props.ret.currency) =>
  `${amt(v, currency)} ${currency}`;
const list = (names: string[]) => names.join(', ');

const blocks = computed(() => inReturn(props.ret));
const out = computed(() => leftOut(props.ret));
const differs = computed(() => differing(props.ret));
const loose = computed(() => props.ret.ledger.unattributed);
const reinsurers = computed(() => maybeReinsurers(props.ret));
const empty = computed(() => isEmptyMonth(props.ret));
const idle = computed(() => nothingPaid(props.ret));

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

const missingWords = (missing: string[]) =>
  missing.map((k) => t(`fctReturn.missing.${k}`)).join(', ');
const link = (party: string) =>
  termsLink(party, props.ret.period, 'contractor-return');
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
function linesOf(c: FctReturnContractor): Line[] {
  const percent = (n: number) => percentWords(n, session.lang);
  const k = c.columns;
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
      about: t(`fctTerms.vat.${c.vatGroup}.name`),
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
      about: t(`fctTerms.cit.${c.citLine}.name`),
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
const possible = computed(() => props.ret.possibleContractors);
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

    <Card
      v-else
      class="p-4 space-y-3"
      :aria-labelledby="`${ID}-total`"
      data-test="fct-return-total"
    >
      <h2 :id="`${ID}-total`" class="text-lg font-semibold">
        {{ t('fctReturn.total', { month: month(ret.period) }) }}
      </h2>
      <div class="space-y-1 text-sm" data-test="fct-return-basis">
        <p>
          {{ t('fctReturn.basis')
          }}<template v-if="blocks.length && paymentsIn(ret) === 1"
            >{{ ' ' }}{{ t('fctReturn.basisSingle') }}</template
          >
        </p>
        <p>
          <WholeText
            :text="
              t('fctReturn.basisMonth', { date: day(monthDue(ret.period)) })
            "
          />
        </p>
      </div>
      <p v-if="!blocks.length" data-test="fct-return-no-total">
        {{ t('fctReturn.noTotal') }}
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
      <div
        v-if="out.length || differs.length || loose.length || reinsurers.length"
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
      <Card as="div" class="p-4">
        <dl class="fct-lines">
          <div data-col="5">
            <dt>
              <span class="fct-n">(5)</span>{{ ' ' }}{{ t('fctReturn.col.5') }}
            </dt>
            <dd class="tnum">{{ amt(c.columns['5'], ret.currency) }}</dd>
          </div>
          <div v-if="c.payments.length === 1" data-col="6">
            <dt>
              <span class="fct-n">(6)</span>{{ ' ' }}{{ t('fctReturn.col.6') }}
              <span class="fct-about">
                <router-link
                  :to="documentAt(c.payments[0].schemaName, c.payments[0].name)"
                  class="link wrap-anywhere"
                  >{{ c.payments[0].name }}</router-link
                >
              </span>
            </dt>
            <dd class="whitespace-nowrap">{{ day(c.payments[0].date) }}</dd>
          </div>
          <div v-else-if="c.payments.length" data-col="6" class="fct-many">
            <dt>
              <span class="fct-n">(6)</span>{{ ' ' }}{{ t('fctReturn.col.6') }}
            </dt>
            <dd>
              <ul class="space-y-1">
                <li
                  v-for="p in c.payments"
                  :key="`${p.schemaName}/${p.name}`"
                  data-test="fct-return-payment"
                >
                  <span class="min-w-0">
                    <span class="whitespace-nowrap">{{ day(p.date) }}</span
                    >{{ ' ' }}
                    <router-link
                      :to="documentAt(p.schemaName, p.name)"
                      class="link wrap-anywhere"
                      >{{ p.name }}</router-link
                    >
                  </span>
                  {{ ' ' }}
                  <span class="tnum whitespace-nowrap">{{
                    amt(p.paid, ret.currency)
                  }}</span>
                </li>
              </ul>
            </dd>
          </div>
          <div
            v-for="l in linesOf(c)"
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

      <p v-if="c.ledger.ties" class="text-sm" data-test="fct-return-ties">
        <WholeText :text="tiesWords(c)" />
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
        <!-- Tax with no payment: its sentence above ends with what to do. -->
        <p
          v-if="inDoubt(c) !== 'taxOnly'"
          class="mt-1"
          data-test="fct-return-differs-next"
        >
          {{ t(inDoubt(c) ? 'fctReturn.lowNext' : 'fctReturn.differs.next') }}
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

    <p
      v-if="idle.length && !empty"
      class="text-sm text-text-muted"
      data-test="fct-return-idle"
    >
      <WholeText :text="t('fctReturn.idle', { names: list(idle) })" />
    </p>
    <p
      v-if="blocks.length"
      class="text-sm text-text-muted"
      data-test="fct-return-accountant"
    >
      {{ t('fctReturn.accountantFills') }}
    </p>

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
.fct-lines > div,
.fct-lines .fct-many li {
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
