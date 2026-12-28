<script setup lang="ts">
/**
 * Issue 236 round 3: Collections, who to call this week and why (GET
 * /api/view/collections?asOf[&horizonDays&limit], get_chase_list). The
 * tool's order is the answer: later than usual, overdue, due soon; no
 * sorting. Read-only: sending a reminder is outside Pacioli.
 *
 * Product/UX's answer to the sketch (no S2): its own page, in the owner's
 * menu in the customers' Overdue place under Sales (Overdue one link
 * away); each customer's page is its own route (/collections/:party); no
 * suppliers here. S3-1: how to reach the customer on each item (tel: and
 * mailto: links). S3-2: As of, Due within and Show all in the address, so
 * Back, a reload or a shared link give the same list. S4s: the invoice is
 * the item's link and "How they pay" its only other; the totals, at the
 * list's top, count the whole list.
 *
 * The List template, as Overdue: PageHeader, the filters in a FilterBar
 * inside a form, the list in StateBlock; a refused field is said there.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  GROUPS,
  GROUP_BADGE,
  itemWords,
  listQuery,
  stretchWords,
  type ChaseItem,
  type CollectionsView,
} from '../lib/collections';
import { refusalFocus, viewFieldIssues } from '../lib/fieldRefusal';
import { session, t, tn } from '../lib/session';
import { amt, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { focusFirstFilter } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import Badge from '../components/ui/Badge.vue';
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
import StateBlock from '../components/ui/StateBlock.vue';

usePageTitle(() => t('collections.title'));
const route = useRoute();
const router = useRouter();
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string).trim() : '';
const asOf = computed(() => q('asOf') || today());
const within = computed(() => q('within') || '7');
const all = computed(() => q('all') === '1');
const form = ref({ asOf: asOf.value, within: within.value });
watch(
  () => route.query,
  () => (form.value = { asOf: asOf.value, within: within.value })
);
/** The list's state as the address keeps it (Product/UX S3-2). */
const kept = computed(() =>
  listQuery({ asOf: q('asOf'), within: within.value, all: all.value })
);
function apply() {
  refusedFocus.applied(
    (form.value.asOf || today()) === asOf.value &&
      (form.value.within || '7') === within.value
  );
  void router.replace({
    query: listQuery({
      asOf: form.value.asOf,
      within: form.value.within,
      all: all.value,
    }),
  });
}
function showAll(on: boolean) {
  void router.replace({
    query: listQuery({ asOf: q('asOf'), within: within.value, all: on }),
  });
}
const active = computed(
  () =>
    (q('asOf') && q('asOf') !== today() ? 1 : 0) +
    (q('within') && q('within') !== '7' ? 1 : 0)
);
function clear() {
  form.value = { asOf: today(), within: '7' };
  void router.replace({ query: listQuery({ all: all.value }) });
  focusFirstFilter('collections-as-of');
}

const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus(
  { horizonDays: 'collections-within', asOf: 'collections-as-of' },
  fieldErrors
);
const OWN_WORDS = {
  horizonDays: () => t('collections.withinRefused', { max: '90' }),
};
const list = useLoad(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  try {
    return await api.view<CollectionsView>(token(), 'collections', {
      asOf: asOf.value,
      horizonDays: within.value,
      ...(all.value ? { limit: '20' } : {}),
    });
  } catch (err) {
    const issues = viewFieldIssues(err, OWN_WORDS);
    if (!issues) throw err;
    fieldErrors.value = issues;
    if (moveFocus) refusedFocus.focus();
    return null;
  }
});
onMounted(list.load);
watch(
  () => JSON.stringify([asOf.value, within.value, all.value]),
  () => void list.load()
);

const view = computed(() => list.data.value?.collections ?? null);
const contactOf = (party: string) => list.data.value?.contacts[party] ?? null;
/**
 * A viewer reads no contact details (lead, REVISE v46 S2-1): the view gives
 * none, and the item says nothing of them, not "none recorded".
 */
const viewer = computed(() => session.role === 'viewer');
/** The whole list: those shown and those beyond the limit. */
const count = computed(() =>
  view.value ? view.value.list.length + view.value.more : 0
);
const apartCount = computed(() =>
  view.value
    ? view.value.apart.beingRecorded.count + view.value.apart.useCreditFirst.count
    : 0
);
const docTo = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});
const invoiceTo = (it: ChaseItem) => docTo('SalesInvoice', it.invoice);
const partyTo = (party: string) => ({
  name: 'collections-party',
  params: { party },
  query: kept.value,
});
const overdueTo = computed(() => ({
  name: 'overdue',
  query: q('asOf') ? { asOf: q('asOf') } : {},
}));

