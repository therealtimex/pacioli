<script setup lang="ts">
/**
 * r22: the stock value ↔ inventory account tie (#18, GET
 * /api/view/stock-value-tie?asOf): the stock balance's value against the
 * stock in hand accounts' ledger balance as at a date, each account's
 * balance, and the difference. Whether it ties comes first, plainly; a
 * difference is shown as the view gives it (stock value − ledger), never
 * hidden or rounded away. A company with an inventory balance and no stock
 * entries shows one: information, not an error. The date is in the
 * address. A date the view refuses is said at the field.
 *
 * Task ga7 (G3 area 8, issue 164): the Report template, a statement (48
 * rem). PageHeader; As at in StatementBar, applied on change as the
 * balance sheet (Product/UX ga4 Q5); StateBlock for loading and failed.
 * Ties: an ok Alert, the page's answer. Doesn't tie: an attention right
 * above the figures it is about.
 */
import WholeText from '../components/WholeText.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { documentTypeName } from '../lib/docTypes';
import type { StockValueTie } from '../lib/stock';
import { refusalFocus, viewFieldIssues } from '../lib/fieldRefusal';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import { t } from '../lib/session';
import { amt, day, isIsoDate, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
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
  if (key !== 'date') return;
  // Task vf1: a refusal of what the owner applied takes focus to its field
  // (the read follows the date: the same date reads nothing new).
  refusedFocus.applied((v || today()) === asOf.value);
  void router.replace({ query: { ...route.query, asOf: v || undefined } });
}
const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus({ asOf: 'tie-date' }, fieldErrors);
const tie = useLoad(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  try {
    return (
      await api.view<{ stockValueTie: StockValueTie }>(
        token(),
        'stock-value-tie',
        {
          asOf: asOf.value,
        }
      )
    ).stockValueTie;
  } catch (err) {
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues;
    if (moveFocus) refusedFocus.focus();
    return null;
  }
});
const named = (schemaName: string, name: string) =>
  `${documentTypeName(t, schemaName)} ${name}`;
/** "<schema> <name>", with the type in the owner's words. */
const namedLabel = (label: string) => {
  const at = label.indexOf(' ');
  return named(label.slice(0, at), label.slice(at + 1));
};
const refused = computed(() => Object.keys(fieldErrors.value).length > 0);
const block = computed(() =>
  reportState({ data: tie.data.value, error: tie.error.value })
);
onMounted(tie.load);
watch(asOf, () => void tie.load());
/**
 * Task ga7: a date that isn't a whole date is said by its DateField (the
 * form it wants, Product/UX w1212 S2-1: one message), as soon as it is
 * fully typed; the view's refusal of it is then not said again. Shorter
 * (2026-6-30), DateField says nothing until it is left, so the page does.
 */
const dateSaysIt = (v: string) => v.length >= 10 && !isIsoDate(v);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="stock-tie">
    <PageHeader :title="t('stock.tie.title')" :intro="t('stock.tie.intro')" />
    <div class="space-y-1" data-field="asOf">
      <StatementBar
        id-base="tie"
        :date="asOf"
        compare="none"
        :compare-options="[]"
        compare-words="pl.compare"
        @set="setBar"
      />
      <FieldError v-if="fieldErrors.asOf && !dateSaysIt(asOf)" field="asOf">{{
        fieldErrors.asOf
      }}</FieldError>
    </div>
    <StateBlock
      v-if="!refused"
      :state="block"
      :rows="3"
      :error="errorWords(tie.error.value)"
      retry-focus="block"
      @retry="tie.load"
    >
      <div v-if="tie.data.value" class="space-y-4">
        <Alert v-if="tie.data.value.ties" tone="ok" data-test="stock-ties">
          <WholeText
            :text="t('stock.tie.ties', { date: day(tie.data.value.asOf) })"
          />
        </Alert>
        <Notice v-else level="attention" data-test="stock-no-tie"
          ><template #title
            ><WholeText
              :text="
                t('stock.tie.noTie', {
                  date: day(tie.data.value.asOf),
                  difference: amt(tie.data.value.difference),
                })
              " /></template
          >{{ t('stock.tie.noTieHelp') }}</Notice
        >

        <Card class="p-4">
          <dl class="text-sm space-y-2" data-test="stock-tie-figures">
            <div class="flex justify-between gap-4">
              <dt class="text-text-muted">{{ t('stock.tie.stockValue') }}</dt>
              <dd class="tnum font-medium" data-test="tie-stock-value">
                {{ amt(tie.data.value.stockValue) }}
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-text-muted">{{ t('stock.tie.ledger') }}</dt>
              <dd class="tnum font-medium" data-test="tie-ledger">
                {{ amt(tie.data.value.ledger) }}
              </dd>
            </div>
            <div
              class="flex justify-between gap-4 border-t border-border pt-2"
              :class="{
                'text-status-warn-fg font-semibold': !tie.data.value.ties,
              }"
            >
              <dt>{{ t('stock.tie.difference') }}</dt>
              <dd class="tnum" data-test="tie-difference">
                {{ amt(tie.data.value.difference) }}
              </dd>
            </div>
          </dl>
        </Card>

        <!-- Issue 281: to check, not a fault: the figures above still tie. -->
        <section
          v-if="tie.data.value.costsOfCancelled"
          class="space-y-2"
          data-test="tie-costs-of-cancelled"
        >
          <h2 class="text-lg font-semibold">{{ t('stock.tie.kept') }}</h2>
          <p class="text-sm">{{ t('stock.tie.keptHelp') }}</p>
          <ul class="list-disc pl-5 space-y-1 text-sm">
            <li
              v-for="(k, i) in tie.data.value.costsOfCancelled"
              :key="i"
              class="break-words"
              data-test="tie-kept"
            >
              <WholeText
                :text="
                  t('stock.tie.keptRow', {
                    doc: named(k.schemaName, k.name),
                    date: day(k.date),
                    item: k.item,
                    cost: amt(k.cost),
                    cancelled: k.cancelled.map(namedLabel).join(', '),
                  })
                "
              />
            </li>
          </ul>
        </section>

        <section class="space-y-2">
          <h2 class="text-lg font-semibold">{{ t('stock.tie.accounts') }}</h2>
          <Card as="div" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table" data-test="tie-accounts">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('tie.account') }}</th>
                  <th class="num" role="columnheader">{{ t('tie.ledger') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="a in tie.data.value.accounts"
                  :key="a.account"
                  role="row"
                  data-test="tie-account"
                >
                  <td class="break-words" role="cell">{{ a.account }}</td>
                  <td class="num" role="cell" :data-label="t('tie.ledger')">
                    {{ amt(a.balance) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
        </section>
        <p class="text-sm">
          <router-link
            class="link"
            :to="{
              name: 'stock-balance',
              query: { asOf: tie.data.value.asOf },
            }"
            >{{ t('stock.toBalance') }}</router-link
          >
        </p>
      </div>
    </StateBlock>
  </main>
</template>
