<script setup lang="ts">
/**
 * ui r186 (issue 104 P6, core r138; Product/UX words-r186): a unit's
 * ledger (GET /api/view/unit-ledger?unit): each invoice billed for the
 * unit with the unit owner it billed (and the dates of their ownership),
 * what was billed, paid and is outstanding, and the unit's outstanding.
 *
 * Under it, headed "All units" (Product/UX r186 S3: the tie is about
 * every unit, not this one), the units' outstanding against the
 * receivable account, worded from the figures (lib/association tieWords),
 * never from the server's sentence.
 *
 * ui r189 (core r140; Product/UX words-r186f H): above the lines, the
 * unit's owners in date order (from GET /api/view/property-units), a
 * withdrawn change kept, muted and marked. A unit that isn't in the books
 * gets the page's plain title (Product/UX r186 S4-5).
 *
 * Task ga6 (G3 area 7, issue 163): the Report template, a ledger at 72 rem
 * (Product/UX ga6 Q5). PageHeader with back where it was opened from, else
 * to the units; a unit not in the books StateBlock's empty state; the
 * unit's outstanding in the figure size above the lines (Product/UX ga6
 * S4-1: it is every invoice's, not a page's); the lines with a Pager of
 * 50; a withdrawn owner still billed an attention at the owners; a tie
 * that holds a note, one that doesn't an attention.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  creditNoteFacts,
  isCredit,
  ownerHistory,
  ownerWords,
  splitAround,
  tieWords,
  unsigned,
  withdrawnStillBilled,
  type PropertyUnitsAnswer,
  type UnitLedgerAnswer,
} from '../lib/association';
import { amt, day } from '../lib/format';
import { andList } from '../lib/projectComparison';
import { session, t, tn } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { useBackLink } from '../lib/backLink';
import { useListPage } from '../lib/listPage';
import { errorWords, recordState } from '../lib/pageState';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import WholeText from '../components/WholeText.vue';

const route = useRoute();
/** A unit that doesn't exist: said in words, not as an error. */
const missing = ref(false);
const unit = computed(() => String(route.params.unit ?? ''));
usePageTitle(() =>
  missing.value
    ? t('unitLedger.titlePlain')
    : t('unitLedger.title', { unit: unit.value })
);

const ledger = useLoad<UnitLedgerAnswer | null>(async () => {
  missing.value = false;
  try {
    return (
      await api.view<{ unitLedger: UnitLedgerAnswer }>(token(), 'unit-ledger', {
        unit: unit.value,
      })
    ).unitLedger;
  } catch (err) {
    if (err instanceof ApiError && err.code === 'NOT_FOUND') {
      missing.value = true;
      return null;
    }
    throw err;
  }
});
onMounted(ledger.load);
watch(unit, () => void ledger.load());

const data = computed(() => ledger.data.value ?? null);
const { back } = useBackLink(() => ({
  to: { name: 'units' },
  label: t('unitLedger.back'),
}));
/** The ledger: not in the books, a failure, loading, or read. */
const block = computed(() =>
  missing.value
    ? 'empty'
    : recordState(Boolean(data.value), ledger.error.value)
);
/** A ledger's page: 50 lines (G3 Report template). */
const LEDGER_PAGE = 50;
const {
  page,
  shown: lines,
  total,
} = useListPage(
  () => data.value?.lines ?? [],
  '#unit-ledger-lines',
  LEDGER_PAGE
);

/** The unit's owners, a withdrawn change kept (null until read). */
const owners = useLoad<ReturnType<typeof ownerHistory> | null>(async () => {
  try {
    const out = await api.view<{ propertyUnits: PropertyUnitsAnswer }>(
      token(),
      'property-units',
      { includeDisabled: 'true' }
    );
    const u = out.propertyUnits.units.find((x) => x.name === unit.value);
    return u ? ownerHistory(u) : null;
  } catch {
    // The ledger says what's wrong; the owners are only beside it.
    return null;
  }
});
onMounted(owners.load);
watch(unit, () => void owners.load());
const money = (v: string) => amt(v);

