<script setup lang="ts">
/**
 * #19: on a document's page, its links between invoices and receipts or
 * shipments, as the view gives them (lib/stock.ts `stockLinks`): what it was
 * made from, what was made from it (with status), and, for a posted
 * invoice, what is not yet received or shipped, per item in the stock unit
 * (#42, lead r84: per item, cost centre and project; each line shows its
 * centre and project).
 */
import { computed } from 'vue';
import type { LinkedDocument, StockLinks } from '../lib/stock';
import { documentStatusKey } from '../lib/views';
import { documentTypeName } from '../lib/docTypes';
import { num } from '../lib/format';
import { t } from '../lib/session';
import { documentTone } from '../lib/statusTone';
import Badge from './ui/Badge.vue';
import Card from './ui/Card.vue';
import LineDimensions from './LineDimensions.vue';

const props = defineProps<{ links: StockLinks; schemaName: string }>();

/** A purchase invoice is received; a sales invoice is shipped. */
const received = computed(() => props.schemaName === 'PurchaseInvoice');
const statusWords = (s: string) => {
  const k = documentStatusKey(s);
  return k ? t(k) : s;
};
/** #76 S4-3: the documents' status colours (lib/statusTone). */
const variant = (s: string | null) => documentTone(s);
const to = (d: LinkedDocument) => ({
  name: 'document',
  params: { schemaName: d.schemaName, name: d.name },
});
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-3" data-test="doc-stock-links">
    <h2 class="font-semibold text-lg">{{ t('links.title') }}</h2>
    <p v-if="links.madeFrom" data-test="links-made-from">
      <span class="text-text-muted">{{ t('links.madeFrom') }}</span
      >{{ ' '
      }}<router-link :to="to(links.madeFrom)" class="link font-medium"
        >{{ documentTypeName(t, links.madeFrom.schemaName) }}{{ ' '
        }}<span class="id">{{ links.madeFrom.name }}</span></router-link
      >
    </p>
    <div
      v-for="group in [
        { key: 'transfers', list: links.stockTransfers },
        { key: 'invoices', list: links.invoices },
      ].filter((g) => g.list.length)"
      :key="group.key"
      class="space-y-1"
    >
      <p class="text-text-muted">{{ t(`links.${group.key}`) }}</p>
      <ul class="space-y-1">
        <li
          v-for="d in group.list"
          :key="d.schemaName + d.name"
          :data-test="`links-${group.key}`"
        >
          <router-link :to="to(d)" class="link font-medium"
            >{{ documentTypeName(t, d.schemaName) }}{{ ' '
            }}<span class="id">{{ d.name }}</span></router-link
          >{{ ' '
          }}<Badge v-if="d.status" :variant="variant(d.status)">{{
            statusWords(d.status)
          }}</Badge>
        </li>
      </ul>
    </div>
    <template v-if="links.notTransferred !== null">
      <p
        v-if="!links.notTransferred.length"
        class="text-status-success-fg"
        data-test="links-all-transferred"
      >
        ✓ {{ t(received ? 'links.allReceived' : 'links.allShipped') }}
      </p>
      <div v-else class="overflow-x-auto">
        <table class="tbl" role="table" data-test="links-not-transferred">
          <caption class="text-left text-text-muted pb-1">
            {{
              t(received ? 'links.notReceived' : 'links.notShipped')
            }}
          </caption>
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('links.col.item') }}</th>
              <th class="num" role="columnheader">
                {{ t('links.col.quantity') }}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="r in links.notTransferred"
              :key="
                [r.item, r.costCenter ?? '', r.project ?? ''].join('\u0000')
              "
              role="row"
              data-test="links-not-transferred-row"
            >
              <td role="cell" class="wrap-anywhere">
                {{ r.item }}<LineDimensions :row="r" />
              </td>
              <td role="cell" class="num">{{ num(r.quantity) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </Card>
</template>
