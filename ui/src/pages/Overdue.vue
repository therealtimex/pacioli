<script setup lang="ts">
/**
 * r30 (#45): open documents past due as at a date, by party (GET
 * /api/view/overdue?asOf&minDaysOverdue&side): each party's documents with
 * days overdue and outstanding, its total, and the list's total. Customers
 * or suppliers; at least N days overdue. Each party links to its
 * statement; each document to its page. In the address; a value the view
 * refuses is said at its field. Read-only: sending a reminder is outside
 * Pacioli.
 *
 * Task ga2 (G3 area 2, issue 144): the List template. PageHeader (title,
 * intro, Refresh), the side tabs, then As of and At least N days in a
 * FilterBar inside a form (Enter or Apply applies; Clear drops typed
 * values too and applies at once; what's set is read from the address:
 * Product/UX ga2 Q2); how days are counted is a note; the list in
 * StateBlock, the summary (how many, and the total) at its top, 25
 * parties a page with Pager (the page in the address).
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  overdueTotal,
  thisMonth,
  type OverdueView,
  type Side,
} from '../lib/statement';
import {
  refusalFocus,
  viewFieldIssues,
  type OwnWords,
} from '../lib/fieldRefusal';
import { session, t, tn } from '../lib/session';
import { amt, day, num, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import NotesInDoubtNotice from '../components/NotesInDoubtNotice.vue';
import OpenAmountsInDoubtNotice from '../components/OpenAmountsInDoubtNotice.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';

usePageTitle(() => t('overdue.title'));
const route = useRoute();
const router = useRouter();
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string).trim() : '';
const asOf = computed(() => q('asOf') || today());
const side = computed<Side>(() =>
  q('side') === 'payable' ? 'payable' : 'receivable'
);
const minDays = computed(() => q('min') || '1');
const form = ref({ asOf: asOf.value, min: minDays.value });
watch(
  () => route.query,
  () => (form.value = { asOf: asOf.value, min: minDays.value })
);
// A new filter or side starts at page 1 (no `page`).
function apply() {
  // Task sw1: a refusal of what the owner applied takes focus to its field;
  // nothing new to read: a refusal already shown stays, focus to it.
  refusedFocus.applied(
    (form.value.asOf || today()) === asOf.value &&
      (form.value.min || '1') === minDays.value
  );
  void router.replace({
    query: {
      ...withoutPage(route.query),
      asOf: form.value.asOf || undefined,
      min: form.value.min && form.value.min !== '1' ? form.value.min : undefined,
    },
  });
}
function setSide(v: string) {
  void router.replace({
    query: {
      ...withoutPage(route.query),
      side: v === 'payable' ? 'payable' : undefined,
    },
  });
}
/** FilterBar: As of other than today, days other than 1, from the address. */
const active = computed(
  () =>
    (q('asOf') && q('asOf') !== today() ? 1 : 0) +
    (q('min') && q('min') !== '1' ? 1 : 0)
);
/** Clear: today and 1 day, typed values dropped too, applied at once. */
function clear() {
  form.value = { asOf: today(), min: '1' };
  const { asOf: _a, min: _m, ...rest } = withoutPage(route.query);
  void [_a, _m];
  void router.replace({ query: rest });
  focusFirstFilter('overdue-as-of');
}

/**
 * Task sw1 (issue 151; Product/UX ga2 ask 2), on the shared path since
 * task vf1 (issue 153, lib/fieldRefusal.ts): the view's refusal of a field
 * in the owner's language. The days keep their own sentence, with the
 * view's bound (params.max: a whole number from 1 to 36,500, agent-tools
 * viewHttp.ts overdueQuery).
 */
const OWN_WORDS: OwnWords = {
  minDaysOverdue: (i) =>
    t('overdue.minDaysRefused', { max: num(i.params?.max ?? '') }),
};