/**
 * task u104 (h104 S4-2; Product/UX PRODUCTUX-1 Q5): posted invoices that
 * still bill a withdrawn owner, one warning per owner, each invoice linked.
 * The sentence is split around its {invoices}, so the numbers are links.
 */
const MARK = '\u0000INVOICES\u0000';
const stillBilled = computed(() =>
  data.value && owners.data.value
    ? withdrawnStillBilled(data.value.lines, owners.data.value).map((x) => {
        const [before, after] = splitAround(
          tn(
            // Product/UX PRODUCTUX-2 S4-2: a viewer gets the fact only.
            session.role === 'approver'
              ? 'unitLedger.withdrawnBilled'
              : 'unitLedger.withdrawnBilledFact',
            x.invoices.length,
            { invoices: MARK, name: x.party }
          ),
          MARK
        );
        // The list's own "," and "and", with a slot per invoice.
        const listed = andList(
          x.invoices.map((_, i) => `\u0001${i}\u0001`),
          session.lang
        )
          .split(/\u0001(\d+)\u0001/)
          .map((part, i) =>
            i % 2 ? { invoice: x.invoices[Number(part)] } : { text: part }
          );
        return { party: x.party, before, after, listed };
      })
    : []
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="unit-ledger">
    <PageHeader
      :title="
        missing ? t('unitLedger.titlePlain') : t('unitLedger.title', { unit })
      "
      :back="back"
    />
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(ledger.error.value)"
      @retry="ledger.load"
    >
      <template #empty
        ><span data-test="unit-ledger-missing">{{
          t('propUnits.refused.noUnit', { unit })
        }}</span></template
      >
      <div v-if="data" class="space-y-4">
        <section
          v-if="owners.data.value"
          class="space-y-1"
          data-test="unit-ledger-owners"
        >
          <h2 class="text-lg font-semibold">{{ t('unitLedger.owners') }}</h2>
          <ul v-if="owners.data.value.length" class="space-y-0.5 text-sm">
            <li
              v-for="o in owners.data.value"
              :key="`${o.fromDate} ${o.party} ${o.withdrawn}`"
              :class="o.withdrawn ? 'text-text-muted' : ''"
              :data-withdrawn="o.withdrawn ? 'true' : undefined"
              data-test="unit-ledger-owner-row"
            >
              <WholeText
                :text="
                  o.withdrawn
                    ? t('unitLedger.ownerWithdrawn', {
                        name: o.party,
                        date: o.fromDate,
                      })
                    : t('propUnits.ownerFrom', {
                        name: o.party,
                        date: o.fromDate,
                      })
                "
              />
            </li>
          </ul>
          <!-- Product/UX PRODUCTUX-1 S4-3: also when every change was withdrawn. -->
          <p
            v-if="owners.data.value.every((o) => o.withdrawn)"
            class="text-sm text-text-muted"
            data-test="unit-ledger-owners-none"
          >
            {{ t('unitLedger.ownersNone') }}
          </p>
          <Notice
            v-if="stillBilled.length"
            level="attention"
            data-test="unit-ledger-withdrawn-billed"
          >
            <p
              v-for="x in stillBilled"
              :key="x.party"
              :data-party="x.party"
              data-test="unit-ledger-withdrawn-line"
            >
              {{ x.before
              }}<template v-for="(p, i) in x.listed" :key="i"
                ><router-link
                  v-if="'invoice' in p"
                  :to="{
                    name: 'document',
                    params: { schemaName: 'SalesInvoice', name: p.invoice },
                  }"
                  class="link whitespace-nowrap"
                  data-test="unit-ledger-withdrawn-invoice"
                  >{{ p.invoice }}</router-link
                ><template v-else>{{ p.text }}</template></template
              >{{ x.after }}
            </p>
          </Notice>
        </section>
        <p class="text-figure" data-test="unit-ledger-outstanding">
          {{
            t(
              isCredit(data.outstanding)
                ? 'unitLedger.creditBalance'
                : 'unitLedger.outstanding',
              { unit, amount: money(unsigned(data.outstanding)) }
            )
          }}
        </p>
        <p v-if="!data.lines.length" data-test="unit-ledger-none">
          {{ t('unitLedger.none') }}
        </p>
        <template v-else>
          <Card as="div" class="overflow-x-auto" data-test="unit-ledger-frame">
            <table
              id="unit-ledger-lines"
              class="tbl tbl-cards-wide"
              data-test="unit-ledger-table"
            >
              <thead>
                <tr>
                  <th scope="col">{{ t('unitLedger.col.date') }}</th>
                  <th scope="col">{{ t('unitLedger.col.invoice') }}</th>
                  <th scope="col">{{ t('unitLedger.col.unitOwner') }}</th>
                  <th scope="col" class="num">
                    {{ t('unitLedger.col.billed') }}
                  </th>
                  <th scope="col" class="num">
                    {{ t('unitLedger.col.paid') }}
                  </th>
                  <th scope="col" class="num">
                    {{ t('unitLedger.col.outstanding') }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="l in lines"
                  :key="l.invoice"
                  data-test="unit-ledger-line"
                >
                  <td
                    class="whitespace-nowrap"
                    :data-label="t('unitLedger.col.date')"
                  >
                    {{ day(l.date) }}
                  </td>
                  <td :data-label="t('unitLedger.col.invoice')">
                    <router-link
                      :to="{
                        name: 'document',
                        params: { schemaName: 'SalesInvoice', name: l.invoice },
                      }"
                      class="link whitespace-nowrap"
                      data-test="unit-ledger-invoice"
                      >{{ l.invoice }}</router-link
                    >
                    <span
                      v-if="l.returnAgainst"
                      class="block text-sm text-text-muted"
                      data-test="unit-ledger-credit-note"
                      ><WholeText
                        :text="
                          t('unitLedger.creditNote', {
                            invoice: l.returnAgainst,
                          })
                        "
                    /></span>
                    <span
                      v-for="f in creditNoteFacts(l)"
                      :key="f.key"
                      class="block text-sm text-text-muted"
                      data-test="unit-ledger-credit-fact"
                      ><WholeText :text="t(f.key, { amount: money(f.amount) })"
                    /></span>
                  </td>
                  <td
                    :data-label="t('unitLedger.col.unitOwner')"
                    data-test="unit-ledger-owner"
                  >
                    {{ ownerWords(l, t) }}
                  </td>
                  <td class="num" :data-label="t('unitLedger.col.billed')">
                    {{ money(l.billed) }}
                  </td>
                  <td class="num" :data-label="t('unitLedger.col.paid')">
                    {{ money(l.paid) }}
                  </td>
                  <td class="num" :data-label="t('unitLedger.col.outstanding')">
                    {{ money(l.outstanding) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
          <Pager :total="total" :page="page" :page-size="LEDGER_PAGE">
            <template #count>{{ tn('unitLedger.lineCount', total) }}</template>
          </Pager>
        </template>
        <section
          v-if="data.tie.length"
          class="space-y-1"
          data-test="unit-ledger-ties"
        >
          <h2 class="text-lg font-semibold">{{ t('unitLedger.allUnits') }}</h2>
          <Notice
            v-for="x in data.tie"
            :key="x.account"
            :level="x.ties ? 'note' : 'attention'"
            :data-ties="x.ties ? 'true' : 'false'"
            data-test="unit-ledger-tie"
          >
            {{ tieWords(x, t, money) }}
          </Notice>
        </section>
      </div>
    </StateBlock>
  </main>
</template>
