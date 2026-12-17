<script setup lang="ts">
/**
 * issue 109 (task vn11; Product/UX vn11 ask 5): Reports → Contractor tax
 * return: 01/NTNN for a month, a read-only preview from
 * `POST /api/view/fct-return`, worked out from the terms saved for each
 * contractor (Foreign contractors, ContractorTax.vue). For the owner and a
 * named approver; a viewer doesn't get it (lib/credentials VIEWER_PAGES).
 *
 * - It opens on the month just ended. The month list says which months
 *   have something in them, from the contractors' own read.
 * - 01/NTNN is declared for each payment unless the company registered to
 *   declare by month (Circular 89/2026 Art. 30.2(a)): the page says it
 *   shows the month, and that one payment's return has the same figures.
 * - Books in another currency with a rate missing: no figure at all, only
 *   the notice and the way to the VND rates page (S2-1).
 * - Print: FctReturnForm, the form's own table on a landscape page. The
 *   button comes with the figures (S4-3).
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t } from '../lib/session';
import { today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import {
  contractorsRefusalKey,
  runWords,
  type ForeignContractors,
} from '../lib/fctTerms';
import {
  changedSince,
  contractorMonthOf,
  contractorMonths,
  inReturn,
  lastMonth,
  latestMonth,
  missingRatesOf,
  monthsWithReturn,
  paymentsIn,
  type FctReturn,
  type MissingRates,
} from '../lib/fctReturn';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import FctReturnForm from '../components/FctReturnForm.vue';
import FctReturnSheet from '../components/FctReturnSheet.vue';
import MissingVndRates from '../components/MissingVndRates.vue';

const route = useRoute();
const router = useRouter();

const period = computed(
  () => contractorMonthOf(route.query.period, today()) ?? lastMonth(today())
);
const months = computed(() => contractorMonths(today()));
const setMonth = (m: string) =>
  void router.replace({ query: { ...route.query, period: m } });

type Answer =
  | { ret: FctReturn; who: ForeignContractors }
  | { missing: MissingRates }
  | { refused: string };
/** Kept from month to month, so the list's marks don't come and go. */
const known = ref<ForeignContractors | null>(null);
const view = useLoad<Answer>(async (): Promise<Answer> => {
  const month = period.value;
  try {
    const who = (
      await api.view<{ foreignContractors: ForeignContractors }>(
        token(),
        'foreign-contractors'
      )
    ).foreignContractors;
    known.value = who;
    const out = await api.viewPost<{ fctReturn: FctReturn }>(
      token(),
      'fct-return',
      { period: month, contractors: [] }
    );
    return { ret: out.fctReturn, who };
  } catch (err) {
    const missing = missingRatesOf(err);
    if (missing) return { missing };
    const refused = contractorsRefusalKey(err);
    if (refused) return { refused };
    throw err;
  }
});
const answer = computed(() =>
  view.data.value && 'ret' in view.data.value ? view.data.value : null
);
const missing = computed(() =>
  view.data.value && 'missing' in view.data.value
    ? view.data.value.missing
    : null
);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);
const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);

const withReturn = computed(() =>
  known.value ? monthsWithReturn(known.value) : new Set<string>()
);
function monthOption(m: string) {
  const words = runWords({ from: m, to: m }, session.lang, t);
  const name = words.charAt(0).toUpperCase() + words.slice(1);
  return withReturn.value.has(m)
    ? t('fctReturn.monthWith', { month: name })
    : name;
}
const changed = computed(() =>
  answer.value
    ? changedSince(answer.value.ret, answer.value.who)
    : new Map<string, string>()
);
const printable = computed(
  () => !!answer.value && inReturn(answer.value.ret).length > 0
);

/* ---- print: the form alone, landscape ---- */
const PRINTING = 'fct-return-printing';
let sheet: HTMLStyleElement | null = null;
function donePrinting() {
  document.body.classList.remove(PRINTING);
  sheet?.remove();
  sheet = null;
}
function print() {
  donePrinting();
  // @page can't be limited to a class, so it's there only while printing.
  sheet = document.createElement('style');
  sheet.textContent = '@page { size: A4 landscape; margin: 12mm; }';
  document.head.appendChild(sheet);
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);

onMounted(() => void view.load());
watch(period, () => void view.load());
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="contractor-return">
    <PageHeader
      :title="t('fctReturn.title')"
      :intro="t('fctReturn.intro')"
      :back="reportsBack()"
    >
      <template v-if="printable" #actions>
        <Button
          variant="outline"
          size="sm"
          data-test="fct-return-print"
          @click="print"
          >{{ t('vatReturn.print') }}</Button
        >
      </template>
    </PageHeader>
    <div class="space-y-1">
      <Label for="fct-return-month">{{ t('vatReturn.month') }}</Label>
      <Select
        id="fct-return-month"
        :model-value="period"
        data-test="fct-return-month"
        @update:model-value="(m) => setMonth(String(m))"
      >
        <option v-for="m in months" :key="m" :value="m">
          {{ monthOption(m) }}
        </option>
      </Select>
    </div>
    <Notice level="attention" data-test="fct-return-preview">{{
      t('vatReturn.preview')
    }}</Notice>

    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <MissingVndRates
        v-if="missing"
        :documents="missing.documents"
        :count="missing.count"
        :owner="isOwnerSignIn()"
        kind="contractor-return"
        :period="period"
      />
      <Notice v-else-if="refused" level="note" data-test="fct-return-refused">{{
        t(refused)
      }}</Notice>
      <div v-else-if="answer" class="space-y-4">
        <div
          v-if="printable"
          class="space-y-1 text-sm text-text-muted"
          data-test="fct-return-basis"
        >
          <p>
            {{ t('fctReturn.basis')
            }}<template v-if="paymentsIn(answer.ret) === 1"
              >{{ ' ' }}{{ t('fctReturn.basisSingle') }}</template
            >
          </p>
          <p v-if="answer.ret.vatCut" data-test="fct-return-vat-cut">
            {{ t('fctTerms.vatCut') }}
          </p>
        </div>
        <FctReturnSheet
          :ret="answer.ret"
          :owner="isOwnerSignIn()"
          :changed="changed"
          :any-marked="answer.who.contractors.length > 0"
          :latest="latestMonth(withReturn, today())"
        />
      </div>
    </StateBlock>
    <Teleport v-if="answer && printable" to="body">
      <div class="fct-form-paper">
        <FctReturnForm
          :ret="answer.ret"
          :company-name="session.companyView?.companyName ?? ''"
        />
      </div>
    </Teleport>
  </main>
</template>
