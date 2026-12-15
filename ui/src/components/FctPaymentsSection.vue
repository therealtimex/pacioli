<script setup lang="ts">
/**
 * issue 128 (task fc1): the CIT quarters page's "Payments of foreign
 * contractors' CIT": the payments from 3334 that could pay CIT withheld
 * for a foreign contractor, ticked by the owner and saved for the year
 * with "Save and show" (POST /api/approvals/settings `fctChoices`, one
 * approver action). Ticked ones are left out of the company's own
 * quarters, the 80% and the annual return's G2. A named approver and a
 * viewer see the list read-only.
 *
 * Product/UX fc1 ask 1: right after the ledger check; the full list in
 * date order (no box of its own); one row at 1280, two at 390; a saved
 * payment no longer there a note; an outline "Save and show" (one filled
 * button per page); after a save, focus on the status. Left out of print.
 */
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import {
  focusTarget,
  listChanged,
  namedPayments,
  type FctChoiceSource,
  type FctPaymentCandidate,
} from '../lib/fctChoices';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = defineProps<{
  candidates: FctPaymentCandidate[];
  source: FctChoiceSource | undefined;
  year: string;
  /** The CIT account's code (3334). */
  account: string;
  /** The ledger check's currency (the books' on foreign-currency books). */
  currency: string;
  owner: boolean;
  reload: () => Promise<unknown>;
}>();

const rows = computed(() =>
  [...props.candidates].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  )
);
const ticked = ref(new Set(namedPayments(props.candidates)));
const saving = ref(false);
const savedWords = ref('');
const failed = ref('');
const statusEl = shallowRef<HTMLElement | null>(null);
const failedEl = shallowRef<HTMLElement | null>(null);
const titleEl = shallowRef<HTMLElement | null>(null);
/** The issues' links and the CIT return's land here (Product/UX S3-2). */
const focusTitle = () => focusTarget(titleEl.value);
defineExpose({ focusTitle });
watch(
  () => props.candidates,
  (c) => {
    if (!saving.value) savedWords.value = '';
    ticked.value = new Set(namedPayments(c));
  }
);

const fromWords = computed(() => {
  const s = props.source;
  if (!s || s.from !== 'saved') return t('fct.from.none');
  return s.savedOn
    ? t('fct.from.saved', { date: day(s.savedOn) })
    : t('fct.from.savedFor', { year: props.year });
});

function toggle(name: string, checked: boolean) {
  // Product/UX ask 2 S4-1: the last save's status goes at the first change.
  savedWords.value = '';
  const next = new Set(ticked.value);
  if (checked) next.add(name);
  else next.delete(name);
  ticked.value = next;
}

