<script setup lang="ts">
/**
 * issue 111 (task vn11; Product/UX vn11 ask 1): the owner sets a foreign
 * contractor's terms on the Foreign contractor tax page. Opened inline
 * under the contractor (Change), beside another supplier (Mark), or after
 * the lists ("Mark another supplier", the name typed with suggestions).
 *
 * - Yes or No; with No the terms hide (the server keeps them) and Yes
 *   again shows them as they were (S4-5).
 * - The VAT rate as radios; the CIT kind a Select of 14, the percent first
 *   in both, and the chosen kind in full under the Select (S2-1).
 * - Under the CIT kind that takes in reinsurance: whether it is (Product/UX
 *   ask 7), since reinsurance is declared on another form.
 * - Above Save, as soon as a term changes: every month whose return will
 *   read differently (the lead's condition; S3-3), read with the page,
 *   announced once and tied to Save.
 *
 * Save sends only what changed (`foreignContractorTerms`, one approver
 * action); nothing changed sends nothing. A refusal goes under its field,
 * with focus there. The notice after a save is the page's.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import {
  fctTermsBody,
  fctTermsRefusal,
  firstUndecided,
  MONTH_GROUPS_SHOWN,
  NO_REASON_GIVEN,
  monthRuns,
  monthsChanged,
  picksOf,
  picksProblem,
  rateWords,
  runWords,
  SECURITIES_LINE,
  type FctNow,
  type FctPicks,
  type FctRate,
} from '../lib/fctTerms';
import { mergeNames, partySuggester } from '../lib/partySuggest';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  /** The supplier now; typed: the name is asked first. */
  now: FctNow;
  typed?: boolean;
  /** A prefix for the ids (one form open at a time). */
  idBase: string;
  vatRates: FctRate[];
  citRates: FctRate[];
  accounts: string[];
  /** What the page knows of a typed name: its terms and months. */
  known: (party: string) => FctNow;
  /** Names to suggest first. */
  names?: string[];
  /** Opened by the VAT return's link: focus the first undecided term. */
  toUndecided?: boolean;
}>();
const emit = defineEmits<{
  (
    e: 'saved',
    out: {
      party: string;
      changed: boolean;
      marked: boolean;
      actionId: string | null;
    }
  ): void;
  (e: 'cancel'): void;
}>();

const was = ref<FctNow>(props.now);
const picks = ref<FctPicks>(picksOf(props.now));
const issue = ref<{ field: string; key: string } | null>(null);
const error = ref('');
const sending = ref(false);

const id = (part: string) => `${props.idBase}-${part}`;

const found = partySuggester(async (text) => {
  const out = await api.partyNames(token(), text);
  return out.parties?.names ?? [];
});
const suggested = computed(() =>
  mergeNames(props.names ?? [], found.names.value)
);
function onParty(v: string) {
  const next = props.known(v);
  // Another supplier's terms: the form shows what's stored for it. Between
  // two names nothing is stored for, what the owner chose stays.
  if (JSON.stringify(next.terms) !== JSON.stringify(was.value.terms))
    picks.value = { ...picksOf(next), why: picks.value.why };
  was.value = next;
  picks.value.party = v;
  found.ask(v);
}

const VAT = computed(() => [
  ...props.vatRates.map((r) => ({
    value: r.key,
    label: rateWords('vat', r.key, r.percent, session.lang, t),
  })),
  { value: '', label: t('fctTerms.f.undecided') },
]);
const CIT = computed(() => [
  { value: '', label: t('fctTerms.f.undecided') },
  ...props.citRates.map((r) => ({
    value: r.key,
    label: rateWords('cit', r.key, r.percent, session.lang, t),
  })),
]);
const citChosen = computed(
  () => CIT.value.find((o) => o.value === picks.value.citLine)?.label ?? ''
);
const KIND = [
  ['reinsurance', 'fctTerms.f.reinsurance'],
  ['securitiesTransfer', 'fctTerms.f.securitiesTransfer'],
  ['', 'fctTerms.f.undecided'],
] as const;
const PRICE = [
  ['includes', 'fctTerms.f.includes'],
  ['excludes', 'fctTerms.f.excludes'],
  ['', 'fctTerms.f.undecided'],
] as const;
/** The stored account, kept in the list even if it can't be picked today. */
const accountOptions = computed(() =>
  mergeNames(
    was.value.terms.borneTaxAccount ? [was.value.terms.borneTaxAccount] : [],
    props.accounts
  )
);

