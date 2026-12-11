<script setup lang="ts">
/**
 * r20: a customer's loyalty points (#16, GET
 * /api/view/customer-loyalty/:party?asOf), reached from the contact page.
 * As at a date (?asOf= in the address, default today on the server): the
 * points redeemable then (what a redemption is checked against) and the
 * points recorded then (the entries to that date, expired points kept),
 * apart, with what is not redeemable and why; then each entry: the invoice
 * (a link), date, points earned or redeemed, tier, expiry and whether it is
 * active, expired, redeemed or after the date. Read-only. A date the view
 * refuses is said at the field.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  entryState,
  notRedeemable,
  recordedAsOf,
  pointsWorth,
  type CustomerLoyalty,
  type EntryState,
  type LoyaltyProgram,
} from '../lib/lists';
import { session, t } from '../lib/session';
import { amt, day, decimalsFor, num } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Skeleton from '../components/ui/Skeleton.vue';

const props = defineProps<{ party: string }>();
const route = useRoute();
const router = useRouter();
/** The date in the address; empty: today on the server. */
const asOf = computed(() =>
  typeof route.query.asOf === 'string' ? route.query.asOf : ''
);
const form = ref(asOf.value);
watch(asOf, (v) => (form.value = v));
function apply() {
  void router.replace({
    query: { ...route.query, asOf: form.value || undefined },
  });
}
/**
 * The view's refusal of the date, said at the field in the page's language;
 * the server's own text is the field error's title.
 */
const dateError = ref('');

const view = useLoad(async () => {
  dateError.value = '';
  let c: { customerLoyalty: CustomerLoyalty };
  try {
    c = await api.view<{ customerLoyalty: CustomerLoyalty }>(
      token(),
      `customer-loyalty/${encodeURIComponent(props.party)}`,
      { asOf: asOf.value || undefined }
    );
  } catch (err) {
    if (
      err instanceof ApiError &&
      (err.details as { field?: string } | undefined)?.field === 'asOf'
    ) {
      dateError.value = err.message;
      return null;
    }
    throw err;
  }
  const [p] = await Promise.all([
    api.view<{
      loyaltyPrograms: { loyaltyPrograms: LoyaltyProgram[] };
    }>(token(), 'loyalty-programs', { includeDisabled: 'true' }),
  ]);
  const program =
    p.loyaltyPrograms.loyaltyPrograms.find(
      (x) => x.name === c.customerLoyalty.program
    ) ?? null;
  return { c: c.customerLoyalty, program };
});
const STATE: Record<
  EntryState,
  { key: string; variant: 'success' | 'outline' | 'default' | 'info' }
> = {
  active: { key: 'loyalty.state.active', variant: 'success' },
  expired: { key: 'loyalty.state.expired', variant: 'outline' },
  redeemed: { key: 'loyalty.state.redeemed', variant: 'info' },
  later: { key: 'loyalty.state.later', variant: 'default' },
};
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
onMounted(view.load);
watch([asOf, () => props.party], () => void view.load());
/**
 * ui r170 (lead's core2 r168 sweep 1): Worth to the company currency's
 * unit, as a redemption takes it off the invoice.
 */
const worthDecimals = computed(() =>
  decimalsFor(session.company?.currency ?? null)
);
</script>

