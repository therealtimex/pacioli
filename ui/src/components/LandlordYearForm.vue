<script setup lang="ts">
/**
 * issue 139 (task hh5, Product/UX hh5 ask 1 Q4): the owner chooses, for the
 * year, whether to file once or twice (Decree 68/2026 Art. 8(3)(d)) and how
 * the 1 billion allowance is spread over the leases they file for (Art.
 * 4(4)(a)). Save is the audited settings call (POST /api/approvals/settings
 * `landlordYear`, recorded as set_landlord_year), the owner's alone.
 *
 * - The filing choice: a fieldset with a legend, the due dates in each
 *   option.
 * - The tenant-filed contract amounts: read-only lines above the inputs
 *   (their contracts fix them).
 * - One input per own lease in force that year; the total against 1
 *   billion updates as the owner types; over it, a FieldError at save.
 * - "Pacioli's suggestion" fills the inputs (the default spread) and saves
 *   nothing; focus stays on it. All empty: Pacioli's spread is chosen.
 * - The reason is required.
 * - Opens with focus on the first thing not chosen: the filing choice if
 *   that's open, otherwise the first allowance field.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import { parseDong } from '../lib/householdTax';
import {
  dongOf,
  landlordDue,
  ownLeaseHalves,
  suggestAllowance,
  type LandlordFiling,
  type LandlordView,
} from '../lib/landlord';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  view: LandlordView;
  focusFirst: 'filing' | 'allowance';
}>();
const emit = defineEmits<{
  (e: 'saved', changed: boolean): void;
  (e: 'cancel'): void;
}>();

const lang = computed(() => session.lang);
const money = (v: string | bigint) => amt(String(v), 'VND');
const fmt = (n: bigint) => new Intl.NumberFormat(lang.value).format(n);
const y = computed(() => props.view.year);
const setup = computed(() => props.view.setup?.setup ?? null);
const yearTax = computed(() => props.view.figures!.year);

const filing = ref<LandlordFiling | ''>(setup.value?.filing ?? '');
const own = computed(() => ownLeaseHalves(props.view));
const tenants = computed(() => yearTax.value.tenantFiled);
const limit = computed(() => dongOf(yearTax.value.threshold.amount));
const contracts = computed(() => dongOf(yearTax.value.allowance.tenantContracts));
const pool = computed(() =>
  limit.value > contracts.value ? limit.value - contracts.value : 0n
);

const amounts = ref<Record<string, string>>(
  Object.fromEntries(
    own.value.map((l) => {
      const saved =
        setup.value?.allowanceMode === 'own'
          ? setup.value.allowances.find((a) => a.lease === l.lease)
          : undefined;
      return [l.lease, saved ? fmt(dongOf(saved.amount)) : ''];
    })
  )
);
const idOf = (i: number) => `landlord-allowance-${i}`;
const parsed = computed(() =>
  own.value.map((l) => {
    const raw = (amounts.value[l.lease] ?? '').trim();
    return { lease: l.lease, value: raw ? parseDong(raw) : 0n };
  })
);
const placed = computed(
  () => parsed.value.reduce((s, p) => s + (p.value ?? 0n), 0n) + contracts.value
);
const badAmount = computed(() => parsed.value.some((p) => p.value === null));
const overLimit = computed(() => placed.value > limit.value);

function suggest() {
  const s = suggestAllowance(pool.value, own.value);
  for (const l of own.value) amounts.value[l.lease] = fmt(s.get(l.lease) ?? 0n);
}

const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');

function focusId(id: string) {
  void nextTick(() => {
    if (typeof document !== 'undefined') document.getElementById(id)?.focus();
  });
}
onMounted(() => {
  if (props.focusFirst === 'filing' || !own.value.length)
    focusId('landlord-filing-twice');
  else focusId(idOf(0));
});

async function save() {
  tried.value = true;
  error.value = '';
  if (!filing.value) {
    focusId('landlord-filing-twice');
    return;
  }
  if (badAmount.value || overLimit.value) {
    focusId(idOf(0));
    return;
  }
  if (!reason.value.trim()) {
    focusId('landlord-year-reason');
    return;
  }
  const given = parsed.value.filter((p) => (p.value ?? 0n) > 0n);
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      landlordYear: {
        year: y.value,
        filing: filing.value,
        allowanceMode: given.length ? 'own' : 'byStartDate',
        allowances: given.length
          ? given.map((p) => ({ lease: p.lease, amount: String(p.value) }))
          : null,
      },
      ...ownerAct(session.name, reason.value),
    });
    emit('saved', out.landlordYearRequest?.changed !== false);
  } catch (err) {
    error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <form
    class="space-y-3 border-t border-border pt-3"
    novalidate
    data-test="landlord-year-form"
    @submit.prevent="save"
  >
    <h3 class="font-semibold">
      {{ t('landlord.formTitle', { year: String(y) }) }}
    </h3>

    <fieldset class="space-y-2" data-test="landlord-filing">
      <legend class="text-sm font-medium mb-1">
        {{ t('landlord.filing') }}
      </legend>
      <label class="radio break-words">
        <input
          id="landlord-filing-twice"
          v-model="filing"
          type="radio"
          name="landlord-filing"
          value="twice"
          autocomplete="off"
          :aria-invalid="tried && !filing ? 'true' : undefined"
          data-test="landlord-filing-twice"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t('landlord.filingTwice', {
            first: day(landlordDue(y, 'H1')),
            second: day(landlordDue(y, 'H2')),
          })
        }}</span>
      </label>
      <label class="radio break-words">
        <input
          v-model="filing"
          type="radio"
          name="landlord-filing"
          value="once"
          autocomplete="off"
          data-test="landlord-filing-once"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t('landlord.filingOnce', { date: day(landlordDue(y, 'year')) })
        }}</span>
      </label>
      <FieldError v-if="tried && !filing" field="landlordFiling">{{
        t('landlord.filingNeeded')
      }}</FieldError>
    </fieldset>

    <fieldset
      v-if="own.length"
      class="space-y-2"
      data-test="landlord-allowance"
    >
      <legend class="text-sm font-medium mb-1">
        {{ t('landlord.allowance') }}
      </legend>
      <p class="text-sm text-text-muted">{{ t('landlord.allowanceHelp') }}</p>
      <p
        v-for="x in tenants"
        :key="x.lease"
        class="text-sm"
        data-test="landlord-allowance-tenant"
      >
        {{
          t('landlord.allowanceTenant', {
            address: x.address,
            tenant: x.tenant,
            amount: money(x.allowanceUsed),
          })
        }}
      </p>
      <div
        v-for="(l, i) in own"
        :key="l.lease"
        class="ll-setup-row"
        data-test="landlord-allowance-row"
        :data-lease="l.lease"
      >
        <Label :for="idOf(i)" class="break-words">
          {{ l.address }} · {{ l.tenant }}
          <span class="block text-xs text-text-muted tabular-nums">{{
            t('landlord.allowanceRent', { amount: money(l.year) })
          }}</span>
        </Label>
        <Input
          :id="idOf(i)"
          v-model="amounts[l.lease]"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="
            tried && (overLimit || parsed[i]?.value === null)
              ? 'true'
              : undefined
          "
          data-test="landlord-allowance-amount"
        />
      </div>
      <p class="text-sm tabular-nums" data-test="landlord-placed">
        {{
          t('landlord.placed', { placed: money(placed), limit: money(limit) })
        }}
      </p>
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-test="landlord-suggest"
          @click="suggest"
          >{{ t('landlord.suggest') }}</Button
        >
      </div>
      <FieldError v-if="tried && badAmount" field="landlordAllowance">{{
        t('landlord.amountBad')
      }}</FieldError>
      <FieldError v-else-if="tried && overLimit" field="landlordAllowance">{{
        t('landlord.overLimit', { limit: money(limit) })
      }}</FieldError>
    </fieldset>

    <div class="space-y-1">
      <Label for="landlord-year-reason">{{ t('companies.act.reason') }}</Label>
      <Textarea
        id="landlord-year-reason"
        v-model="reason"
        rows="2"
        :aria-invalid="tried && !reason.trim()"
        data-test="landlord-year-reason"
      />
      <FieldError v-if="tried && !reason.trim()" field="landlordYearReason">{{
        t('credentials.reasonRequired')
      }}</FieldError>
    </div>
    <Alert v-if="error" tone="error" data-test="landlord-year-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" :loading="sending" data-test="landlord-save">{{
        t('landlord.save')
      }}</Button>
      <Button
        type="button"
        variant="outline"
        data-test="landlord-cancel"
        @click="emit('cancel')"
        >{{ t('landlord.cancel') }}</Button
      >
    </div>
  </form>
</template>

<style>
/* Stacked below 640 px, one row from 640 (as the household's form). */
.ll-setup-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.25rem 1rem;
  align-items: start;
}
@media (min-width: 640px) {
  .ll-setup-row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 18rem);
  }
}
</style>
