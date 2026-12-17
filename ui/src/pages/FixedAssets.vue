<script setup lang="ts">
/**
 * r20: the fixed asset register as at a date (#37, GET
 * /api/view/fixed-assets?asOf). Whether it ties to the ledger first (and,
 * when it does not, each account's ledger and register balances and the
 * difference), then each asset: status, cost, accumulated depreciation, net
 * book value; an asset brought in part-way with its opening date and the
 * depreciation before it; a disposed one with the date and its entry;
 * depreciation the schedule has reached but not yet posted. The totals are
 * of the assets not disposed. Read-only. A table from 640 px; labelled cards
 * below.
 *
 * Task ga7 (G3 area 8, issue 164): the List template. PageHeader with
 * Refresh, the cooperative's book link a line under it; As at in
 * StatementBar, on change (Product/UX ga7 Q2); StateBlock for loading,
 * failed and no asset. Ties: an ok Alert. Doesn't tie: an attention right
 * above the register. The register whole with its totals (no Pager); cards
 * while the content is under 52 rem (Product/UX ga7 S3-1: it ran off the
 * side at 480–640). The cooperative's book stays below, with or without an
 * asset.
 */
import WholeText from '../components/WholeText.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  assetStatus,
  registerTie,
  sourceKey,
  type IndivisibleBookView,
  unpostedDepreciation,
  type FixedAssetRegister,
} from '../lib/assets';
import { t } from '../lib/session';
import { plain } from '../lib/ownerWords';
import { amt, day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';

const route = useRoute();
const router = useRouter();
const asOf = computed(() =>
  typeof route.query.asOf === 'string' && route.query.asOf
    ? route.query.asOf
    : today()
);
/** #72 R1: the date applies on change, once it is whole. */
function setBar(key: string, v: string) {
  if (key === 'date')
    void router.replace({ query: { ...route.query, asOf: v || undefined } });
}

/**
 * task k113 (issue 113 C7, c113 FU 10): a cooperative's book of indivisible
 * assets and its fund comes with the register (absent for any other
 * company).
 */
const book = ref<IndivisibleBookView | null>(null);
/** Product/UX Q7: the link at the top takes focus to the book's heading. */
function toBook() {
  const h = document.getElementById('indivisible-book-title');
  h?.scrollIntoView?.({ block: 'start' });
  h?.focus();
}
const reg = useLoad(async () => {
  const out = await api.view<{
    fixedAssets: FixedAssetRegister;
    indivisibleBook?: IndivisibleBookView;
  }>(token(), 'fixed-assets', { asOf: asOf.value });
  book.value = out.indivisibleBook ?? null;
  return out.fixedAssets;
});
/** A "Came from" value in the page's words; the server's value if unknown. */
const source = (v: string | null | undefined) => {
  const k = sourceKey(v);
  return k ? t(k) : v ?? '';
};
const tie = computed(() => (reg.data.value ? registerTie(reg.data.value) : []));
const status = (s: string) => {
  const x = assetStatus(s);
  return { text: x.labelKey ? t(x.label) : x.label, variant: x.variant };
};
// A failed Refresh is said, not the old answer as if fresh (verifier ga7
// v4 must 1; master's DonorRestrictions pattern).
const block = computed(() =>
  reportState(
    {
      data: reg.error.value ? null : reg.data.value,
      error: reg.error.value,
    },
    !reg.data.value?.assets.length
  )
);
const refresh = () =>
  reg.loading.value ? undefined : reg.load({ keep: true });
onMounted(reg.load);
watch(asOf, () => void reg.load());
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="fixed-assets">
    <PageHeader :title="t('assets.title')" :intro="t(plain('assets.intro'))">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="reg.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <!-- task k113 (Product/UX Q7): the book is below the register. -->
    <p v-if="book">
      <a
        href="#indivisible-book"
        class="link"
        data-test="indivisible-book-jump"
        @click.prevent="toBook"
        >{{ t('assets.book.jump') }} <span aria-hidden="true">↓</span></a
      >
    </p>
    <StatementBar
      id-base="assets"
      :date="asOf"
      compare="none"
      :compare-options="[]"
      compare-words="pl.compare"
      @set="setBar"
    />
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(reg.error.value)"
      retry-focus="block"
      @retry="reg.load"
    >
      <template #empty>
        <span data-test="assets-none"
          ><WholeText
            :text="
              t('assets.none', { date: day(reg.data.value?.asOf ?? asOf) })
            "
        /></span>
      </template>
      <div v-if="reg.data.value" class="space-y-4">
        <!-- The tie first: ties, the page's answer; doesn't, an attention
             right above the register it is about. -->
        <Alert
          v-if="reg.data.value.ledger.ties"
          tone="ok"
          data-test="assets-ties"
        >
          {{ t('assets.ties', { date: day(reg.data.value.asOf) }) }}
        </Alert>
        <Notice v-else level="attention" data-test="assets-no-tie"
          ><template #title
            ><WholeText
              :text="
                t('assets.noTie', { date: day(reg.data.value.asOf) })
              " /></template
          >{{ t('assets.noTieHelp') }}</Notice
        >

        <Card as="div" class="overflow-x-auto">
          <table
            class="tbl tbl-cards tbl-cards-content"
            role="table"
            data-test="assets-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('assets.asset') }}</th>
                <th role="columnheader">{{ t('assets.inService') }}</th>
                <th class="num" role="columnheader">{{ t('assets.cost') }}</th>
                <th class="num" role="columnheader">
                  {{ t('assets.accumulated') }}
                </th>
                <th class="num" role="columnheader">{{ t('assets.nbv') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="a in reg.data.value.assets"
                :key="a.asset"
                role="row"
                :data-asset="a.asset"
                :data-status="a.status"
                data-test="asset-row"
              >
                <td role="cell" class="space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-medium break-words">{{ a.name }}</span>
                    <Badge
                      :variant="status(a.status).variant"
                      size="compact"
                      data-test="asset-status"
                      >{{ status(a.status).text }}</Badge
                    >
                    <Badge
                      v-if="a.indivisible"
                      variant="info"
                      size="compact"
                      data-test="asset-indivisible"
                      >{{ t('assets.indivisible') }}</Badge
                    >
                  </div>
                  <p
                    v-if="a.indivisible && a.fundingSource"
                    class="text-sm text-text-muted"
                    data-test="asset-came-from"
                  >
                    {{
                      t('assets.cameFrom', { source: source(a.fundingSource) })
                    }}
                  </p>
                  <div class="mono text-xs text-text-muted">{{ a.asset }}</div>
                  <p
                    v-if="a.opening"
                    class="text-sm text-text-muted"
                    data-test="asset-opening"
                  >
                    {{
                      t('assets.opening', {
                        date: day(a.opening.date),
                        amount: amt(a.opening.accumulatedDepreciation),
                        months: a.opening.remainingLifeMonths,
                      })
                    }}
                  </p>
                  <p
                    v-if="a.disposal"
                    class="text-sm"
                    data-test="asset-disposal"
                  >
                    {{ t('assets.disposed', { date: day(a.disposal.date) })
                    }}{{ ' ' }}
                    <router-link
                      class="link mono"
                      :to="{
                        name: 'document',
                        params: {
                          schemaName: 'JournalEntry',
                          name: a.disposal.entry,
                        },
                      }"
                      >{{ a.disposal.entry }}</router-link
                    >
                  </p>
                  <p
                    v-if="unpostedDepreciation(a)"
                    class="text-sm text-status-warn-fg"
                    data-test="asset-unposted"
                  >
                    {{
                      t('assets.unposted', {
                        amount: amt(unpostedDepreciation(a)),
                      })
                    }}
                  </p>
                </td>
                <td
                  role="cell"
                  class="tnum"
                  :data-label="t('assets.inService')"
                >
                  {{ day(a.inServiceDate) }}
                  <span class="block text-xs text-text-muted">{{
                    t('assets.life', { months: a.usefulLifeMonths })
                  }}</span>
                </td>
                <td role="cell" class="num" :data-label="t('assets.cost')">
                  {{ amt(a.cost) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.accumulated')"
                >
                  {{ amt(a.accumulatedDepreciation) }}
                </td>
                <td role="cell" class="num" :data-label="t('assets.nbv')">
                  {{ amt(a.netBookValue) }}
                </td>
              </tr>
              <tr
                role="row"
                class="font-semibold bg-surface-subtle"
                data-test="assets-totals"
              >
                <td role="cell">
                  {{ t('assets.totals') }}
                  <span class="block text-xs font-normal text-text-muted">{{
                    t('assets.totalsHelp')
                  }}</span>
                </td>
                <td role="cell" class="cell-none"></td>
                <td role="cell" class="num" :data-label="t('assets.cost')">
                  {{ amt(reg.data.value.totals.cost) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.accumulated')"
                >
                  {{ amt(reg.data.value.totals.accumulatedDepreciation) }}
                </td>
                <td role="cell" class="num" :data-label="t('assets.nbv')">
                  {{ amt(reg.data.value.totals.netBookValue) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>

        <section class="space-y-2" data-test="assets-tie">
          <h2 class="text-lg font-semibold">{{ t('assets.tie.title') }}</h2>
          <Card as="div" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('tie.account') }}</th>
                  <th class="num" role="columnheader">{{ t('tie.ledger') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('assets.tie.register') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('tie.difference') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="r in tie"
                  :key="r.account"
                  role="row"
                  :class="{ 'text-status-danger-fg font-semibold': !r.ties }"
                  :data-ties="r.ties ? 'yes' : 'no'"
                  data-test="tie-row"
                >
                  <td role="cell">
                    <span class="break-words">{{ r.account }}</span>
                    <span class="block text-xs text-text-muted font-normal">{{
                      t(r.kindKey)
                    }}</span>
                  </td>
                  <td role="cell" class="num" :data-label="t('tie.ledger')">
                    {{ amt(r.ledger) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('assets.tie.register')"
                  >
                    {{ amt(r.expected) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('tie.difference')"
                    data-test="tie-difference"
                  >
                    {{ r.ties ? '—' : amt(r.difference) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </section>
      </div>
    </StateBlock>
    <template v-if="reg.data.value">
      <!-- task k113 (issue 113 C7, Product/UX c113 Q1): a cooperative's
           book of indivisible assets and its fund, as a table. -->
      <section
        v-if="book"
        id="indivisible-book"
        class="space-y-2"
        data-test="indivisible-book"
      >
        <h2
          id="indivisible-book-title"
          class="text-lg font-semibold"
          tabindex="-1"
        >
          {{ t('assets.book.title', { date: day(book.asOf) }) }}
        </h2>
        <p v-if="!book.groups.length" data-test="indivisible-book-none">
          {{ t('assets.book.none') }}
        </p>
        <Card v-else as="div" class="overflow-x-auto">
          <table
            class="tbl tbl-cards"
            role="table"
            data-test="indivisible-book-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('assets.book.cameFrom') }}</th>
                <th class="num" role="columnheader">
                  {{ t('assets.book.assets') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('assets.book.cost') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('assets.book.bookValue') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="g in book.groups"
                :key="g.fundingSource ?? ''"
                role="row"
                :data-source="g.fundingSource ?? 'none'"
                data-test="indivisible-book-row"
              >
                <td role="cell">
                  <span class="break-words">{{
                    g.fundingSource
                      ? source(g.fundingSource)
                      : t('assets.book.noSource')
                  }}</span>
                  <span
                    v-if="!g.fundingSource"
                    class="block text-xs text-text-muted"
                    >{{ t('assets.book.noSourceHelp') }}</span
                  >
                  <span
                    class="block mono text-xs text-text-muted break-words"
                    >{{ g.assets.join(', ') }}</span
                  >
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.assets')"
                >
                  {{ g.assets.length }}
                </td>
                <td role="cell" class="num" :data-label="t('assets.book.cost')">
                  {{ amt(g.cost) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.bookValue')"
                >
                  {{ amt(g.bookValue) }}
                </td>
              </tr>
              <tr
                role="row"
                class="font-semibold bg-surface-subtle"
                data-test="indivisible-book-total"
              >
                <td role="cell">{{ t('assets.book.total') }}</td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.assets')"
                >
                  {{ book.total.count }}
                </td>
                <td role="cell" class="num" :data-label="t('assets.book.cost')">
                  {{ amt(book.total.cost) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.bookValue')"
                >
                  {{ amt(book.total.bookValue) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <h3 class="font-semibold">{{ t('assets.book.funds') }}</h3>
        <p v-if="!book.funds.length" data-test="indivisible-book-no-funds">
          {{ t('assets.book.noFunds') }}
        </p>
        <Card v-else as="div" class="overflow-x-auto">
          <table
            class="tbl tbl-cards"
            role="table"
            data-test="indivisible-book-funds"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('assets.book.fund') }}</th>
                <th class="num" role="columnheader">
                  {{ t('assets.book.balance') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="f in book.funds"
                :key="f.account"
                role="row"
                data-test="indivisible-book-fund"
              >
                <td role="cell">
                  <span class="break-words">{{ f.fund }}</span>
                  <span class="block mono text-xs text-text-muted">{{
                    f.account
                  }}</span>
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('assets.book.balance')"
                >
                  {{ amt(f.balance) }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <p class="text-sm text-text-muted" data-test="indivisible-book-footer">
          {{ t('assets.book.footer') }}
        </p>
      </section>
    </template>
  </main>
</template>
