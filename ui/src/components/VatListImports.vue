<script setup lang="ts">
/**
 * Issue 403 (Vietnam): under the purchase list, the imports with customs
 * papers, by the slip that paid their VAT; and the sums with them, as [23] and
 * [24] of the VAT return have them.
 */
import type { ListedImports } from '../../../agent-tools/viewTypes';
import { amt, day } from '../lib/format';
import { t } from '../lib/session';
import Card from './ui/Card.vue';

defineProps<{ imports: ListedImports }>();
</script>

<template>
  <section class="space-y-3" data-test="vat-imports">
    <h2 class="text-lg font-semibold">{{ t('vat.imports.title') }}</h2>
    <Card
      v-if="imports.rows.length"
      as="div"
      class="overflow-x-auto box-hug-content"
    >
      <table class="tbl tbl-cards-content" data-test="vat-imports-rows">
        <thead>
          <tr>
            <th>{{ t('vat.imports.declaration') }}</th>
            <th>{{ t('customsApproval.col.slip') }}</th>
            <th>
              <span class="th-wrap">{{ t('vat.imports.day') }}</span>
            </th>
            <th>{{ t('doc.col.party') }}</th>
            <th class="num">
              <span class="th-wrap">{{ t('vat.imports.value') }}</span>
            </th>
            <th class="num">{{ t('customsApproval.col.vat') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in imports.rows"
            :key="`${r.declaration}/${r.slip}`"
            data-test="vat-imports-row"
          >
            <td class="whitespace-nowrap">
              <router-link
                class="link"
                :to="{
                  name: 'customs-declaration',
                  params: { name: r.declaration },
                }"
                >{{ r.declaration }}</router-link
              >
            </td>
            <td
              class="wrap-anywhere"
              :data-label="t('customsApproval.col.slip')"
            >
              {{ r.slip ?? t('vat.imports.noVat') }}
            </td>
            <td class="whitespace-nowrap" :data-label="t('vat.imports.day')">
              {{ day(r.day) }}
            </td>
            <td class="break-words" :data-label="t('doc.col.party')">
              {{ r.party }}
            </td>
            <td class="num" :data-label="t('vat.imports.value')">
              {{ amt(r.net) }}
            </td>
            <td class="num" :data-label="t('customsApproval.col.vat')">
              {{ amt(r.vat) }}
            </td>
          </tr>
        </tbody>
      </table>
    </Card>
    <Card as="div" class="overflow-x-auto box-hug">
      <table class="tbl" data-test="vat-imports-sums">
        <thead>
          <tr>
            <th>{{ t('vat.imports.sums') }}</th>
            <th class="num">{{ t('vat.imports.value') }}</th>
            <th class="num">{{ t('customsApproval.col.vat') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{{ t('vat.imports.these') }}</td>
            <td class="num">{{ amt(imports.net) }}</td>
            <td class="num">{{ amt(imports.vat) }}</td>
          </tr>
          <tr v-if="Number(imports.onBills)" data-test="vat-imports-on-bills">
            <td>{{ t('vat.imports.onBills') }}</td>
            <td class="num">{{ amt(`-${imports.onBills}`) }}</td>
            <td class="num"></td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="font-bold" data-test="vat-imports-total">
            <td>{{ t('vat.imports.total') }}</td>
            <td class="num">{{ amt(imports.total.net) }}</td>
            <td class="num">{{ amt(imports.total.vat) }}</td>
          </tr>
        </tfoot>
      </table>
    </Card>
    <p
      v-if="!imports.rows.length"
      class="text-sm text-text-muted"
      data-test="vat-imports-elsewhere"
    >
      {{ t('vat.imports.elsewhere') }}
      <router-link class="link" :to="{ name: 'customs' }">{{
        t('vat.imports.see')
      }}</router-link>
    </p>
  </section>
</template>
