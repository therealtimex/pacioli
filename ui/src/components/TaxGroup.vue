<script setup lang="ts">
/**
 * Task set3 (issue 142; Product/UX's settings audit §2 group 2, sketch
 * answer Q2, S2-2): Settings' Tax group: Vietnam's rows, and (task set4)
 * a US C or S corporation's tax depreciation.
 *
 * - Tax group (a micro-enterprise; tools r144b): change. The four groups
 *   and the day it applies from in the open row, then the row's reason;
 *   the same call as before (`microTaxGroup`, set_micro_tax_group). A day
 *   the core refuses is said at the day's field (SettingsRow fieldError).
 * - Household tax status (task 112): change, the same call as the
 *   Household page's form had (`householdTaxStatus`); the page keeps its
 *   status line and links here (one editor, two ways in).
 * - VAT method (issue 287): change (VatMethodRow), for a company whose type
 *   or tax group doesn't decide it.
 * - CIT return choices (task set2): open, to the CIT return, only where the
 *   menu shows that page (Vietnam, not a household: a household files no
 *   CIT, S2-2).
 * - Tax depreciation (task set4, issue 143; Product/UX PRODUCTUX-1 Q6): a
 *   US C or S corporation's, open, to its own form's page at the latest
 *   saved year (one editor, on the page).
 * - Form C-S account lists (task cs1, issue 120): a Singapore company's
 *   three lists, changed here (SgCitListsRow; no Form C-S page yet).
 *
 * Anyone but the owner reads: no Change. The group isn't there when it has
 * no row.
 */
import { computed, ref } from 'vue';
import { ApiError } from '../lib/api';
import type {
  ApprovalSettings,
  MicroTaxGroupOption,
  MicroTaxGroupSettings,
  HouseholdTaxStatusCorrectable,
} from '../lib/api';
import { ownerAct } from '../lib/companies';
import { groupWordsIn } from '../lib/accountingBooks';
import { focusAfter } from '../lib/focusHeading';
import {
  HOUSEHOLD_TAX_STATUSES,
  type HouseholdTaxStatusValue,
  householdRefusalWords,
  notHouseholdWords,
} from '../lib/household';
import { typeWords } from '../lib/organizationType';
import { householdFromAfter, typesFor } from '../lib/typeHistory';
import { session, t, tn } from '../lib/session';
import { amt, calendarYearStart } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import SettingsRow from './ui/SettingsRow.vue';
import SgCitListsRow from './SgCitListsRow.vue';
import InputVatChangeNote from './InputVatChangeNote.vue';
import FuelVatRow from './FuelVatRow.vue';
import VatCutRow from './VatCutRow.vue';
import VatMethodRow from './VatMethodRow.vue';

const props = defineProps<{
  microGroup: MicroTaxGroupSettings | null;
  /** Today's fiscal year's start, from the server (verifier-2 r146 S2-1). */
  thisYearStart: string | null;
  /** A household's tax status (absent for another company). */
  household: {
    status: string | null;
    effectiveFrom: string | null;
    /** task hh6: the latest row, when the owner may still correct it today. */
    correctable?: HouseholdTaxStatusCorrectable | null;
  } | null;
  /** The CIT return's saved choices; null: no row (not VN, or a household). */
  cit: ApprovalSettings['citReturnChoices'] | null;
  /** issue 143: a US C or S corporation's saved tax depreciation; null: no row. */
  taxDep?: ApprovalSettings['taxDepreciation'] | null;
  /** issue 143: an S corporation's is Form 1120-S's (line 14). */
  sCorp?: boolean;
  /** issue 120 (task cs1): Singapore's Form C-S lists; null: no row. */
  sgCit?: {
    lists: NonNullable<ApprovalSettings['sgCitChoices']>;
    savedOn: ApprovalSettings['sgCitChoicesSavedOn'] | null;
  } | null;
  /** issue 258: Vietnam's 8 % VAT rate; null: no row. */
  vatCut?: ApprovalSettings['vatCut'] | null;
  /** issue 287: the VAT method; null: the type or the tax group decides. */
  vatMethod?: ApprovalSettings['vatMethod'] | null;
  /** issue 287: since the company last stopped or started deducting VAT. */
  inputVatChange?: ApprovalSettings['inputVatChange'] | null;
  owner: boolean;
  /** After a save, the page reads the settings again. */
  reload: () => Promise<boolean>;
}>();

