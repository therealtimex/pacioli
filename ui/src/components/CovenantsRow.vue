<script setup lang="ts">
/**
 * Issue 241, round 2: one lender's covenants, a change row in Settings'
 * Lenders group (CovenantsGroup). With no set, the row adds a lender.
 *
 * - Closed: the lender's terms ("minimum cash at least 100,000, tested
 *   monthly; …"), or that none are tested, and the day and record of the
 *   save. A named approver or a viewer: no Change.
 * - Open: the lender's name (fixed once saved: another name is another
 *   lender), a line per measure (tested or not; at least or at most; the
 *   threshold; how often; debt to equity's basis), the loan and interest
 *   accounts as boxes of the chart's liability and expense accounts (a
 *   group counts every account under it, later ones too), the optional
 *   lists under "Other accounts", the stated next-12-months debt service
 *   and a note.
 * - Save sends the whole set and the reason: one approver action; an
 *   unchanged set records nothing. What the server would refuse is said at
 *   its field first; a refusal it gives is said at its field too.
 */
import { computed, nextTick, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import {
  ACCOUNT_LISTS,
  FREQUENCIES,
  formOf,
  formProblems,
  LIST_ROOT,
  MEASURES,
  readBack,
  refusalAt,
  requestOf,
  setLines,
} from '../lib/covenants';
import type {
  AccountList,
  CovenantForm,
  CovenantSet,
  Measure,
  Problem,
} from '../lib/covenants';
import { day } from '../lib/format';
import type { SgChartAccount } from '../lib/sgCitLists';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { isVietnam } from '../lib/vatReturn';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Select from './ui/Select.vue';
import SettingsRow from './ui/SettingsRow.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  /** The lender's saved set; null: the row adds a lender. */
  set: CovenantSet | null;
  /** The lenders already saved (a new one can't take their names). */
  lenders: string[];
  owner: boolean;
  /** After a save, the page reads the settings again. */
  reload: () => Promise<boolean>;
}>();

const base = computed(() =>
  props.set
    ? `covenants-${props.lenders.indexOf(props.set.lender)}`
    : 'covenants-new'
);
const lines = computed(() =>
  props.set ? setLines(props.set, (k, p) => t(k, p), session.lang) : []
);
const savedLine = computed(() =>
  props.set?.savedOn
    ? t('settings.covenants.savedOn', {
        day: day(props.set.savedOn),
        id: props.set.actionId ?? '',
      })
    : ''
);

/* ------------------------------------------------------------ the chart */
const chart = ref<SgChartAccount[] | null>(null);
const chartFailed = ref(false);
async function loadChart() {
  if (chart.value) return;
  chartFailed.value = false;
  try {
    const out = await api.view<{ chart: { accounts: SgChartAccount[] } }>(
      token(),
      'accounts',
      { includeDisabled: 'true' }
    );
    chart.value = out.chart.accounts;
  } catch {
    chartFailed.value = true;
  }
}

/**
 * A list's help. Vietnam's defaults are its own (spec 06, 4.5): 821 for
 * income tax, and 214 by the pairing rule for depreciation, since no
 * Vietnamese account carries the Depreciation type.
 */
function listHelpKey(list: AccountList) {
  const vn =
    isVietnam(session.companyView?.country) &&
    (list === 'incomeTaxAccounts' || list === 'depreciationAccounts');
  return `settings.covenants.${vn ? 'listHelpVn' : 'listHelp'}.${list}`;
}

/**
 * A list's box: the chart's accounts of its root type, in chart order.
 * The root group itself is left out (Product/UX: ticking "Liabilities"
 * would make every liability a loan), unless it was saved.
 */
function boxOf(list: AccountList) {
  const root = LIST_ROOT[list];
  const all = (chart.value ?? []).filter((a) => a.rootType === root);
  const accounts = all.filter(
    (a) => a.level > 0 || form.value.lists[list].includes(a.name)
  );
  const top = Math.min(...accounts.map((a) => a.level));
  return accounts.map((a) => ({
    account: a,
    indent: Math.max(0, a.level - top) * 0.75,
    checked: form.value.lists[list].includes(a.name),
  }));
}
/** Names saved that the chart no longer shows. */
function staleOf(list: AccountList) {
  if (!chart.value) return [];
  const names = new Set(chart.value.map((a) => a.name));
  return form.value.lists[list].filter((n) => !names.has(n));
}

/** An account's name in a box or the ticked line: a group says so. */
function accountName(name: string) {
  const a = chart.value?.find((x) => x.name === name);
  return a?.isGroup ? t('settings.covenants.group', { name }) : name;
}
/** What is ticked in a list, in chart order (saved names the chart lost last). */
function tickedOf(list: AccountList) {
  const order = (chart.value ?? []).map((a) => a.name);
  const at = (n: string) => {
    const i = order.indexOf(n);
    return i < 0 ? order.length : i;
  };
  return [...form.value.lists[list]].sort((a, b) => at(a) - at(b));
}

