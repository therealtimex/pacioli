<script setup lang="ts">
/**
 * Tax templates (#8), read-only (GET /api/view/tax-templates): each
 * template's rows (account and rate), total rate, where it is used, item
 * defaults, and whether it is frozen (used on a document, and which) or
 * reserved (a Vietnam VAT name, or in a Singapore company a GST code's
 * template as setup makes it, issue 120, that the system keeps). Opening one
 * shows the
 * documents that use it and its change history (?name=).
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title,
 * intro, Refresh); the templates in StateBlock, its empty state today's
 * words (u126). Each card is unchanged, its own loading and failure lines
 * inside it. No Pager: a company has a handful of templates.
 */
import { computed, onMounted, ref } from 'vue';
import {
  rateText,
  rowsText,
  type AuditChange,
  type TaxTemplate,
} from '../lib/reports';
import { isOrderSchema } from '../lib/orders';
import { t } from '../lib/session';
import { accountWords, plain } from '../lib/ownerWords';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

/** Issue 261: items a till refuses to sell, as their tax is for purchases. */
const tillItems = ref<{ item: string; tax: string; takes: string | null }[]>(
  []
);
/** Issue 291: nothing is on 1332 yet: say what the templates for it are. */
const fixedAssetVat = ref(false);
const all = useLoad(async () => {
  const got = await api.view<{
    taxTemplates: { templates: TaxTemplate[] };
    tillItems?: { item: string; tax: string; takes: string | null }[];
    fixedAssetVat?: boolean;
  }>(token(), 'tax-templates');
  fixedAssetVat.value = !!got.fixedAssetVat;
  tillItems.value = got.tillItems ?? [];
  return got.taxTemplates.templates;
});
onMounted(all.load);
/** StateBlock's state: a failure, still loading, none, or the templates. */
const block = computed(() => {
  if (all.error.value) return 'error';
  if (!all.data.value) return 'loading';
  return all.data.value.length ? 'ready' : 'empty';
});

/** VAT-10-IN-TSCD: 10, for its name in words. */
const assetRate = (name: string) =>
  /^VAT-(10|8|5)-IN-TSCD$/.exec(name)?.[1] ?? null;