const any = computed(
  () =>
    !!(
      props.microGroup ||
      props.household ||
      props.cit ||
      props.taxDep ||
      props.vatCut ||
      props.vatMethod ||
      props.sgCit
    )
);

const methodRow = ref<{ start(): void } | null>(null);

/* ------------------------------------------------------------ tax group */
const groupRow = ref<{ start(): void } | null>(null);
const group = ref<number | null>(null);
const groupFrom = ref('');
const groupTried = ref(false);
const groupSaving = ref(false);
const groupError = ref('');
const groupSaved = ref('');
/** tools r147b: a day the group can't apply from, at the day's field. */
const groupFromError = ref<string | null>(null);

/** The group in force, in words, or the server's words asking for one. */
const microGroupLine = computed(() => {
  const m = props.microGroup;
  if (!m) return '';
  // tools r147b: before the first day a group may apply from, why this year
  // has none, then the group set for that day (or the words asking).
  const waits =
    m.group === null && !!m.earliestFrom && m.earliestFrom > m.asOf
      ? m.regime?.regime === 'TT132'
        ? t('settings.microGroup.tt132Wait', {
            start: m.regime.fiscalYearStart,
            date: m.earliestFrom,
          })
        : t('settings.microGroup.notYet', { date: m.earliestFrom })
      : '';
  // tools r147c: a group recorded from an earlier day than it may apply.
  const recorded = (recordedFrom?: string | null, appliesFrom?: string | null) =>
    recordedFrom && appliesFrom && recordedFrom !== appliesFrom
      ? ` ${t('settings.microGroup.recorded', {
          recorded: recordedFrom,
          date: appliesFrom,
        })}`
      : '';
  if (waits && m.next) {
    return `${waits} ${t('settings.microGroup.next', {
      date: m.next.effectiveFrom,
      group: String(m.next.group),
      words: groupWordsIn(m.next.words, session.lang),
    })}${recorded(m.next.recordedFrom, m.next.effectiveFrom)}`;
  }
  if (m.group === null) {
    const w = (m.missing ?? {}) as Record<string, string>;
    const ask = w[session.lang] ?? w.en ?? '';
    return waits ? `${waits} ${ask}` : ask;
  }
  const g = m.groups.find((x) => x.group === m.group);
  const applies = m.appliesFrom ?? m.effectiveFrom;
  const state = t('settings.microGroup.state', {
    group: String(m.group),
    words: groupWordsIn(g?.words, session.lang),
    date: applies ?? m.asOf,
  });
  const note = recorded(m.effectiveFrom, applies);
  return note ? `${state}.${note}` : state;
});
/**
 * The open row's first day: with no group yet, where the micro period
 * starts (this fiscal year's start, tools r146), else the day shown; never
 * before the first day a group may apply from (tools r147).
 */