const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus(
  { minDaysOverdue: 'overdue-min', asOf: 'overdue-as-of' },
  fieldErrors
);
const list = useLoad(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  try {
    return (
      await api.view<{ overdue: OverdueView }>(token(), 'overdue', {
        asOf: asOf.value,
        minDaysOverdue: minDays.value,
        side: side.value,
      })
    ).overdue;
  } catch (err) {
    const issues = viewFieldIssues(err, OWN_WORDS);
    if (!issues) throw err;
    fieldErrors.value = issues;
    if (moveFocus) refusedFocus.focus();
    return null;
  }
});
onMounted(list.load);
// Another date, days or side reads again; another page doesn't.
watch(
  () => JSON.stringify([asOf.value, minDays.value, side.value]),
  () => void list.load()
);
const total = computed(() =>
  list.data.value ? overdueTotal(list.data.value) : '0.00'
);
/** A party's statement for the month of the list's date. */
const statementTo = (party: string) => {
  const m = thisMonth(asOf.value);
  return {
    name: 'party-statement',
    query: {
      party,
      from: m.from,
      to: asOf.value,
      ...(side.value === 'payable' ? { side: 'payable' } : {}),
    },
  };
};
const docTo = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});

/** Task ga2: 25 parties a page; a new page moves focus to the list. */
const { page, shown, total: parties } = useListPage(
  () => list.data.value?.parties ?? [],
  '#overdue-list'
);
/**
 * StateBlock's state. A value the view refused is said at its field, with
 * nothing read: no StateBlock then (`refused`).
 */
