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
import { amt, day, num, today } from '../lib/format';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { toUnits, unitsToString } from '../lib/money';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';

usePageTitle(() => t('delinq.title'));
const route = useRoute();
const router = useRouter();
const approver = computed(() => session.role === 'approver');
const owner = computed(() => isOwnerSignIn());
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string).trim() : '';
const asOf = computed(() => q('asOf') || today());
const form = ref({ asOf: asOf.value });
watch(
  () => route.query,
  () => (form.value = { asOf: asOf.value })
);
function apply() {
  const query = { ...route.query, asOf: form.value.asOf || undefined };
  // Task vf1: a refusal of what the owner applied takes focus to its field.
  refusedFocus.applied(sameQuery(route.query, query));
  void router.replace({ query });
}

const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus({ asOf: 'delinquent-as-of' }, fieldErrors);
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
const ruleWords = computed(() =>
  data.value?.lateFeeRule
    ? lateFeeWords(data.value.lateFeeRule, t, tn, money, num)
    : ''
);
</script>

<template>
  <main
    class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4"
    data-test="delinquent-units"
  >
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('delinq.title') }}</h1>
      <p class="text-text-muted">{{ t('delinq.intro') }}</p>
    </div>
    <form
      class="flex flex-wrap items-end gap-3"
      data-test="delinquent-form"
      novalidate
      @submit.prevent="apply"
    >
      <div class="space-y-1" data-field="asOf">
        <Label for="delinquent-as-of">{{ t('assets.asOf') }}</Label>
        <Input
          id="delinquent-as-of"
          v-model="form.asOf"
          type="date"
          size="sm"
          class="tnum"
          :aria-invalid="!!fieldErrors.asOf"
          data-test="delinquent-as-of"
        />
        <FieldError v-if="fieldErrors.asOf" field="asOf">{{
          fieldErrors.asOf
        }}</FieldError>
      </div>
      <Button variant="outline" size="sm" type="submit">{{
        t('period.apply')
      }}</Button>
    </form>

    <Alert v-if="list.error.value" tone="error">{{ list.error.value }}</Alert>
    <Skeleton
      v-if="list.loading.value && !list.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <template v-if="data">
      <EmptyState v-if="!data.units.length" data-test="delinquent-none">
        {{ t('delinq.none', { date: day(data.asOf) }) }}
      </EmptyState>
      <template v-else>
        <p
          id="delinquent-summary"
          class="font-semibold"
          data-test="delinquent-summary"
        >
          {{ summary }}
        </p>
        <Card as="div" class="overflow-x-auto" data-test="delinquent-frame">
          <table
            class="tbl tbl-cards"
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
      </template>
      <section class="space-y-1 text-sm" data-test="delinquent-rule">
        <h2 class="sr-only">{{ t('lateFee.title') }}</h2>
        <p v-if="data.lateFeeRule" data-test="delinquent-rule-words">
          {{ ruleWords }}
          <template v-if="approver">{{ t('delinq.ruleAgent') }}</template>
        </p>
        <p v-else data-test="delinquent-rule-none">{{ t('delinq.noRule') }}</p>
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
    </template>
  </main>
</template>

<style scoped>
/* Product/UX PRODUCTUX-2 S4-3: as a card, the totals' header spans it. */
@media (max-width: 479px) {
  .delinq-totals-head {
    display: block;
    text-align: left;
  }
}
</style>