const microGroupFrom = computed(() => {
  const m = props.microGroup;
  if (!m) return '';
  const yearStart = props.thisYearStart ?? m.asOf;
  const day =
    m.group !== null
      ? m.asOf
      : m.stretchFrom ?? (yearStart <= m.asOf ? yearStart : m.asOf);
  return m.earliestFrom && m.earliestFrom > day ? m.earliestFrom : day;
});
const groupDirty = computed(
  () =>
    group.value !== (props.microGroup?.group ?? null) ||
    groupFrom.value !== microGroupFrom.value
);
function optionWords(g: MicroTaxGroupOption): string {
  return t('settings.microGroup.option', {
    group: String(g.group),
    // A label of its own: the words as written (lowered only mid-sentence).
    words: g.words[session.lang] ?? g.words.en,
  });
}
function openGroup() {
  group.value = props.microGroup?.group ?? null;
  groupFrom.value = microGroupFrom.value;
  groupTried.value = false;
  groupError.value = '';
  groupSaved.value = '';
  groupFromError.value = null;
}
/** tools r147: a day the group can't apply from, by its reason; else null. */
function groupRefusal(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as {
    reason?: string;
    effectiveFrom?: string;
    earliestFrom?: string;
  };
  const key = `settings.microGroup.refused.${d.reason ?? ''}`;
  if (!d.reason || !d.earliestFrom || t(key) === key) return null;
  return t(key, { date: d.earliestFrom, from: d.effectiveFrom ?? groupFrom.value });
}
async function saveGroup(reason: string) {
  groupTried.value = true;
  groupError.value = '';
  groupFromError.value = null;
  const chosen = props.microGroup?.groups.find((g) => g.group === group.value);
  if (!chosen) {
    void focusAfter('[data-test=micro-tax-group-choice]');
    return;
  }
  groupSaving.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      microTaxGroup: {
        vat: chosen.vat,
        cit: chosen.cit,
        effectiveFrom: groupFrom.value,
      },
      ...ownerAct(session.name, reason),
    });
    await props.reload();
    groupSaved.value = out.changed
      ? t('settings.microGroup.saved', {
          group: String(chosen.group),
          words: groupWordsIn(chosen.words, session.lang),
          date: groupFrom.value,
          id: out.actionId ?? '',
        })
      : t('settings.unchanged');
  } catch (err) {
    const words = groupRefusal(err);
    if (words) {
      groupFromError.value = words;
      void focusAfter('#micro-tax-group-from');
    } else groupError.value = handleError(err);
  } finally {
    groupSaving.value = false;
  }
}

/* ----------------------------------------------------- household status */
const statusRow = ref<{ start(): void } | null>(null);
const status = ref<HouseholdTaxStatusValue | ''>('');
const statusFrom = ref('');
const statusTried = ref(false);
const statusSaving = ref(false);
const statusError = ref('');
const statusSaved = ref('');
/** The day it starts on: this year's first day (a household's year is the calendar's). */
const yearStart = () =>
  props.household?.effectiveFrom && !props.household.status
    ? props.household.effectiveFrom
    : calendarYearStart(props.thisYearStart);
const statusValue = computed(() => {
  const h = props.household;
  if (!h?.status) return t('settings.household.unset');
  return t('settings.household.value', {
    status: t(`household.taxStatusName.${h.status}`),
    date: h.effectiveFrom ?? '',
  });
});
const statusDirty = computed(
  () =>
    status.value !== (props.household?.status ?? '') ||
    // Task vn12 (issue 189): taking a change back may go to the status in
    // force today; ticking the box is then the edit.
    (!!correctable.value && correction.value)
);
/**
 * task hh6 (hh4 follow-up 11): the latest row, entered today, may be
 * corrected (its own approver action): offered when the day chosen is that
 * row's and the status differs.
 */
const correction = ref(false);
/** Follow-up 4: only a status the server would take back to. */
const canBe = (c: HouseholdTaxStatusCorrectable, to: string) =>
  !c.to || c.to.includes(to);
/** It can go back to PIT on revenue: what the take-back is for. */
const takeBack = computed(() => {
  const c = props.household?.correctable;
  return c?.until && canBe(c, 'revenuePercent') ? c : null;
});
const correctable = computed(() => {
  const c = props.household?.correctable;
  return c && statusFrom.value === c.effectiveFrom && status.value
    ? status.value !== c.status && canBe(c, status.value)
      ? c
      : null
    : null;
});
/**
 * Task vn12 (Product/UX ask 1b): from its first day the status to take back is
 * the one in force, so the row opens on it and no tick fits yet: say what to
 * do first.
 */