const refused = computed(() => Object.keys(fieldErrors.value).length > 0);
const block = computed(() => {
  if (list.error.value) return 'error';
  if (!list.data.value) return 'loading';
  return list.data.value.parties.length ? 'ready' : 'empty';
});
/** Refresh: read again, keeping the list shown until the answer. */
const refresh = () =>
  list.loading.value ? undefined : list.load({ keep: true });
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="overdue">
    <PageHeader :title="t('overdue.title')" :intro="t('overdue.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="list.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <Tabs
      :model-value="side"
      :items="[
        {
          value: 'receivable',
          label: t('overdue.side.receivable'),
          attrs: { 'data-side': 'receivable' },
        },
        {
          value: 'payable',
          label: t('overdue.side.payable'),
          attrs: { 'data-side': 'payable' },
        },
      ]"
      :label="t('overdue.side.label')"
      id-base="overdue-side"
      controls="overdue-panel"
      data-test="overdue-side"
      @update:model-value="setSide"
    />
    <div
      id="overdue-panel"
      role="tabpanel"
      :aria-labelledby="`overdue-side-${side}`"
      class="space-y-4"
    >
      <!-- Product/UX ga2 Q2: typed values apply by Enter or Apply. -->
      <form data-test="overdue-form" novalidate @submit.prevent="apply">
        <!-- Task vf1 (sw1 S4-1): narrow, a refused field opens the fold. -->
        <FilterBar
          :active="active"
          id-base="overdue-filters"
          :expanded="refused"
          @clear="clear"
        >
          <div class="space-y-1" data-field="asOf">
            <Label for="overdue-as-of">{{ t('assets.asOf') }}</Label>
            <Input
              id="overdue-as-of"
              v-model="form.asOf"
              type="date"
              size="sm"
              class="tnum"
              :aria-invalid="!!fieldErrors.asOf"
              data-test="overdue-as-of"
            />
            <FieldError v-if="fieldErrors.asOf" field="asOf">{{
              fieldErrors.asOf
            }}</FieldError>
          </div>
          <div class="space-y-1" data-field="minDaysOverdue">
            <Label for="overdue-min">{{ t('overdue.minDays') }}</Label>
            <Input
              id="overdue-min"
              v-model="form.min"
              type="number"
              inputmode="numeric"
              min="1"
              size="sm"
              class="tnum w-24"
              :aria-invalid="!!fieldErrors.minDaysOverdue"
              data-test="overdue-min"
            />
            <FieldError
              v-if="fieldErrors.minDaysOverdue"
              field="minDaysOverdue"
              >{{ fieldErrors.minDaysOverdue }}</FieldError
            >
          </div>
          <Button
            variant="outline"
            size="sm"
            type="submit"
            data-test="overdue-apply"
            >{{ t('period.apply') }}</Button
          >
        </FilterBar>
      </form>
      <NotesInDoubtNotice :doubt="list.data.value?.notesInDoubt" list />
      <OpenAmountsInDoubtNotice
        :doubt="list.data.value?.openAmountsInDoubt"
        list
      />
      <Notice level="note">{{ t('overdue.dueHelp') }}</Notice>
      <!-- Issue 236 round 3: who to call first is on Collections. -->
      <p v-if="side === 'receivable'" data-test="overdue-collections">
        {{ t('overdue.toCollections') }}:
        <router-link
          :to="{
            name: 'collections',
            query: q('asOf') ? { asOf: q('asOf') } : {},
          }"
          class="link"
          >{{ t('collections.title') }}</router-link
        >
      </p>

      <StateBlock
        v-if="!refused"
        :state="block"
        :rows="4"
        :error="errorWords(list.error.value)"
        retry-focus="block"
        @retry="list.load"
      >
        <template #empty
          ><span v-if="list.data.value" data-test="overdue-none">{{
            tn(
              `overdue.none.${list.data.value.side}`,
              list.data.value.minDaysOverdue,
              { date: day(list.data.value.asOf) }
            )
          }}</span></template
        >
        <div v-if="list.data.value" id="overdue-list" class="space-y-4">
          <p class="font-semibold" data-test="overdue-summary">
            {{
              tn(
                `overdue.summary.${list.data.value.side}`,
                list.data.value.count,
                {
                  total: amt(total),
                  date: day(list.data.value.asOf),
                }
              )
            }}
          </p>
          <Card
            v-for="p in shown"
            :key="p.party"
            class="p-4 space-y-2"
            :data-party="p.party"
            data-test="overdue-party"
          >
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h2 class="font-semibold break-words">
                <!-- Issue 236 round 3 (REVISE v46 S4-2): a viewer may not open
                     a statement; its name only. -->
                <span v-if="session.role === 'viewer'">{{ p.party }}</span>
                <router-link
                  v-else
                  :to="statementTo(p.party)"
                  class="link"
                  data-test="overdue-statement"
                  >{{ p.party }}</router-link
                >
              </h2>
              <span
                class="tnum font-semibold"
                data-test="overdue-party-total"
                >{{ amt(p.total) }}</span
              >
            </div>
            <!-- Task ga8 (G3 §3c, issue 169): cards up to 639 px. As a table
                 from 480 px it scrolled sideways at 480 (18–52 px, en and pl);
                 Product/UX's rule is cards a step earlier, never a scroll. -->
            <div class="overflow-x-auto">
              <table
                class="tbl tbl-cards-wide"
                role="table"
                data-test="overdue-party-table"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('overdue.col.document') }}</th>
                    <th role="columnheader">{{ t('overdue.col.date') }}</th>
                    <th role="columnheader">{{ t('overdue.col.due') }}</th>
                    <!-- Task gp1 (Product/UX gp1 S3-1): the header wraps, so
                         the table fits the 560 px panel in English. -->
                    <th class="num th-wrap" role="columnheader">
                      {{ t('overdue.col.days') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('overdue.col.outstanding') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="it in p.items"
                    :key="it.schemaName + it.name"
                    role="row"
                    :data-document="it.name"
                    data-test="overdue-item"
                  >
                    <td role="cell">
                      <router-link
                        :to="docTo(it.schemaName, it.name)"
                        class="link id whitespace-nowrap"
                        >{{ it.name }}</router-link
                      >
                    </td>
                    <td
                      role="cell"
                      class="tnum whitespace-nowrap"
                      :data-label="t('overdue.col.date')"
                    >
                      {{ day(it.date) }}
                    </td>
                    <!-- r50 (#45 tools): what the days are counted from. -->
                    <td
                      role="cell"
                      class="tnum whitespace-nowrap"
                      :data-label="t('overdue.col.due')"
                      data-test="overdue-due"
                    >
                      {{ day(it.dueDate) }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('overdue.col.days')"
                      data-test="overdue-days"
                    >
                      {{ it.daysOverdue }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('overdue.col.outstanding')"
                    >
                      {{ amt(it.outstanding) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
          <Pager :total="parties" :page="page" />
        </div>
      </StateBlock>
    </div>
  </main>
</template>
