<script setup lang="ts">
/**
 * task u104 (issue 104 P6, on P4's list_delinquent_units, words W7;
 * Product/UX PRODUCTUX-1): an association's delinquent units as at a date
 * (GET /api/view/delinquent-units?asOf, in the address as Overdue's).
 *
 * Only units with something overdue, in the server's order (over 90 days
 * first). Per unit: its ledger, its owners, the four overdue buckets and
 * their sum, the last payment and the late fees charged. "Not due" isn't a
 * column (Product/UX Q2): the all-in figure is in the summary line. Under
 * the table, the late-fee rule (W8), and where the owner sets it; a viewer
 * gets the facts only (Product/UX S3-1).
 *
 * Task ga6 (G3 area 7, issue 163): the Report template. PageHeader (title,
 * intro); As at in StatementBar, applied on a whole date (the view's
 * refusal said at it); the units in StateBlock, none its empty state; the
 * table cards while the content is under 52 rem (nine columns scrolled from
 * 480 to 1024 px with the menu); the late-fee rule a note. No Pager
 * (Product/UX ga6 Q7): the totals row and the summary are of every unit.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  lateFeeWords,
  noFees,
  type DelinquentUnitsAnswer,
} from '../lib/association';
import { andList } from '../lib/projectComparison';
import { refusalFocus, sameQuery, viewFieldIssues } from '../lib/fieldRefusal';
import { amt, day, isIsoDate, num, today } from '../lib/format';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { toUnits, unitsToString } from '../lib/money';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import StatementBar from '../components/StatementBar.vue';
import WholeText from '../components/WholeText.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

usePageTitle(() => t('delinq.title'));
const route = useRoute();
const router = useRouter();
const approver = computed(() => session.role === 'approver');
const owner = computed(() => isOwnerSignIn());
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string).trim() : '';
const asOf = computed(() => q('asOf') || today());
/**
 * Product/UX ga6 S3-1: a date with no such day is said once, by the
 * DateField (as ga7's stock bars); the view's refusal only otherwise.
 */
const dateSaysIt = (v: string) => v.length >= 10 && !isIsoDate(v);
/** StatementBar's As at: a whole date, into the address (it reads). */
function setBar(key: string, v: string) {
  if (key !== 'date' || !v) return;
  const query = { ...route.query, asOf: v };
  // Task vf1: a refusal of what the owner chose takes focus to its field.
  refusedFocus.applied(sameQuery(route.query, query));
  void router.replace({ query });
}

const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus({ asOf: 'delinquent-date' }, fieldErrors);
const list = useLoad<DelinquentUnitsAnswer | null>(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  try {
    return (
      await api.view<{ delinquentUnits: DelinquentUnitsAnswer }>(
        token(),
        'delinquent-units',
        { asOf: asOf.value }
      )
    ).delinquentUnits;
  } catch (err) {
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues;
    if (moveFocus) refusedFocus.focus();
    return null;
  }
});
onMounted(list.load);
watch(
  () => route.query,
  () => void list.load()
);

const OVERDUE = ['1-30', '31-60', '61-90', 'over90'] as const;
const data = computed(() => list.data.value ?? null);
const money = (v: string) => amt(v);
/** A bucket's figure; none is "—" (Product/UX S4). */
const fig = (v: string) => ((toUnits(v) ?? 0n) === 0n ? '—' : money(v));
/** The listed units' late fees (Product/UX PRODUCTUX-2 S4-1). */
const lateFeesTotal = computed(() =>
  unitsToString(
    (data.value?.units ?? []).reduce(
      (sum, u) => sum + (toUnits(u.lateFeesCharged) ?? 0n),
      0n
    )
  )
);
const owners = (names: string[]) => andList(names, session.lang);
const summary = computed(() =>
  data.value
    ? tn('delinq.summary', data.value.count, {
        overdue: money(data.value.totals.overdue),
        total: money(data.value.totals.total),
        date: day(data.value.asOf),
      })
    : ''
);
/**
 * StateBlock's state: a failure, loading, none, or the units. A date the
 * view refused is said at the field, so nothing is shown here.
 */