const takeBackPick = computed(() => {
  const c = takeBack.value;
  // Not once it was taken back: the row from that day is then the owner's own.
  return c &&
    c.status === 'taxableIncome' &&
    statusFrom.value === c.effectiveFrom &&
    status.value === c.status
    ? c
    : null;
});
function openStatus() {
  status.value = (props.household?.status as HouseholdTaxStatusValue) ?? '';
  // Task vn12 (issue 189): a change that can be taken back opens on its day.
  statusFrom.value = takeBack.value
    ? takeBack.value.effectiveFrom
    : yearStart();
  statusTried.value = false;
  statusError.value = '';
  statusSaved.value = '';
  correction.value = false;
}
async function saveStatus(reason: string) {
  statusTried.value = true;
  statusError.value = '';
  if (!status.value) {
    void focusAfter('[data-test=household-tax-status-choice]');
    return;
  }
  // Product/UX vn12 ask 1 S3-2: say it at the tick, with nothing sent; the
  // server would refuse with the 2-year lock, which isn't the point here.
  const back = correctable.value?.until ? correctable.value : null;
  if (back && !correction.value) {
    statusError.value = t('household.taxStatusTakeBackTick', {
      day: back.effectiveFrom,
    });
    return;
  }
  const saved = status.value;
  statusSaving.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      householdTaxStatus: {
        status: status.value,
        effectiveFrom: statusFrom.value,
        ...(correctable.value && correction.value ? { correction: true } : {}),
      },
      ...ownerAct(session.name, reason),
    });
    await props.reload();
    statusSaved.value = !out.changed
      ? t('settings.unchanged')
      : back
      ? t('household.taxStatusTakenBack', {
          day: back.effectiveFrom,
          status: t(`household.taxStatusName.${saved}`),
        })
      : t('household.taxStatusSaved');
  } catch (err) {
    // ui r153/r154: the server's NOT_HOUSEHOLD in words, with the day the
    // company becomes one when known.
    statusError.value =
      notHouseholdWords(
        err,
        t,
        (x) => typeWords(x, t),
        (asOf) => householdFromAfter(typesFor(session.company?.id), asOf)
      ) ??
      // task hh6 (issue 136 follow-up 5): the 2-year lock and the 3 billion
      // rule, in the server's own words in the page's language.
      householdRefusalWords(err, session.lang) ??
      handleError(err);
    // The lock refused a row that may still be corrected: say how.
    const refused = (err as { details?: { reason?: unknown } })?.details
      ?.reason;
    if (correctable.value && !correction.value) {
      if (refused === 'INCOME_METHOD_LOCKED')
        statusError.value += ` ${t('household.taxStatusCorrectionHint', {
          day: correctable.value.effectiveFrom,
        })}`;
      // task hh7: the server's words already say "correct it today"; the
      // row adds how: the tick on this row.
      else if (refused === 'STATUS_DATE_TAKEN')
        statusError.value += ` ${t('household.taxStatusCorrectionTick')}`;
    }
  } finally {
    statusSaving.value = false;
  }
}

/* ---------------------------------------------------------- CIT choices */
const citValue = computed(() => {
  const c = props.cit;
  if (!c) return '';
  const n = (v: unknown[] | undefined) => v?.length ?? 0;
  const parts = [
    tn('settings.cit.nonDeductible', n(c.nonDeductibleAccounts)),
    tn('settings.cit.interest', n(c.interestAccounts)),
    tn('settings.cit.interestIncome', n(c.interestIncomeAccounts)),
  ];
  // The latest year with a saved rate (the server lists years with choices).
  const year = Object.keys(c.years ?? {})
    .sort()
    .reverse()
    .find((y) => !!c.years?.[y]?.rate);
  const rate = year ? c.years?.[year]?.rate : null;
  if (year && rate) parts.push(t('settings.cit.rate', { year, rate }));
  return parts.join(' · ');
});

