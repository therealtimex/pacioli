<script setup lang="ts">
/**
 * Tax templates (#8), read-only (GET /api/view/tax-templates): each
 * template's rows (account and rate), total rate, where it is used, item
 * defaults, and whether it is frozen (used on a posted document) or
 * reserved (a Vietnam VAT name, or in a Singapore company a GST code's
 * template as setup makes it, issue 120, that the system keeps). Opening one
 * shows the
 * documents that use it and its change history (?name=).
 */
import { onMounted, ref } from 'vue';
import {
  rateText,
  rowsText,
  type AuditChange,
  type TaxTemplate,
} from '../lib/reports';
import { t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Skeleton from '../components/ui/Skeleton.vue';

const all = useLoad(
  async () =>
    (
      await api.view<{ taxTemplates: { templates: TaxTemplate[] } }>(
        token(),
        'tax-templates'
      )
    ).taxTemplates.templates
);
onMounted(all.load);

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
    : { name: 'document', params: { schemaName: u.schemaName, name: u.name } };
</script>

<template>
  <main
    class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="tax-templates"
  >
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('tax.title') }}</h1>
      <p class="text-text-muted">{{ t('tax.intro') }}</p>
    </div>
    <Alert v-if="all.error.value" tone="error">{{ all.error.value }}</Alert>
    <Skeleton
      v-if="all.loading.value && !all.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <!-- Task u126 (issue 127): none yet (a US company starts with none):
         said, with the way to get one. -->
    <EmptyState
      v-if="all.data.value && !all.data.value.length"
      data-test="tax-none"
    >
      {{ t('tax.none.title') }}
      <template #description>{{ t('tax.none.what') }}</template>
    </EmptyState>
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
          t('tax.frozen')
        }}</Badge>
        <Badge v-if="tpl.reserved" variant="outline">{{
          t('tax.reserved')
        }}</Badge>
      </div>
      <ul class="text-sm space-y-0.5">
        <li
          v-for="(d, i) in tpl.details"
          :key="i"
          class="flex flex-wrap justify-between gap-x-4"
        >
          <span class="break-words min-w-0">{{ d.account }}</span>
          <span class="tnum">{{ rateText(d.rate) }}</span>
        </li>
      </ul>
      <p class="text-sm text-text-muted">
        {{
          t('tax.usedBy', {
            count: tpl.usedBy.length,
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
            <li v-for="h in history" :key="h.auditRecord" class="break-words">
              <span class="font-semibold">{{ t(`tax.kind.${h.kind}`) }}</span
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
  </main>
</template>
