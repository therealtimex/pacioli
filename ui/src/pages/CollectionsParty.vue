<script setup lang="ts">
/**
 * Issue 236 round 3: how one customer pays (GET
 * /api/view/collections-party?asOf&party, get_payment_behaviour with
 * party). Its own route, so it can be linked and Back works (Product/UX
 * Q2): back to Collections with the list's state from the address; the
 * figures (paid-late days, invoices, on-time share, the delay used and
 * its basis), the stretch line, how to reach them, the cash events to
 * check the figure by hand (a table from 640 px, labelled cards under
 * it), what was settled without cash, and the customer's statement.
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import {
  listQuery,
  stretchWords,
  usualWords,
  type PartyView,
} from '../lib/collections';
import { thisMonth } from '../lib/statement';
import { session, t, tn } from '../lib/session';
import { amt, day, num, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import Card from '../components/ui/Card.vue';
import NotesInDoubtNotice from '../components/NotesInDoubtNotice.vue';
import OpenAmountsInDoubtNotice from '../components/OpenAmountsInDoubtNotice.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const route = useRoute();
const party = computed(() => String(route.params.party ?? ''));
usePageTitle(() => party.value || t('collections.title'));
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string).trim() : '';
const asOf = computed(() => q('asOf') || today());
const back = computed(() => ({
  to: {
    name: 'collections',
    query: listQuery({
      asOf: q('asOf'),
      within: q('within'),
      all: q('all') === '1',
    }),
  },
  label: t('collections.title'),
}));

const read = useLoad(async () =>
  api.view<PartyView>(token(), 'collections-party', {
    asOf: asOf.value,
    party: party.value,
  })
);
onMounted(read.load);
watch(
  () => JSON.stringify([asOf.value, party.value]),
  () => void read.load()
);
const b = computed(() => read.data.value?.behaviour ?? null);
const c = computed(() => b.value?.customers[0] ?? null);
const contact = computed(() => read.data.value?.contact ?? null);
/**
 * A viewer reads no contact details and may not open the statement (lead,
 * REVISE v46 S2-1 and S4-2): neither line is shown.
 */