/* ------------------------------------------------- tax depreciation */
/** issue 143: "2025: $7,000.00 (and 1 earlier year)", or "Nothing saved". */
const taxDepForm = computed(() => (props.sCorp ? '1120-S' : '1120'));
const taxDepValue = computed(() => {
  const [latest, ...earlier] = props.taxDep?.years ?? [];
  if (!latest) return t('settings.taxDep.unset');
  const one = t('settings.taxDep.value', {
    year: latest.taxYear,
    amount: amt(latest.amount, session.company?.currency ?? 'USD'),
  });
  return earlier.length
    ? `${one} ${tn('settings.taxDep.earlier', earlier.length)}`
    : one;
});
/** Open: the latest saved year, or the form's own default year. */
const taxDepTo = computed(() => {
  const latest = props.taxDep?.years[0];
  return {
    name: props.sCorp ? 'form-1120-s' : 'form-1120',
    ...(latest ? { query: { taxYear: latest.taxYear } } : {}),
  };
});

defineExpose({
  openStatus: () => statusRow.value?.start(),
  openGroup: () => groupRow.value?.start(),
  openMethod: () => methodRow.value?.start(),
});
</script>

<template>
  <SettingsGroup
    v-if="any"
    id-base="set-tax"
    :title="t('settings.group.tax')"
    data-group="tax"
  >
    <VatMethodRow
      v-if="vatMethod"
      ref="methodRow"
      :value="vatMethod"
      :owner="owner"
      :reload="reload"
    >
      <template v-if="inputVatChange" #after
        ><InputVatChangeNote :change="inputVatChange"
      /></template>
    </VatMethodRow>
    <VatCutRow v-if="vatCut" :value="vatCut" :owner="owner" :reload="reload" />
    <FuelVatRow v-if="vatCut?.notDeclared" :value="vatCut.notDeclared" />
    <SettingsRow
      v-if="microGroup"
      ref="groupRow"
      kind="change"
      id-base="micro-tax-group"
      focus-checked="micro-tax-group"
      :label="t('settings.microGroup.title')"
      :value="microGroupLine"
      :help="t('settings.microGroup.what')"
      :read-only="!owner"
      :dirty="groupDirty"
      :saving="groupSaving"
      :error="groupError"
      :field-error="!!groupFromError"
      :saved="groupSaved"
      data-row="tax-group"
      data-test="micro-tax-group"
      @open="openGroup"
      @save="saveGroup"
    >
      <template #value
        ><span data-test="micro-tax-group-state">{{
          microGroupLine
        }}</span></template
      >
      <template v-if="inputVatChange && !vatMethod" #body
        ><InputVatChangeNote :change="inputVatChange"
      /></template>
      <fieldset class="space-y-2">
        <legend class="text-sm font-medium mb-1">
          {{ t('settings.microGroup.choose') }}
        </legend>
        <label
          v-for="g in microGroup.groups"
          :key="g.group"
          class="radio break-words"
        >
          <input
            type="radio"
            name="micro-tax-group"
            :value="g.group"
            :checked="group === g.group"
            autocomplete="off"
            data-test="micro-tax-group-choice"
            @change="group = g.group"
          />
          <span class="min-w-0 flex-1" data-test="radio-words">{{
            optionWords(g)
          }}</span>
        </label>
        <FieldError v-if="groupTried && group === null" field="microTaxGroup">{{
          t('settings.microGroup.required')
        }}</FieldError>
      </fieldset>
      <div class="ui-setting-field">
        <Label for="micro-tax-group-from">{{
          t('settings.microGroup.from')
        }}</Label>
        <DateField
          id="micro-tax-group-from"
          v-model="groupFrom"
          :error="groupFromError"
          data-test="micro-tax-group-from"
          @update:model-value="groupFromError = null"
        />
      </div>
    </SettingsRow>

    <SettingsRow
      v-if="household"
      ref="statusRow"
      kind="change"
      id-base="household-tax-status"
      focus-checked="household-tax-status"
      :label="t('household.taxStatus')"
      :value="statusValue"
      :read-only="!owner"
      :dirty="statusDirty"
      :saving="statusSaving"
      :error="statusError"
      :saved="statusSaved"
      data-row="household-tax-status"
      @open="openStatus"
      @save="saveStatus"
    >
      <template v-if="inputVatChange && !vatMethod && !microGroup" #body
        ><InputVatChangeNote :change="inputVatChange"
      /></template>
      <!-- issue 112 (task vn12): the two methods side by side. -->
      <template #help>
        {{ t('settings.household.what') }}
        {{ ' '
        }}<router-link
          class="link"
          :to="{ name: 'household-methods', query: { from: 'settings' } }"
          data-test="household-methods-link"
          >{{ t('methods.link') }}</router-link
        >
      </template>
      <fieldset class="space-y-2">
        <legend class="text-sm font-medium mb-1">
          {{ t('household.taxStatusChoose') }}
        </legend>
        <label
          v-for="s in HOUSEHOLD_TAX_STATUSES"
          :key="s"
          class="radio break-words"
        >
          <input
            type="radio"
            name="household-tax-status"
            :value="s"
            :checked="status === s"
            autocomplete="off"
            data-test="household-tax-status-choice"
            @change="status = s"
          />
          <span class="min-w-0 flex-1" data-test="radio-words">{{
            t(`household.taxStatusName.${s}`)
          }}</span>
        </label>
        <FieldError v-if="statusTried && !status" field="householdTaxStatus">{{
          t('household.taxStatusRequired')
        }}</FieldError>
      </fieldset>
      <div class="ui-setting-field">
        <Label for="household-tax-status-from">{{
          t('household.taxStatusFrom')
        }}</Label>
        <DateField
          id="household-tax-status-from"
          v-model="statusFrom"
          data-test="household-tax-status-from"
        />
      </div>
      <!-- task hh6: correcting today's entry, made by mistake. -->
      <!-- Product/UX answer 2 S3-1: box and sentence on one line, the
           label beside its box at every width; the help under the label. -->
      <div v-if="correctable" data-test="household-tax-status-correction">
        <div class="flex items-start gap-2">
          <input
            id="household-tax-status-correction"
            v-model="correction"
            type="checkbox"
            class="mt-0.5 h-4 w-4 flex-shrink-0"
            aria-describedby="household-tax-status-correction-help"
            data-test="household-tax-status-correction-box"
          />
          <Label for="household-tax-status-correction" class="min-w-0">{{
            t(
              correctable.until
                ? 'household.taxStatusTakeBack'
                : 'household.taxStatusCorrection',
              {
                day: correctable.effectiveFrom,
                status: t(`household.taxStatusName.${correctable.status}`),
              }
            )
          }}</Label>
        </div>
        <HelpText id="household-tax-status-correction-help" class="pl-6">{{
          correctable.until
            ? t('household.taxStatusTakeBackHelp', { until: correctable.until })
            : t('household.taxStatusCorrectionHelp')
        }}</HelpText>
      </div>
      <p
        v-else-if="takeBackPick"
        class="text-sm"
        data-test="household-tax-status-take-back-pick"
      >
        {{
          t('household.taxStatusTakeBackPick', {
            status: t(`household.taxStatusName.${takeBackPick.status}`),
            day: takeBackPick.effectiveFrom,
            until: takeBackPick.until ?? '',
          })
        }}
      </p>
    </SettingsRow>

    <SettingsRow
      v-if="cit"
      kind="open"
      id-base="cit-choices"
      :label="t('settings.cit.title')"
      :value="citValue"
      :help="t('settings.cit.what')"
      :to="{ name: 'cit-return' }"
      :link-label="t('settings.cit.open')"
      data-row="cit-choices"
    />

    <SettingsRow
      v-if="taxDep"
      kind="open"
      id-base="tax-depreciation"
      :label="t('settings.taxDep.title', { form: taxDepForm })"
      :value="taxDepValue"
      :help="
        t('settings.taxDep.what', {
          form: taxDepForm,
          line: sCorp ? '14' : '20',
        })
      "
      :to="taxDepTo"
      :link-label="t('settings.taxDep.open', { form: taxDepForm })"
      data-row="tax-depreciation"
    />

    <SgCitListsRow
      v-if="sgCit"
      :lists="sgCit.lists"
      :saved-on="sgCit.savedOn"
      :owner="owner"
      :reload="reload"
    />
  </SettingsGroup>
</template>