const block = computed(() => {
  if (list.error.value) return 'error';
  if (!data.value) return 'loading';
  return data.value.units.length ? 'ready' : 'empty';
});
const ruleWords = computed(() =>
  data.value?.lateFeeRule
    ? lateFeeWords(data.value.lateFeeRule, t, tn, money, num)
    : ''
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="delinquent-units">
    <PageHeader :title="t('delinq.title')" :intro="t('delinq.intro')" />
    <div class="space-y-1" data-field="asOf">
      <StatementBar
        id-base="delinquent"
        :date="asOf"
        compare="none"
        :compare-options="[]"
        compare-words="pl.compare"
        data-test="delinquent-bar"
        @set="setBar"
      />
      <FieldError v-if="fieldErrors.asOf && !dateSaysIt(asOf)" field="asOf">{{
        fieldErrors.asOf
      }}</FieldError>
    </div>

    <StateBlock
      v-if="!fieldErrors.asOf"
      :state="block"
      :rows="4"
      :error="errorWords(list.error.value)"
      @retry="list.load"
    >
      <template #empty
        ><span data-test="delinquent-none">{{
          t('delinq.none', { date: day(data?.asOf ?? asOf) })
        }}</span></template
      >
      <div v-if="data" class="space-y-4">
        <p
          id="delinquent-summary"
          class="font-semibold"
          data-test="delinquent-summary"
        >
          <WholeText :text="summary" />
        </p>
        <Card as="div" class="overflow-x-auto" data-test="delinquent-frame">
          <table
            class="tbl tbl-cards tbl-cards-content"
            aria-labelledby="delinquent-summary"
            data-test="delinquent-table"
          >
            <thead>
              <tr>
                <th scope="col">{{ t('delinq.col.unit') }}</th>
                <th scope="col">{{ t('delinq.col.owners') }}</th>
                <th v-for="b in OVERDUE" :key="b" scope="col" class="num">
                  {{ t(`statement.bucket.${b}`) }}
                </th>
                <th scope="col" class="num">{{ t('delinq.col.overdue') }}</th>
                <th scope="col">{{ t('delinq.col.lastPaid') }}</th>
                <th scope="col" class="num">{{ t('delinq.col.lateFees') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="u in data.units"
                :key="u.unit"
                :data-unit="u.unit"
                data-test="delinquent-row"
              >
                <td
                  class="whitespace-nowrap"
                  :data-label="t('delinq.col.unit')"
                >
                  <router-link
                    :to="{ name: 'unit-ledger', params: { unit: u.unit } }"
                    class="link font-medium"
                    data-test="delinquent-ledger"
                    >{{ u.unit }}</router-link
                  >
                </td>
                <td
                  class="break-words"
                  :data-label="t('delinq.col.owners')"
                  data-test="delinquent-owners"
                >
                  {{ owners(u.unitOwners) }}
                </td>
                <td
                  v-for="b in OVERDUE"
                  :key="b"
                  class="num"
                  :data-label="t(`statement.bucket.${b}`)"
                  :data-bucket="b"
                >
                  {{ fig(u.buckets[b]) }}
                </td>
                <td
                  class="num font-semibold"
                  :data-label="t('delinq.col.overdue')"
                  data-test="delinquent-overdue"
                >
                  {{ money(u.overdue) }}
                </td>
                <td
                  class="whitespace-nowrap"
                  :data-label="t('delinq.col.lastPaid')"
                  data-test="delinquent-last-paid"
                >
                  {{ u.lastPaid ? day(u.lastPaid) : t('delinq.noPayment') }}
                </td>
                <td
                  class="num"
                  :data-label="t('delinq.col.lateFees')"
                  data-test="delinquent-fees"
                >
                  {{ noFees(u) ? '—' : money(u.lateFeesCharged) }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr data-test="delinquent-totals">
                <th scope="row" colspan="2" class="delinq-totals-head">
                  {{ t('delinq.totals') }}
                </th>
                <td
                  v-for="b in OVERDUE"
                  :key="b"
                  class="num"
                  :data-label="t(`statement.bucket.${b}`)"
                >
                  {{ fig(data.totals.buckets[b]) }}
                </td>
                <td
                  class="num font-semibold"
                  :data-label="t('delinq.col.overdue')"
                >
                  {{ money(data.totals.overdue) }}
                </td>
                <td class="cell-none"></td>
                <td
                  class="num"
                  :data-label="t('delinq.col.lateFees')"
                  data-test="delinquent-total-fees"
                >
                  {{ fig(lateFeesTotal) }}
                </td>
              </tr>
            </tfoot>
          </table>
        </Card>
      </div>
    </StateBlock>
    <section v-if="data" class="space-y-1" data-test="delinquent-rule">
      <h2 class="sr-only">{{ t('lateFee.title') }}</h2>
      <Notice v-if="data.lateFeeRule" level="note"
        ><span data-test="delinquent-rule-words"
          >{{ ruleWords
          }}<template v-if="approver"
            >{{ ' ' }}{{ t('delinq.ruleAgent') }}</template
          ></span
        ></Notice
      >
      <Notice v-else level="note"
        ><span data-test="delinquent-rule-none">{{
          t('delinq.noRule')
        }}</span></Notice
      >
      <router-link
        v-if="owner"
        :to="{ name: 'settings', query: { focus: 'late-fee' } }"
        class="link"
        data-test="delinquent-rule-link"
        >{{
          data.lateFeeRule ? t('delinq.changeRule') : t('delinq.setRule')
        }}</router-link
      >
    </section>
  </main>
</template>

<style scoped>
/* Product/UX PRODUCTUX-2 S4-3: as a card, the totals' header spans it
   (task ga6: cards while the content is under 52 rem, as tbl-cards-content). */
@container content (max-width: 831px) {
  .delinq-totals-head {
    display: block;
    text-align: left;
  }
}
</style>