async function save() {
  if (saving.value || !props.owner) return;
  failed.value = '';
  savedWords.value = '';
  const list = rows.value.filter((r) => ticked.value.has(r.name)).map((r) => r.name);
  const before = props.source?.from === 'saved' ? props.source.value : null;
  if (before !== null && !listChanged(before, list)) {
    savedWords.value = t('fct.unchanged');
    await nextTick();
    focusTarget(statusEl.value);
    return;
  }
  saving.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      fctChoices: { year: props.year, fctPayments: list },
      ...ownerAct(session.name, t('fct.reason.payments')),
    });
    const id = out.fctChoicesRequest?.actionId;
    await props.reload();
    savedWords.value = id ? t('fct.saved', { id }) : t('fct.unchanged');
    await nextTick();
    focusTarget(statusEl.value);
  } catch (err) {
    failed.value = handleError(err);
    await nextTick();
    focusTarget(failedEl.value);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section
    id="fct-payments"
    class="fct-payments space-y-2"
    aria-labelledby="fct-payments-title"
    data-test="fct-payments"
  >
    <h2
      id="fct-payments-title"
      ref="titleEl"
      class="text-lg font-semibold"
      tabindex="-1"
      data-test="fct-payments-title"
    >
      {{ t('fct.payments.title') }}
    </h2>
    <p class="text-sm">{{ t('fct.payments.help', { account }) }}</p>
    <p class="text-sm text-text-muted" data-test="fct-payments-from">
      {{ fromWords }}
    </p>
    <p v-if="!rows.length" class="text-sm" data-test="fct-payments-none">
      {{ t('fct.payments.none', { account, year }) }}
    </p>
    <ul v-else class="space-y-1 text-sm">
      <li v-for="r in rows" :key="r.name" :data-name="r.name">
        <label class="flex items-start gap-2" data-test="fct-payments-row">
          <input
            type="checkbox"
            class="mt-1"
            :checked="ticked.has(r.name)"
            :disabled="!owner"
            @change="
              toggle(r.name, ($event.target as HTMLInputElement).checked)
            "
          />
          <!-- Product/UX fc1 B2: one line per row at 1280 (number, date,
               amount, contractor), two at 390 (number and amount; then
               the date and contractor). Tailwind 2 has no arbitrary grid
               columns: scoped CSS below. -->
          <span class="fct-payment-cells">
            <router-link
              :to="{
                name: 'document',
                params: { schemaName: r.schemaName, name: r.name },
              }"
              class="fct-payment-name link wrap-anywhere"
              >{{ r.name }}</router-link
            >{{ ' ' }}
            <span class="fct-payment-amount num">{{
              amt(r.amount, currency)
            }}</span
            >{{ ' ' }}
            <span class="fct-payment-meta text-text-muted">
              <span class="fct-payment-date whitespace-nowrap">{{
                day(r.date)
              }}</span
              >{{ ' ' }}
              <!-- Task w1215b (fc1 FU 4): a payment after the year end
                   says so, in the last cell (the widest at 1280). -->
              <span
                v-if="r.parties.length || r.afterYearEnd"
                class="fct-payment-party wrap-anywhere"
                ><template v-if="r.parties.length">{{
                  t('fct.payments.withParty', {
                    party: r.parties.join(', '),
                  })
                }}</template
                ><template v-if="r.parties.length && r.afterYearEnd">{{
                  '; '
                }}</template
                ><span
                  v-if="r.afterYearEnd"
                  data-test="fct-payment-after-year-end"
                  >{{ t('fct.payments.afterYearEnd') }}</span
                ></span
              >
            </span>
          </span>
        </label>
      </li>
    </ul>
    <p
      v-if="source?.gone?.length"
      class="text-sm"
      data-test="fct-payments-gone"
    >
      {{ t('fct.gone', { names: source.gone.join(', ') }) }}
    </p>
    <p v-if="!owner" class="text-sm" data-test="fct-payments-not-owner">
      {{ t('fct.notOwner') }}
    </p>
    <div v-else-if="rows.length || source?.from === 'saved'">
      <Button
        type="button"
        variant="outline"
        :aria-disabled="saving ? 'true' : undefined"
        data-test="fct-payments-save"
        @click="save"
        >{{ t('fct.saveAndShow') }}</Button
      >
    </div>
    <div v-if="failed" ref="failedEl" tabindex="-1">
      <Alert tone="error" data-test="fct-payments-save-failed">{{
        t('fct.saveFailed', { why: failed })
      }}</Alert>
    </div>
    <p
      ref="statusEl"
      role="status"
      tabindex="-1"
      class="text-sm"
      :class="{ 'sr-only': !savedWords }"
    >
      <span v-if="savedWords" data-test="fct-payments-saved">{{
        savedWords
      }}</span>
    </p>
  </section>
</template>

<style scoped>
.fct-payment-cells {
  display: grid;
  flex: 1 1 0%;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas: 'name amount' 'meta meta';
  column-gap: 0.75rem;
}
.fct-payment-name {
  grid-area: name;
}
.fct-payment-amount {
  grid-area: amount;
  text-align: right;
}
.fct-payment-meta {
  grid-area: meta;
  display: flex;
  flex-wrap: wrap;
  column-gap: 0.75rem;
}
@media (min-width: 640px) {
  .fct-payment-cells {
    grid-template-columns: 10rem 7rem 9rem minmax(0, 1fr);
    grid-template-areas: none;
  }
  .fct-payment-name,
  .fct-payment-amount {
    grid-area: auto;
  }
  .fct-payment-meta {
    display: contents;
  }
  .fct-payment-name {
    order: 1;
  }
  .fct-payment-date {
    order: 2;
  }
  .fct-payment-amount {
    order: 3;
  }
  .fct-payment-party {
    order: 4;
  }
}
</style>
