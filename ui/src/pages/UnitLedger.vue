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
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  ownerWords,
  tieWords,
  type UnitLedgerAnswer,
} from '../lib/association';
import { amt, day } from '../lib/format';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';

const route = useRoute();
const unit = computed(() => String(route.params.unit ?? ''));
usePageTitle(() => t('unitLedger.title', { unit: unit.value }));

/** A unit that doesn't exist: said in words, not as an error. */
const missing = ref(false);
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
const money = (v: string) => amt(v);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="unit-ledger">
    <router-link
      :to="{ name: 'units' }"
      class="link text-sm"
      data-test="unit-ledger-back"
      >{{ t('unitLedger.back') }}</router-link
    >
    <h1 class="text-2xl font-semibold">
      {{ t('unitLedger.title', { unit }) }}
    </h1>
    <Alert v-if="missing" tone="info" data-test="unit-ledger-missing">{{
      t('propUnits.refused.noUnit', { unit })
    }}</Alert>
    <Alert v-if="ledger.error.value" tone="error">{{
      ledger.error.value
    }}</Alert>
    <Skeleton
      v-if="ledger.loading.value && !ledger.data.value && !missing"
      :label="t('app.loading')"
      :lines="4"
    />
    <template v-if="data">
      <p v-if="!data.lines.length" data-test="unit-ledger-none">
        {{ t('unitLedger.none') }}
      </p>
      <Card
        v-else
        as="div"
        class="overflow-x-auto"
        data-test="unit-ledger-frame"
      >
        <table class="tbl tbl-cards" data-test="unit-ledger-table">
          <thead>
            <tr>
              <th scope="col">{{ t('unitLedger.col.date') }}</th>
              <th scope="col">{{ t('unitLedger.col.invoice') }}</th>
              <th scope="col">{{ t('unitLedger.col.unitOwner') }}</th>
              <th scope="col" class="num">{{ t('unitLedger.col.billed') }}</th>
              <th scope="col" class="num">{{ t('unitLedger.col.paid') }}</th>
              <th scope="col" class="num">
                {{ t('unitLedger.col.outstanding') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="l in data.lines"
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
                  class="link"
                  data-test="unit-ledger-invoice"
                  >{{ l.invoice }}</router-link
                >
                <span
                  v-if="l.returnAgainst"
                  class="block text-sm text-text-muted"
                  data-test="unit-ledger-credit-note"
                  >{{
                    t('unitLedger.creditNote', { invoice: l.returnAgainst })
                  }}</span
                >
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
      <p class="font-semibold" data-test="unit-ledger-outstanding">
        {{
          t('unitLedger.outstanding', { unit, amount: money(data.outstanding) })
        }}
      </p>
      <section
        v-if="data.tie.length"
        class="space-y-1"
        data-test="unit-ledger-ties"
      >
        <h2 class="text-lg font-semibold">{{ t('unitLedger.allUnits') }}</h2>
        <p
          v-for="x in data.tie"
          :key="x.account"
          :data-ties="x.ties ? 'true' : 'false'"
          data-test="unit-ledger-tie"
        >
          {{ tieWords(x, t, money) }}
        </p>
      </section>
    </template>
  </main>
</template>