/* ------------------------------------------------------------- the form */
const form = ref<CovenantForm>(formOf(props.set, session.lang));
const problems = ref<Record<string, string>>({});
const saving = ref(false);
const error = ref('');
const savedWords = ref('');
const dirty = computed(
  () =>
    JSON.stringify(requestOf(form.value, session.lang)) !==
    JSON.stringify(requestOf(formOf(props.set, session.lang), session.lang))
);

function toggle(list: AccountList, name: string, on: boolean) {
  const now = form.value.lists[list].filter((n) => n !== name);
  form.value.lists[list] = on ? [...now, name] : now;
}

const fieldId = (f: string) => `${base.value}-${f.replace('.', '-')}`;
async function focusField(f: string) {
  await nextTick();
  const el = document.getElementById(fieldId(f));
  if (!el) return;
  if (!el.hasAttribute?.('tabindex')) el.setAttribute?.('tabindex', '-1');
  el.scrollIntoView?.({ block: 'nearest' });
  el.focus?.();
}

function check(): boolean {
  const found: Record<string, Problem> = formProblems(form.value, session.lang);
  if (
    !props.set &&
    props.lenders.includes(form.value.lender.trim()) &&
    !found.lender
  )
    found.lender = { key: 'takenLender' };
  problems.value = Object.fromEntries(
    Object.entries(found).map(([f, p]) => [
      f,
      t(`settings.covenants.problem.${p.key}`, {
        ...p.vars,
        list: ACCOUNT_LISTS.includes(f as AccountList)
          ? t(`settings.covenants.list.${f}`)
          : '',
      }),
    ])
  );
  const first = Object.keys(found)[0];
  if (first) void focusField(first);
  return !first;
}

async function onOpen() {
  form.value = formOf(props.set, session.lang);
  problems.value = {};
  error.value = '';
  savedWords.value = '';
  await loadChart();
}

async function save(reason: string) {
  error.value = '';
  problems.value = {};
  saving.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      covenants: requestOf(form.value, session.lang),
      ...ownerAct(session.name, reason),
    });
    await props.reload();
    const r = out.covenantsRequest;
    savedWords.value = r?.changed
      ? t('settings.covenants.saved', { id: r.actionId ?? '' })
      : t('settings.unchanged');
  } catch (err) {
    const at = refusalAt(err, (k, p) => t(k, p));
    if (at) {
      problems.value = { [at.field]: at.words };
      void focusField(at.field);
    } else error.value = handleError(err);
  } finally {
    saving.value = false;
  }
}

const shownLists = (optional: boolean) =>
  ACCOUNT_LISTS.filter(
    (l) => (l === 'loanAccounts' || l === 'interestAccounts') !== optional
  );
const measureOn = (m: Measure) => form.value.rows[m].tested;
const readAs = (text: string) => {
  const v = readBack(text, session.lang);
  return v === null ? '' : t('settings.covenants.readAs', { value: v });
};
</script>