const viewer = computed(() => session.role === 'viewer');
const block = computed(() => {
  if (read.error.value) return 'error';
  if (!read.data.value) return 'loading';
  return c.value ? 'ready' : 'empty';
});
const statementTo = computed(() => {
  const m = thisMonth(asOf.value);
  return {
    name: 'party-statement',
    query: { party: party.value, from: m.from, to: asOf.value },
  };
});
const docTo = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="collections-party">
    <PageHeader
      :title="party"
      :intro="t('collections.party.intro')"
      :back="back"
    />
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(read.error.value)"
      retry-focus="block"
      @retry="read.load"
    >
      <template #empty
        ><span data-test="collections-party-none">{{
          t('collections.party.none')
        }}</span></template
      >
      <div v-if="b && c" class="space-y-4">
        <NotesInDoubtNotice :doubt="b.notesInDoubt" />
        <OpenAmountsInDoubtNotice :doubt="b.openAmountsInDoubt" />
        <Card class="p-4 space-y-2" data-test="collections-party-figures">
          <p class="font-semibold" data-test="collections-party-says">
            {{
              c.paidLateDays === null
                ? t('collections.party.noFigure', {
                    days: String(b.defaults.lookbackDays),
                  })
                : tn('collections.party.figure', c.n, {
                    days: num(c.paidLateDays),
                  })
            }}
          </p>
          <p v-if="c.onTimeShare" data-test="collections-party-on-time">
            {{
              t('collections.party.onTime', {
                percent: num(c.onTimeShare.percent),
              })
            }}
          </p>
          <p data-test="collections-party-delay">
            {{ usualWords(c.delayUsed) || t('collections.party.noDelay') }}
          </p>
          <p
            v-if="c.stretch.status === 'warn'"
            data-test="collections-party-stretch"
          >
            {{ stretchWords({ party: c.party, ...c.stretch }) }}
          </p>
          <p class="text-sm">
            {{
              t('collections.party.open', {
                open: amt(c.open.total, b.currency),
                overdue: amt(c.open.overdue, b.currency),
              })
            }}
          </p>
          <p
            v-if="!viewer"
            class="text-sm flex flex-wrap gap-x-2"
            data-test="collections-contact"
          >
            <a
              v-if="contact?.phone"
              :href="`tel:${contact.phone}`"
              class="link"
              data-test="collections-phone"
              >{{ contact.phone }}</a
            >
            <template v-if="contact?.phone && contact?.email"> · </template>
            <a
              v-if="contact?.email"
              :href="`mailto:${contact.email}`"
              class="link"
              data-test="collections-email"
              >{{ contact.email }}</a
            >
            <span
              v-if="!contact?.phone && !contact?.email"
              class="text-text-muted"
              data-test="collections-no-contact"
              >{{ t('collections.noContact') }}</span
            >
            ·
            <router-link
              :to="statementTo"
              class="link"
              data-test="collections-statement"
              >{{ t('collections.party.statement') }}</router-link
            >
          </p>
        </Card>

        <section class="space-y-2" aria-labelledby="collections-events">
          <h2 id="collections-events" class="font-semibold">
            {{
              t('collections.party.events', {
                from: day(b.window.fromDate),
                to: day(b.window.toDate),
              })
            }}
          </h2>
          <p v-if="!b.events.length" data-test="collections-party-no-events">
            {{ t('collections.party.noEvents') }}
          </p>
          <div v-else class="overflow-x-auto">
            <table
              class="tbl tbl-cards-wide"
              role="table"
              data-test="collections-party-table"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('collections.col.date') }}</th>
                  <th role="columnheader">
                    {{ t('collections.col.invoice') }}
                  </th>
                  <th role="columnheader">
                    {{ t('collections.col.document') }}
                  </th>
                  <th role="columnheader">{{ t('collections.col.due') }}</th>
                  <th class="num th-wrap" role="columnheader">
                    {{ t('collections.col.days') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('collections.col.amount') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('collections.col.weight') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="(e, i) in b.events"
                  :key="`${e.document}-${e.invoice}-${i}`"
                  role="row"
                  data-test="collections-event"
                >
                  <td
                    role="cell"
                    class="tnum whitespace-nowrap"
                    :data-label="t('collections.col.date')"
                  >
                    {{ day(e.date) }}
                  </td>
                  <td role="cell" :data-label="t('collections.col.invoice')">
                    <router-link
                      :to="docTo('SalesInvoice', e.invoice)"
                      class="link id whitespace-nowrap"
                      >{{ e.invoice }}</router-link
                    >
                  </td>
                  <td role="cell" :data-label="t('collections.col.document')">
                    <router-link
                      :to="docTo(e.schemaName, e.document)"
                      class="link id whitespace-nowrap"
                      >{{ e.document }}</router-link
                    >
                  </td>
                  <td
                    role="cell"
                    class="tnum whitespace-nowrap"
                    :data-label="t('collections.col.due')"
                  >
                    {{ day(e.dueDate) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('collections.col.days')"
                  >
                    {{ e.days }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('collections.col.amount')"
                  >
                    {{ amt(e.amount, b.currency) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('collections.col.weight')"
                  >
                    {{
                      e.noCash
                        ? t('collections.noCash')
                        : amt(e.weight, b.currency)
                    }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <Notice
          v-if="c.settledWithoutCash.invoices > 0"
          level="note"
          data-test="collections-party-without-cash"
          >{{
            tn('collections.party.withoutCash', c.settledWithoutCash.invoices, {
              amount: amt(c.settledWithoutCash.amount, b.currency),
            })
          }}</Notice
        >
      </div>
    </StateBlock>
  </main>
</template>