const refused = computed(() => Object.keys(fieldErrors.value).length > 0);
/** Ready with anything to show: the list, a stretch warning or set apart. */
const block = computed(() => {
  if (list.error.value) return 'error';
  if (!view.value) return 'loading';
  return count.value || apartCount.value || view.value.stretch.warnings.length
    ? 'ready'
    : 'empty';
});
const refresh = () =>
  list.loading.value ? undefined : list.load({ keep: true });
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="collections">
    <PageHeader :title="t('collections.title')" :intro="t('collections.intro')">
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
    <p>
      <router-link
        :to="overdueTo"
        class="link"
        data-test="collections-overdue"
        >{{ t('collections.everythingOverdue') }}</router-link
      >
    </p>
    <form data-test="collections-form" novalidate @submit.prevent="apply">
      <FilterBar
        :active="active"
        id-base="collections-filters"
        :expanded="refused"
        @clear="clear"
      >
        <div class="space-y-1" data-field="asOf">
          <Label for="collections-as-of">{{ t('assets.asOf') }}</Label>
          <Input
            id="collections-as-of"
            v-model="form.asOf"
            type="date"
            size="sm"
            class="tnum"
            :aria-invalid="!!fieldErrors.asOf"
            data-test="collections-as-of"
          />
          <FieldError v-if="fieldErrors.asOf" field="asOf">{{
            fieldErrors.asOf
          }}</FieldError>
        </div>
        <div class="space-y-1" data-field="horizonDays">
          <Label for="collections-within">{{ t('collections.within') }}</Label>
          <Input
            id="collections-within"
            v-model="form.within"
            type="number"
            inputmode="numeric"
            min="1"
            max="90"
            size="sm"
            class="tnum w-24"
            :aria-invalid="!!fieldErrors.horizonDays"
            data-test="collections-within"
          />
          <FieldError v-if="fieldErrors.horizonDays" field="horizonDays">{{
            fieldErrors.horizonDays
          }}</FieldError>
        </div>
        <Button
          variant="outline"
          size="sm"
          type="submit"
          data-test="collections-apply"
          >{{ t('period.apply') }}</Button
        >
      </FilterBar>
    </form>

    <StateBlock
      v-if="!refused"
      :state="block"
      :rows="4"
      :error="errorWords(list.error.value)"
      retry-focus="block"
      @retry="list.load"
    >
      <template #empty
        ><span data-test="collections-none">{{
          t('collections.none')
        }}</span></template
      >
      <div v-if="view" id="collections-list" class="space-y-4">
        <NotesInDoubtNotice :doubt="view.notesInDoubt" list />
        <OpenAmountsInDoubtNotice :doubt="view.openAmountsInDoubt" list />
        <Notice
          v-if="view.company.delayUsed.basis === 'none'"
          level="note"
          data-test="collections-no-history"
          >{{
            t('collections.noHistory', {
              days: String(view.defaults.lookbackDays),
            })
          }}</Notice
        >
        <section class="space-y-3" aria-labelledby="collections-call">
          <div class="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="collections-call" class="font-semibold">
              {{
                t('collections.callThisWeek', {
                  shown: String(view.list.length),
                  count: String(count),
                })
              }}
            </h2>
            <Button
              v-if="view.more > 0 || all"
              variant="ghost"
              size="sm"
              :aria-pressed="all ? 'true' : 'false'"
              data-test="collections-show-all"
              @click="showAll(!all)"
              >{{
                all ? t('collections.showFewer') : t('collections.showAll')
              }}</Button
            >
          </div>
          <!-- Product/UX S4: the totals count the whole list, at its top. -->
          <p
            v-if="count"
            class="text-sm text-text-muted"
            data-test="collections-totals"
          >
            {{ t('collections.totals') }}
            <template v-for="(g, i) in GROUPS" :key="g">
              <span :data-group="g"
                >{{ i ? ' · ' : ' '
                }}{{
                  t('collections.groupTotal', {
                    group: t(`collections.group.${g}`),
                    count: String(view.groups[g].count),
                    total: amt(view.groups[g].outstanding, view.currency),
                  })
                }}</span
              >
            </template>
          </p>
          <p v-if="!count" data-test="collections-none">
            {{ t('collections.none') }}
          </p>
          <ul v-else class="space-y-3" data-test="collections-items">
            <li v-for="it in view.list" :key="it.invoice">
              <Card
                class="p-4 space-y-1"
                :data-party="it.party"
                :data-group="it.group"
                data-test="collections-item"
              >
                <div
                  class="flex flex-wrap items-baseline justify-between gap-2"
                >
                  <p
                    class="
                      font-semibold
                      break-words
                      flex flex-wrap
                      items-baseline
                      gap-x-2
                    "
                  >
                    <Badge :variant="GROUP_BADGE[it.group]">{{
                      t(`collections.group.${it.group}`)
                    }}</Badge>
                    <span>{{ it.party }}</span>
                    ·
                    <router-link
                      :to="invoiceTo(it)"
                      class="link id"
                      data-test="collections-invoice"
                      >{{ it.invoice }}</router-link
                    >
                  </p>
                  <span class="tnum font-semibold text-right">
                    {{ amt(it.outstanding, view.currency) }}
                    <span
                      v-if="it.foreign"
                      class="block text-sm text-text-muted"
                      data-test="collections-foreign"
                      >{{ amt(it.foreign.amount, it.foreign.currency) }}</span
                    >
                  </span>
                </div>
                <p data-test="collections-why">{{ itemWords(it) }}</p>
                <p
                  v-if="it.creditLeft"
                  class="text-sm"
                  data-test="collections-credit-left"
                >
                  {{
                    t('collections.creditLeft', {
                      amount: amt(it.creditLeft, view.currency),
                    })
                  }}
                </p>
                <!-- Product/UX S3-1: how to reach them, on the item. -->
                <p
                  class="text-sm flex flex-wrap gap-x-2"
                  data-test="collections-contact"
                >
                  <template v-if="!viewer && contactOf(it.party)?.phone">
                    <a
                      :href="`tel:${contactOf(it.party)!.phone}`"
                      class="link"
                      data-test="collections-phone"
                      >{{ contactOf(it.party)!.phone }}</a
                    >
                  </template>
                  <template
                    v-if="
                      !viewer &&
                      contactOf(it.party)?.phone &&
                      contactOf(it.party)?.email
                    "
                  >
                    ·
                  </template>
                  <template v-if="!viewer && contactOf(it.party)?.email">
                    <a
                      :href="`mailto:${contactOf(it.party)!.email}`"
                      class="link"
                      data-test="collections-email"
                      >{{ contactOf(it.party)!.email }}</a
                    >
                  </template>
                  <template v-if="!viewer">
                    <span
                      v-if="
                        !contactOf(it.party)?.phone &&
                        !contactOf(it.party)?.email
                      "
                      class="text-text-muted"
                      data-test="collections-no-contact"
                      >{{ t('collections.noContact') }}</span
                    >
                    ·
                  </template>
                  <router-link
                    :to="partyTo(it.party)"
                    class="link"
                    data-test="collections-how"
                    >{{ t('collections.howTheyPay') }}</router-link
                  >
                </p>
              </Card>
            </li>
          </ul>
        </section>

        <Notice
          v-if="view.stretch.warnings.length"
          level="attention"
          :title="t('collections.stretch.title')"
          data-test="collections-stretch"
        >
          <ul class="space-y-1">
            <li
              v-for="w in view.stretch.warnings"
              :key="w.party"
              :data-party="w.party"
            >
              {{ stretchWords(w) }}
              {{
                t('collections.stretch.open', {
                  open: amt(w.open, view.currency),
                  overdue: amt(w.overdue, view.currency),
                })
              }}
              <router-link
                :to="partyTo(w.party)"
                class="link"
                data-test="collections-stretch-how"
                >{{ t('collections.howTheyPay') }}</router-link
              >
            </li>
          </ul>
        </Notice>

        <details
          v-if="apartCount"
          class="text-sm"
          data-test="collections-apart"
        >
          <summary class="font-semibold cursor-pointer">
            {{ t('collections.apart.title', { count: String(apartCount) }) }}
          </summary>
          <ul class="mt-2 space-y-1">
            <li
              v-for="it in view.apart.beingRecorded.items"
              :key="`r-${it.invoice}`"
              data-test="collections-apart-recorded"
            >
              <router-link :to="invoiceTo(it)" class="link id">{{
                it.invoice
              }}</router-link>
              ({{ it.party }}, {{ amt(it.outstanding, view.currency) }}):
              {{ t('collections.apart.recorded') }}
              <span class="inline-flex flex-wrap gap-x-2">
                <router-link
                  v-for="b in it.by"
                  :key="b.name"
                  :to="docTo(b.schemaName, b.name)"
                  class="link id"
                  >{{ b.name }}</router-link
                >
              </span>
            </li>
            <li
              v-for="it in view.apart.useCreditFirst.items"
              :key="`c-${it.invoice}`"
              data-test="collections-apart-credit"
            >
              <router-link :to="invoiceTo(it)" class="link id">{{
                it.invoice
              }}</router-link>
              ({{ it.party }}, {{ amt(it.outstanding, view.currency) }}):
              {{
                t('collections.apart.credit', {
                  amount: amt(it.creditUsed, view.currency),
                })
              }}
            </li>
          </ul>
        </details>
        <p
          v-if="view.stretch.notEnoughHistory.length"
          class="text-sm text-text-muted"
          data-test="collections-not-enough"
        >
          {{
            tn(
              'collections.notEnoughHistory',
              view.stretch.notEnoughHistory.length
            )
          }}
        </p>
      </div>
    </StateBlock>
  </main>
</template>