<template>
  <main
    class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="customer-loyalty"
  >
    <div class="space-y-1">
      <p class="text-sm">
        <router-link class="link" :to="{ name: 'loyalty' }">{{
          t('loyalty.title')
        }}</router-link>
      </p>
      <h1 class="text-2xl font-semibold break-words">
        {{ t('loyalty.customerTitle', { party }) }}
      </h1>
      <p class="text-sm">
        <router-link
          class="link"
          :to="{ name: 'contacts', query: { party } }"
          data-test="loyalty-contact"
          >{{ t('loyalty.contact') }}</router-link
        >
      </p>
    </div>
    <form
      class="flex flex-wrap items-end gap-3"
      data-test="loyalty-form"
      novalidate
      @submit.prevent="apply"
    >
      <div class="space-y-1" data-field="asOf">
        <Label for="loyalty-as-of">{{ t('assets.asOf') }}</Label>
        <Input
          id="loyalty-as-of"
          v-model="form"
          type="date"
          size="sm"
          class="tnum"
          :aria-invalid="!!dateError"
          data-test="loyalty-as-of"
        />
        <FieldError v-if="dateError" field="asOf" :title="dateError">{{
          t('loyalty.badDate')
        }}</FieldError>
      </div>
      <Button variant="outline" size="sm" type="submit">{{
        t('period.apply')
      }}</Button>
    </form>
    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Skeleton
      v-if="view.loading.value && !view.data.value"
      :label="t('app.loading')"
      :lines="3"
    />
    <template v-if="view.data.value">
      <EmptyState
        v-if="!view.data.value.c.program && !view.data.value.c.entries.length"
        data-test="loyalty-not-enrolled"
      >
        {{ t('loyalty.notEnrolled') }}
      </EmptyState>
      <template v-else>
        <p class="text-sm" data-test="loyalty-program-name">
          {{ t('loyalty.program') }}:
          <span class="font-medium">{{
            view.data.value.c.program ?? t('loyalty.noProgram')
          }}</span>
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <Card class="p-4 space-y-1" data-test="loyalty-redeemable">
            <p class="text-sm text-text-muted">
              {{
                t('loyalty.redeemable', { date: day(view.data.value.c.asOf) })
              }}
            </p>
            <p class="text-2xl font-semibold tnum">
              {{ num(view.data.value.c.redeemable) }}
            </p>
            <p v-if="view.data.value.program" class="text-sm text-text-muted">
              {{
                t('loyalty.worth', {
                  amount: amt(
                    pointsWorth(
                      view.data.value.c.redeemable,
                      view.data.value.program.pointValue,
                      worthDecimals
                    )
                  ),
                })
              }}
            </p>
          </Card>
          <Card class="p-4 space-y-1" data-test="loyalty-recorded">
            <p class="text-sm text-text-muted">
              {{
                t('loyalty.recordedAsOf', { date: day(view.data.value.c.asOf) })
              }}
            </p>
            <p class="text-2xl font-semibold tnum">
              {{ num(recordedAsOf(view.data.value.c)) }}
            </p>
            <p class="text-sm text-text-muted">
              {{ t('loyalty.recordedHelp') }}
            </p>
            <p
              v-if="
                recordedAsOf(view.data.value.c) !== view.data.value.c.points
              "
              class="text-sm"
              data-test="loyalty-balance-now"
            >
              {{
                t('loyalty.balanceNow', {
                  points: num(view.data.value.c.points),
                })
              }}
            </p>
          </Card>
        </div>
        <Alert
          v-if="notRedeemable(view.data.value.c) > 0"
          tone="warn"
          data-test="loyalty-not-redeemable"
        >
          {{
            t('loyalty.notRedeemable', {
              points: num(notRedeemable(view.data.value.c)),
              date: day(view.data.value.c.asOf),
            })
          }}
        </Alert>

        <Card as="div" class="overflow-x-auto">
          <table class="tbl tbl-cards" role="table" data-test="loyalty-entries">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('loyalty.invoice') }}</th>
                <th role="columnheader">{{ t('loyalty.date') }}</th>
                <th class="num" role="columnheader">
                  {{ t('loyalty.points') }}
                </th>
                <th role="columnheader">{{ t('loyalty.tierName') }}</th>
                <th role="columnheader">{{ t('loyalty.expires') }}</th>
                <th class="num" role="columnheader">
                  {{ t('loyalty.invoiceTotal') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('loyalty.redeemedValue') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="(e, i) in view.data.value.c.entries"
                :key="i"
                role="row"
                :data-state="entryState(e, view.data.value.c.asOf)"
                data-test="loyalty-entry"
              >
                <td role="cell" class="space-y-1">
                  <router-link
                    class="link mono"
                    :to="{
                      name: 'document',
                      params: { schemaName: 'SalesInvoice', name: e.invoice },
                    }"
                    >{{ e.invoice }}</router-link
                  >
                  <div>
                    <Badge
                      :variant="
                        STATE[entryState(e, view.data.value.c.asOf)].variant
                      "
                      size="compact"
                      data-test="loyalty-entry-state"
                      >{{
                        t(STATE[entryState(e, view.data.value.c.asOf)].key)
                      }}</Badge
                    >
                  </div>
                </td>
                <td role="cell" class="tnum" :data-label="t('loyalty.date')">
                  {{ day(e.date) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('loyalty.points')"
                  data-test="loyalty-entry-points"
                >
                  {{ signed(e.points) }}
                </td>
                <td
                  role="cell"
                  :class="{ 'cell-none': !e.tier }"
                  :data-label="t('loyalty.tierName')"
                >
                  {{ e.tier ?? '' }}
                </td>
                <td
                  role="cell"
                  class="tnum"
                  :class="{ 'cell-none': !e.expiryDate || e.points < 0 }"
                  :data-label="t('loyalty.expires')"
                >
                  {{ e.points < 0 ? '' : day(e.expiryDate) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('loyalty.invoiceTotal')"
                >
                  {{ amt(e.invoiceTotal) }}
                </td>
                <!-- ui r170 (agent r214; Product/UX words-r214): what a
                     redemption took off its invoice; an earned entry has
                     none (blank, never 0.00). -->
                <td
                  role="cell"
                  class="num"
                  :class="{ 'cell-none': !e.redeemedValue }"
                  :data-label="t('loyalty.redeemedValue')"
                  data-test="loyalty-entry-redeemed-value"
                >
                  {{ e.redeemedValue ? amt(e.redeemedValue) : '' }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      </template>
    </template>
  </main>
</template>