/* ---- the months whose returns change ---- */
const runs = computed(() => monthRuns(monthsChanged(was.value, picks.value)));
const allMonths = ref(false);
const runsShown = computed(() =>
  allMonths.value ? runs.value : runs.value.slice(0, MONTH_GROUPS_SHOWN)
);
const monthsHidden = computed(() => runs.value.length > runsShown.value.length);
const monthsList = computed(() =>
  runsShown.value.map((r) => runWords(r, session.lang, t)).join(', ')
);

async function focus(target: string) {
  await nextTick();
  if (typeof document !== 'undefined')
    document.getElementById(target)?.focus();
}
const FIELD_ID: Record<string, string> = {
  party: 'party',
  vatGroup: 'vat-0',
  citLine: 'cit',
  securitiesKind: 'kind-0',
  priceIncludesTax: 'price-0',
  treatyCitReliefPercent: 'relief',
  borneTaxAccount: 'account',
};
const focusField = (field: string) =>
  focus(
    id(
      field === 'party' && !props.typed
        ? 'withhold-yes'
        : FIELD_ID[field] ?? 'withhold-yes'
    )
  );
const issueFor = (field: string) =>
  issue.value?.field === field
    ? t(issue.value.key, { party: picks.value.party.trim() })
    : '';

async function showAllMonths() {
  allMonths.value = true;
  // The button goes: focus stays on what it opened.
  await focus(id('months'));
}

async function save() {
  if (sending.value) return;
  issue.value = null;
  error.value = '';
  const problem = picksProblem(picks.value);
  if (problem) {
    issue.value = { field: problem[0], key: problem[1] };
    await focusField(problem[0]);
    return;
  }
  const party = picks.value.party.trim();
  const body = fctTermsBody(was.value.terms, picks.value);
  if (!body) {
    emit('saved', {
      party,
      changed: false,
      marked: was.value.terms.foreignContractor,
      actionId: null,
    });
    return;
  }
  sending.value = true;
  let failed = false;
  try {
    const out = await api.setApprovalSettings(token(), {
      foreignContractorTerms: body,
      ...ownerAct(
        session.name,
        picks.value.why.trim() || NO_REASON_GIVEN
      ),
    });
    const r = out.foreignContractorTermsRequest;
    found.stop();
    emit('saved', {
      party,
      changed: Boolean(r?.changed),
      marked: r?.after.foreignContractor ?? picks.value.foreignContractor,
      actionId: r?.actionId ?? null,
    });
  } catch (err) {
    const refusal = fctTermsRefusal(err);
    if (refusal) {
      issue.value = { field: refusal[0], key: refusal[1] };
      await focusField(refusal[0]);
    } else {
      error.value = handleError(err);
      failed = true;
    }
  } finally {
    sending.value = false;
  }
  // Save was off while it waited, which dropped the focus: back on it.
  if (failed) await focus(id('save'));
}
function cancel() {
  found.stop();
  emit('cancel');
}

onMounted(async () => {
  const term = props.toUndecided ? firstUndecided(picks.value) : null;
  if (props.typed && !props.now.party) return focus(id('party'));
  if (!term) return focus(id('withhold-yes'));
  await focusField(term);
  // From the VAT return: whose terms they are, in view with the term when
  // both fit.
  document.getElementById(id('title'))?.scrollIntoView?.({ block: 'start' });
  document
    .getElementById(id(FIELD_ID[term]))
    ?.scrollIntoView?.({ block: 'nearest' });
});
</script>