const open = ref<string | null>(null);
const history = ref<AuditChange[] | null>(null);
const historyError = ref('');
async function toggle(name: string) {
  if (open.value === name) {
    open.value = null;
    return;
  }
  open.value = name;
  history.value = null;
  historyError.value = '';
  try {
    history.value =
      (
        await api.view<{ history: AuditChange[] | null }>(
          token(),
          'tax-templates',
          { name }
        )
      ).history ?? [];
  } catch (err) {
    historyError.value = handleError(err);
  }
}
const docRoute = (u: { schemaName: string; name: string }) =>
  u.schemaName === 'SalesQuote'
    ? { name: 'quote', params: { name: u.name } }
    : isOrderSchema(u.schemaName)
    ? { name: 'order', params: { name: u.name } }
    : { name: 'document', params: { schemaName: u.schemaName, name: u.name } };
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="tax-templates">
    <PageHeader :title="t('tax.title')" :intro="t(plain('tax.intro'))">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="all.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="all.load"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <Alert v-if="tillItems.length" tone="warn" data-test="tax-till-items">
      <p>{{ t('tax.tillItems') }}</p>
      <ul class="mt-1 list-disc pl-5">
        <li v-for="i in tillItems" :key="i.item" class="break-words">
          {{
            t(
              i.takes
                ? 'till.refusal.itemTaxSideFix'
                : 'till.refusal.itemTaxSideFixNone',
              { item: i.item, takes: i.takes ?? '', tax: i.tax }
            )
          }}
        </li>
      </ul>
    </Alert>
    <!-- Task u126 (issue 127): none yet (a US company starts with none):
         said, with the way to get one. -->
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(all.error.value)"
      retry-focus="block"
      @retry="all.load"
    >
      <template #empty
        ><span data-test="tax-none">{{ t('tax.none.title') }}</span></template
      >
      <template #empty-description>{{ t('tax.none.what') }}</template>
      <div class="space-y-4">
        <Card
          v-for="tpl in all.data.value ?? []"
          :key="tpl.name"
          class="p-4 space-y-2"
          :data-template="tpl.name"
        >
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="font-semibold break-words min-w-0">{{ tpl.name }}</h2>
            <Badge variant="info">{{
              t('tax.total', { rate: rateText(tpl.totalRate) })
            }}</Badge>
            <Badge v-if="tpl.frozen" variant="warning" data-test="tax-frozen">{{
              t(`tax.frozen.${tpl.frozenBy ?? 'document'}`)
            }}</Badge>
            <Badge v-if="tpl.reserved" variant="outline">{{
              t('tax.reserved')
            }}</Badge>
          </div>
          <p
            v-if="assetRate(tpl.name)"
            class="text-sm text-text-muted"
            data-test="tax-asset-name"
          >
            {{ t(plain('tax.fixedAssets.name'), { rate: assetRate(tpl.name)! }) }}
          </p>
          <ul class="text-sm space-y-0.5">
            <li
              v-for="(d, i) in tpl.details"
              :key="i"
              class="flex flex-wrap justify-between gap-x-4"
            >
              <span class="break-words min-w-0">{{
                accountWords(d.account)
              }}</span>
              <span class="tnum">{{ rateText(d.rate) }}</span>
            </li>
          </ul>
          <p class="text-sm text-text-muted">
            {{
              t('tax.usedBy', {
                count: tpl.documentCount,
                lines: tpl.lineCount,
              })
            }}<template v-if="tpl.defaultFor.length"
              >{{ ' · '
              }}{{
                t('tax.defaultFor', { count: tpl.defaultFor.length })
              }}</template
            >
          </p>
          <Button
            variant="outline"
            size="sm"
            :aria-expanded="open === tpl.name"
            data-test="tax-open"
            @click="toggle(tpl.name)"
          >
            {{ open === tpl.name ? t('tax.hide') : t('tax.show') }}
          </Button>
          <div
            v-if="open === tpl.name"
            class="space-y-3 border-t border-border pt-3"
            data-test="tax-details"
          >
            <div v-if="tpl.usedBy.length">
              <h3 class="font-semibold text-sm">{{ t('tax.usedByTitle') }}</h3>
              <ul class="text-sm flex flex-wrap gap-x-3 gap-y-1">
                <li v-for="u in tpl.usedBy" :key="`${u.schemaName}/${u.name}`">
                  <router-link :to="docRoute(u)" class="link id">{{
                    u.name
                  }}</router-link
                  >{{ ' '
                  }}<span class="text-text-muted"
                    >({{ t(`tax.status.${u.status}`) }})</span
                  >
                </li>
              </ul>
              <p
                v-if="tpl.usedBy.length < tpl.documentCount"
                class="text-sm text-text-muted mt-1"
                data-test="tax-used-cut"
              >
                {{
                  t('list.cut', {
                    shown: tpl.usedBy.length,
                    count: tpl.documentCount,
                  })
                }}
              </p>
            </div>
            <div>
              <h3 class="font-semibold text-sm">{{ t('tax.history') }}</h3>
              <Alert v-if="historyError" tone="error">{{ historyError }}</Alert>
              <p v-else-if="history === null" class="text-sm text-text-muted">
                {{ t('app.loading') }}
              </p>
              <p v-else-if="!history.length" class="text-sm text-text-muted">
                {{ t('tax.noHistory') }}
              </p>
              <ol v-else class="text-sm space-y-1" data-test="tax-history">
                <li
                  v-for="h in history"
                  :key="h.auditRecord"
                  class="break-words"
                >
                  <span class="font-semibold">{{
                    t(`tax.kind.${h.kind}`)
                  }}</span
                  >{{ ' '
                  }}<span class="tnum"
                    >{{ h.before ? `${rowsText(h.before)} → ` : ''
                    }}{{ rowsText(h.after) }}</span
                  >
                  <span v-if="h.note" class="block text-text-muted">{{
                    h.note
                  }}</span>
                </li>
              </ol>
            </div>
          </div>
        </Card>
      </div>
    </StateBlock>
    <Card v-if="fixedAssetVat" class="p-4 text-sm" data-test="tax-fixed-assets">
      {{ t(plain('tax.fixedAssets.offer')) }}
      {{ t('tax.fixedAssets.how') }}
    </Card>
  </main>
</template>