<template>
  <SettingsRow
    kind="change"
    :id-base="base"
    :label="
      set
        ? t('settings.covenants.title', { lender: set.lender })
        : t('settings.covenants.add')
    "
    :help="set ? savedLine : t('settings.covenants.what')"
    :read-only="!owner"
    :dirty="dirty"
    :saving="saving"
    :error="error"
    :field-error="Object.values(problems).some(Boolean)"
    :saved="savedWords"
    :check="check"
    :data-row="base"
    data-test="covenants-row"
    @open="onOpen"
    @save="save"
  >
    <!-- Product/UX ask 1 Q4: one covenant a line. -->
    <template #value>
      <ul v-if="set" class="space-y-0.5" data-test="covenants-line">
        <li
          v-for="(l, i) in lines"
          :key="i"
          class="break-words"
          data-test="covenants-term"
        >
          {{ l }}
        </li>
      </ul>
      <span v-else class="block break-words" data-test="covenants-line">{{
        t('settings.covenants.none')
      }}</span>
    </template>

    <div class="space-y-1">
      <label class="text-sm font-medium" :for="fieldId('lender')">{{
        t('settings.covenants.lender')
      }}</label>
      <Input
        :id="fieldId('lender')"
        v-model="form.lender"
        type="text"
        :readonly="!!set"
        :aria-invalid="!!problems.lender || undefined"
        maxlength="140"
        data-test="covenants-lender"
      />
      <HelpText v-if="set">{{ t('settings.covenants.lenderFixed') }}</HelpText>
      <FieldError v-if="problems.lender" field="lender">{{
        problems.lender
      }}</FieldError>
    </div>

    <fieldset
      :id="fieldId('measures')"
      class="space-y-2"
      data-test="covenants-measures"
    >
      <legend class="text-sm font-medium">
        {{ t('settings.covenants.measures') }}
      </legend>
      <HelpText>{{ t('settings.covenants.measuresHelp') }}</HelpText>
      <!-- Product/UX ask 1 S2-2: two lines a measure, the terms indented
       under its name; each field sized by its wrapper (Input fills it). -->
      <div
        v-for="m in MEASURES"
        :key="m"
        class="space-y-1 text-sm"
        :data-measure="m"
        data-test="covenants-measure"
      >
        <label class="flex items-center gap-2">
          <input
            type="checkbox"
            :checked="form.rows[m].tested"
            @change="
              form.rows[m].tested = ($event.target as HTMLInputElement).checked
            "
          />
          <span>{{ t(`settings.covenants.measure.${m}`) }}</span>
        </label>
        <div v-if="measureOn(m)" class="space-y-1 pl-6">
          <!-- Sweep 12-19 item 29: tops aligned, so "Read as" can sit under
               the limit's own field and the row's controls stay in line. -->
          <div class="flex flex-wrap items-start gap-2">
            <!-- Minimum cash is a floor (the server refuses "at most"). -->
            <span
              v-if="m === 'minimumCash'"
              class="h-9 flex items-center"
              data-test="covenants-floor"
              >{{ t('settings.covenants.atLeast') }}</span
            >
            <Select
              v-else
              v-model="form.rows[m].comparator"
              :aria-label="
                t('settings.covenants.comparatorOf', {
                  measure: t(`settings.covenants.measure.${m}`),
                })
              "
            >
              <option value=">=">{{ t('settings.covenants.atLeast') }}</option>
              <option value="<=">{{ t('settings.covenants.atMost') }}</option>
            </Select>
            <div class="space-y-1" data-test="covenants-limit">
              <div :class="m === 'minimumCash' ? 'w-40' : 'w-28'">
                <Input
                  :id="fieldId(`threshold.${m}`)"
                  v-model="form.rows[m].threshold"
                  size="sm"
                  type="text"
                  inputmode="decimal"
                  :aria-label="
                    t('settings.covenants.thresholdOf', {
                      measure: t(`settings.covenants.measure.${m}`),
                    })
                  "
                  :aria-invalid="!!problems[`threshold.${m}`] || undefined"
                  :aria-describedby="
                    readAs(form.rows[m].threshold)
                      ? fieldId(`read.${m}`)
                      : undefined
                  "
                  data-test="covenants-threshold"
                />
              </div>
              <!-- Product/UX ask 1 S2-1: the figure read back the page's way;
                   sweep 12-19 item 29: under the limit's own field. -->
              <p
                v-if="readAs(form.rows[m].threshold)"
                :id="fieldId(`read.${m}`)"
                class="text-xs text-text-muted whitespace-nowrap"
                data-test="covenants-read"
              >
                {{ readAs(form.rows[m].threshold) }}
              </p>
            </div>
            <Select
              v-model="form.rows[m].testFrequency"
              :aria-label="
                t('settings.covenants.frequencyOf', {
                  measure: t(`settings.covenants.measure.${m}`),
                })
              "
            >
              <option v-for="f in FREQUENCIES" :key="f" :value="f">
                {{ t(`settings.covenants.frequency.${f}`) }}
              </option>
            </Select>
            <Select
              v-if="m === 'debtToEquity'"
              v-model="form.rows[m].basis"
              :aria-label="t('settings.covenants.basisLabel')"
              data-test="covenants-basis"
            >
              <option value="totalLiabilities">
                {{ t('settings.covenants.basis.totalLiabilities') }}
              </option>
              <option value="borrowings">
                {{ t('settings.covenants.basis.borrowings') }}
              </option>
            </Select>
          </div>
          <FieldError
            v-if="problems[`threshold.${m}`]"
            :field="`threshold.${m}`"
            >{{ problems[`threshold.${m}`] }}</FieldError
          >
        </div>
      </div>
      <FieldError v-if="problems.measures" field="measures">{{
        problems.measures
      }}</FieldError>
    </fieldset>

    <p v-if="chartFailed" class="text-sm text-text-muted">
      {{ t('settings.covenants.unread') }}
    </p>
    <HelpText v-if="chart">{{ t('settings.covenants.groupMeaning') }}</HelpText>
    <template v-for="optional in [false, true]" :key="String(optional)">
      <component
        :is="optional ? 'details' : 'div'"
        class="space-y-2"
        :data-test="optional ? 'covenants-other' : 'covenants-accounts'"
      >
        <summary v-if="optional" class="cursor-pointer text-sm font-medium">
          {{ t('settings.covenants.otherAccounts') }}
        </summary>
        <fieldset
          v-for="l in shownLists(optional)"
          :id="fieldId(l)"
          :key="l"
          class="space-y-1"
          :aria-invalid="!!problems[l] || undefined"
          :data-field="l"
          data-test="covenants-list"
        >
          <legend class="text-sm font-medium">
            {{ t(`settings.covenants.list.${l}`) }}
          </legend>
          <HelpText>{{ t(listHelpKey(l)) }}</HelpText>
          <!-- Product/UX ask 1 S3-1: what is ticked, before the box (a tick
           can sit far down a long list). -->
          <p class="text-sm" data-test="covenants-ticked">
            {{
              tickedOf(l).length
                ? t('settings.covenants.ticked', {
                    names: tickedOf(l).map(accountName).join(', '),
                  })
                : t('settings.covenants.nothingTicked')
            }}
          </p>
          <div
            v-if="chart"
            class="
              max-h-48
              overflow-y-auto
              scroll-reveal
              rounded
              border border-border
              p-2
            "
            data-test="covenants-box"
          >
            <label
              v-for="r in boxOf(l)"
              :key="r.account.name"
              class="flex items-start gap-2 py-0.5 text-sm"
              :class="{ 'text-text-muted': r.account.disabled }"
              :style="{ paddingInlineStart: `${r.indent}rem` }"
              :data-account="r.account.name"
              data-test="covenants-account"
            >
              <input
                type="checkbox"
                class="mt-1"
                :checked="r.checked"
                @change="
                  toggle(
                    l,
                    r.account.name,
                    ($event.target as HTMLInputElement).checked
                  )
                "
              />
              <span class="wrap-anywhere">{{
                accountName(r.account.name)
              }}</span>
            </label>
          </div>
          <p
            v-if="staleOf(l).length"
            class="text-sm"
            data-test="covenants-stale"
          >
            {{
              t('settings.covenants.stale', {
                names: staleOf(l)
                  .map((n) => `“${n}”`)
                  .join(', '),
              })
            }}
          </p>
          <FieldError v-if="problems[l]" :field="l">{{
            problems[l]
          }}</FieldError>
        </fieldset>
      </component>
    </template>

    <fieldset class="space-y-1" data-test="covenants-debt-service">
      <legend class="text-sm font-medium">
        {{ t('settings.covenants.debtService') }}
      </legend>
      <HelpText>{{ t('settings.covenants.debtServiceHelp') }}</HelpText>
      <!-- Product/UX ask 1 S3-2 and Q5: side by side, each labelled. -->
      <div class="flex flex-wrap gap-2 text-sm">
        <div class="w-40 space-y-1">
          <label :for="fieldId('debtService')">{{
            t('settings.covenants.debtServiceAmount')
          }}</label>
          <Input
            :id="fieldId('debtService')"
            v-model="form.debtServiceAmount"
            size="sm"
            type="text"
            inputmode="decimal"
            :aria-invalid="!!problems.debtService || undefined"
            :aria-describedby="
              readAs(form.debtServiceAmount)
                ? fieldId('read.debtService')
                : undefined
            "
            data-test="covenants-debt-amount"
          />
          <p
            v-if="readAs(form.debtServiceAmount)"
            :id="fieldId('read.debtService')"
            class="text-xs text-text-muted"
            data-test="covenants-read"
          >
            {{ readAs(form.debtServiceAmount) }}
          </p>
        </div>
        <div class="w-44 space-y-1">
          <label :for="fieldId('debtServiceOn')">{{
            t('settings.covenants.debtServiceOn')
          }}</label>
          <DateField
            :id="fieldId('debtServiceOn')"
            v-model="form.debtServiceOn"
            size="sm"
            optional
            blank-when-invalid
            :aria-invalid="!!problems.debtServiceOn || undefined"
            data-test="covenants-debt-on"
          />
        </div>
      </div>
      <FieldError v-if="problems.debtService" field="debtService">{{
        problems.debtService
      }}</FieldError>
      <FieldError v-if="problems.debtServiceOn" field="debtServiceOn">{{
        problems.debtServiceOn
      }}</FieldError>
    </fieldset>

    <div class="space-y-1">
      <label class="text-sm font-medium" :for="fieldId('note')">{{
        t('settings.covenants.note')
      }}</label>
      <Textarea
        :id="fieldId('note')"
        v-model="form.note"
        rows="2"
        maxlength="600"
        data-test="covenants-note"
      />
    </div>
  </SettingsRow>
</template>