<template>
  <form
    class="space-y-4"
    novalidate
    :aria-labelledby="id('title')"
    data-test="fct-form"
    @submit.prevent="save"
    @keydown.esc.prevent="cancel"
  >
    <h3 :id="id('title')" class="wrap-anywhere text-base font-semibold">
      {{
        typed
          ? t('fctTerms.markOther')
          : t('fctTerms.f.title', { party: now.party })
      }}
    </h3>

    <div v-if="typed" class="space-y-1 sm:max-w-sm">
      <Label :for="id('party')">{{ t('fctTerms.f.party') }}</Label>
      <Input
        :id="id('party')"
        :model-value="picks.party"
        :list="id('parties')"
        autocomplete="off"
        maxlength="140"
        :aria-invalid="issueFor('party') ? true : undefined"
        :aria-describedby="issueFor('party') ? id('party-issue') : undefined"
        data-test="fct-party"
        @update:model-value="onParty"
      />
      <datalist :id="id('parties')">
        <option v-for="n in suggested" :key="n" :value="n" />
      </datalist>
    </div>
    <FieldError
      v-if="issueFor('party')"
      :id="id('party-issue')"
      field="party"
      data-test="fct-party-issue"
      >{{ issueFor('party') }}</FieldError
    >

    <fieldset class="space-y-2" data-test="fct-withhold">
      <legend class="text-sm font-medium">
        {{ t('fctTerms.f.withhold') }}
      </legend>
      <label
        v-for="[v, key] in ([
          ['yes', 'fctTerms.f.yes'],
          ['no', 'fctTerms.f.no'],
        ] as const)"
        :key="v"
        class="radio break-words"
      >
        <input
          :id="id(`withhold-${v}`)"
          type="radio"
          :name="id('withhold')"
          :value="v"
          :checked="picks.foreignContractor === (v === 'yes')"
          autocomplete="off"
          :data-test="`fct-withhold-${v}`"
          @change="picks.foreignContractor = v === 'yes'"
        />
        <span class="min-w-0 flex-1">{{ t(key) }}</span>
      </label>
    </fieldset>

    <template v-if="picks.foreignContractor">
      <fieldset class="space-y-2" data-test="fct-vat">
        <legend class="text-sm font-medium">{{ t('fctTerms.f.vat') }}</legend>
        <label v-for="(o, k) in VAT" :key="o.value" class="radio break-words">
          <input
            :id="id(`vat-${k}`)"
            type="radio"
            :name="id('vat')"
            :value="o.value"
            :checked="picks.vatGroup === o.value"
            autocomplete="off"
            :data-test="`fct-vat-${o.value || 'undecided'}`"
            @change="picks.vatGroup = o.value"
          />
          <span class="min-w-0 flex-1">{{ o.label }}</span>
        </label>
      </fieldset>

      <div class="space-y-1 sm:max-w-md">
        <Label :for="id('cit')">{{ t('fctTerms.f.cit') }}</Label>
        <Select
          :id="id('cit')"
          v-model="picks.citLine"
          class="w-full"
          :aria-describedby="picks.citLine ? id('cit-chosen') : undefined"
          data-test="fct-cit"
        >
          <option v-for="o in CIT" :key="o.value" :value="o.value">
            {{ o.label }}
          </option>
        </Select>
        <p
          v-if="picks.citLine"
          :id="id('cit-chosen')"
          class="text-sm text-text-muted"
          data-test="fct-cit-chosen"
        >
          {{ citChosen }}
        </p>
      </div>

      <fieldset
        v-if="picks.citLine === SECURITIES_LINE"
        class="space-y-2"
        data-test="fct-kind"
      >
        <legend class="text-sm font-medium">{{ t('fctTerms.f.kind') }}</legend>
        <label v-for="([v, key], k) in KIND" :key="v" class="radio break-words">
          <input
            :id="id(`kind-${k}`)"
            type="radio"
            :name="id('kind')"
            :value="v"
            :checked="picks.securitiesKind === v"
            autocomplete="off"
            :aria-describedby="
              v === 'reinsurance' ? id('kind-help') : undefined
            "
            :data-test="`fct-kind-${v || 'undecided'}`"
            @change="picks.securitiesKind = v"
          />
          <span class="min-w-0 flex-1">{{ t(key) }}</span>
        </label>
        <p :id="id('kind-help')" class="text-sm text-text-muted">
          {{ t('fctTerms.f.kindHelp') }}
        </p>
      </fieldset>

      <fieldset class="space-y-2" data-test="fct-price">
        <legend class="text-sm font-medium">
          {{ t('fctTerms.f.price') }}
        </legend>
        <label
          v-for="([v, key], k) in PRICE"
          :key="v"
          class="radio break-words"
        >
          <input
            :id="id(`price-${k}`)"
            type="radio"
            :name="id('price')"
            :value="v"
            :checked="picks.price === v"
            autocomplete="off"
            :data-test="`fct-price-${v || 'undecided'}`"
            @change="picks.price = v"
          />
          <span class="min-w-0 flex-1">{{ t(key) }}</span>
        </label>
      </fieldset>
      <div v-if="picks.price === 'excludes'" class="space-y-1 sm:max-w-md">
        <Label :for="id('account')">{{ t('fctTerms.f.account') }}</Label>
        <Select
          :id="id('account')"
          v-model="picks.borneTaxAccount"
          class="w-full"
          :aria-invalid="issueFor('borneTaxAccount') ? true : undefined"
          :aria-describedby="
            issueFor('borneTaxAccount') ? id('account-issue') : undefined
          "
          data-test="fct-account"
        >
          <option value="">{{ t('fctTerms.f.undecided') }}</option>
          <option v-for="a in accountOptions" :key="a" :value="a">
            {{ a }}
          </option>
        </Select>
        <FieldError
          v-if="issueFor('borneTaxAccount')"
          :id="id('account-issue')"
          field="borneTaxAccount"
          data-test="fct-account-issue"
          >{{ issueFor('borneTaxAccount') }}</FieldError
        >
      </div>

      <div class="space-y-1 sm:max-w-sm">
        <Label :for="id('relief')">{{ t('fctTerms.f.relief') }}</Label>
        <Input
          :id="id('relief')"
          v-model="picks.relief"
          inputmode="numeric"
          autocomplete="off"
          maxlength="3"
          :aria-invalid="issueFor('treatyCitReliefPercent') ? true : undefined"
          :aria-describedby="`${id('relief-help')}${
            issueFor('treatyCitReliefPercent') ? ` ${id('relief-issue')}` : ''
          }`"
          data-test="fct-relief"
        />
        <FieldError
          v-if="issueFor('treatyCitReliefPercent')"
          :id="id('relief-issue')"
          field="treatyCitReliefPercent"
          data-test="fct-relief-issue"
          >{{ issueFor('treatyCitReliefPercent') }}</FieldError
        >
        <p :id="id('relief-help')" class="text-sm text-text-muted">
          {{ t('fctTerms.f.reliefHelp') }}
        </p>
      </div>
    </template>

    <div class="space-y-1 sm:max-w-md">
      <Label :for="id('why')">{{ t('fctTerms.f.why') }}</Label>
      <Input
        :id="id('why')"
        v-model="picks.why"
        autocomplete="off"
        maxlength="500"
        data-test="fct-why"
      />
    </div>

    <!-- The live region stays mounted, so the notice is announced when a
         change brings it, before Save. -->
    <div :id="id('months')" role="status" tabindex="-1">
      <Notice v-if="runs.length" level="attention" data-test="fct-months">
        <p>{{ t('fctTerms.months.change', { months: monthsList }) }}</p>
        <button
          v-if="monthsHidden"
          type="button"
          class="link"
          data-test="fct-months-all"
          @click="showAllMonths"
        >
          {{ t('fctTerms.months.all') }}
        </button>
        <p>{{ t('fctTerms.months.filed') }}</p>
      </Notice>
    </div>
    <p :id="id('posted')" class="text-sm text-text-muted">
      {{ t('fctTerms.f.posted') }}
    </p>

    <Alert v-if="error" tone="error" data-test="fct-error">{{ error }}</Alert>
    <div class="flex flex-col gap-2 sm:flex-row">
      <Button
        :id="id('save')"
        type="submit"
        variant="outline"
        class="w-full sm:w-auto"
        :loading="sending"
        :aria-describedby="`${runs.length ? `${id('months')} ` : ''}${id(
          'posted'
        )}`"
        data-test="fct-save"
        >{{ t('fctTerms.f.save') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        class="w-full sm:w-auto"
        :disabled="sending"
        data-test="fct-cancel"
        @click="cancel"
        >{{ t('fctTerms.f.cancel') }}</Button
      >
    </div>
  </form>
</template>
