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
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { StockValueTie } from '../lib/stock';
import { refusalFocus, viewFieldIssues } from '../lib/fieldRefusal';
import { t } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';

const route = useRoute();
const router = useRouter();
const asOf = computed(() =>
  typeof route.query.asOf === 'string' && route.query.asOf
    ? route.query.asOf
    : today()
);
const form = ref(asOf.value);
watch(asOf, (v) => (form.value = v));
function apply() {
  const query = { ...route.query, asOf: form.value || undefined };
  // Task vf1: a refusal of what the owner applied takes focus to its field
  // (the read follows the date: the same date reads nothing new).
  refusedFocus.applied((form.value || today()) === asOf.value);
  void router.replace({ query });
}
const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus({ asOf: 'tie-as-of' }, fieldErrors);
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
onMounted(tie.load);
watch(asOf, () => void tie.load());
</script>

<template>
  <main class="mx-auto max-w-4xl p-3 sm:p-6 space-y-4" data-test="stock-tie">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('stock.tie.title') }}</h1>
      <p class="text-text-muted">{{ t('stock.tie.intro') }}</p>
    </div>
    <form
      class="flex flex-wrap items-end gap-3"
      data-test="stock-form"
      novalidate
      @submit.prevent="apply"
    >
      <div class="space-y-1" data-field="asOf">
        <Label for="tie-as-of">{{ t('assets.asOf') }}</Label>
        <Input
          id="tie-as-of"
          v-model="form"
          type="date"
          size="sm"
          class="tnum"
          :aria-invalid="!!fieldErrors.asOf"
          data-test="stock-as-of"
        />
        <FieldError v-if="fieldErrors.asOf" field="asOf">{{
          fieldErrors.asOf
        }}</FieldError>
      </div>
      <Button variant="outline" size="sm" type="submit">{{
        t('period.apply')
      }}</Button>
    </form>
    <Alert v-if="tie.error.value" tone="error">{{ tie.error.value }}</Alert>
    <Skeleton
      v-if="tie.loading.value && !tie.data.value"
      :label="t('app.loading')"
      :lines="3"
    />
    <template v-if="tie.data.value">
      <Alert v-if="tie.data.value.ties" tone="ok" data-test="stock-ties">
        {{ t('stock.tie.ties', { date: day(tie.data.value.asOf) }) }}
      </Alert>
      <Alert v-else tone="warn" data-test="stock-no-tie">
        <strong>{{
          t('stock.tie.noTie', {
            date: day(tie.data.value.asOf),
            difference: amt(tie.data.value.difference),
          })
        }}</strong>
        {{ t('stock.tie.noTieHelp') }}
      </Alert>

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
          :to="{ name: 'stock-balance', query: { asOf: tie.data.value.asOf } }"
          >{{ t('stock.toBalance') }}</router-link
        >
      </p>
    </template>
  </main>
</template>
