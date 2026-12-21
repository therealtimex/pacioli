<script setup lang="ts">
/**
 * ui r156 (issue 101 part 4a; Product/UX r153b's release condition): an S
 * corporation's card in Settings, as the Form 1120-S notes send the owner
 * here:
 * - the shareholders on a chosen day (name, shares, %), and the changes in
 *   force, latest first; the owner records an issue or a transfer and
 *   withdraws the latest change (tools r152b);
 * - the opening AAA the owner states for a fiscal year (tools r153);
 * - which payroll employee (the payroll sheet's anonymous code) is which
 *   shareholder, for the no-wages check (tools r153).
 * Every write is the owner's, with a reason, on the audited settings call
 * (POST /api/approvals/settings), as the tax group's form. Only the owner
 * opens Settings: a named approver is sent home from it (OWNER_PAGES), and
 * a viewer's sign-in doesn't read approvals/settings (VIEWER_VIEWS). With
 * `owner` false the card still shows no forms, as a guard.
 *
 * task set5 (issue 147, Settings audit §3 item 7): the card in two parts,
 * `part`: the register (the shareholders on a day, the changes, record and
 * withdraw, payroll codes) on the Shareholders page under Lists, which a
 * named approver reads too; the opening AAA in its Settings row's body.
 * Each part's writes are the same calls as before.
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
} from 'vue';
import { useUnsavedEdits } from '../lib/unsavedEdits';
import { session, t } from '../lib/session';
import { useScrollStop } from '../lib/scrollStop';
import { api, handleError, token } from '../lib/useApi';
import { mergeNames, partySuggester } from '../lib/partySuggest';
import { ownerAct } from '../lib/companies';
import { amt, day, num } from '../lib/format';
import { typeWords } from '../lib/organizationType';
import type {
  SCorpStatedFigures,
  ShareholdingSettings,
  ShareholdingWrite,
} from '../lib/api';
import {
  AAA_AMOUNT,
  PAYROLL_CODE,
  changeWords,
  dayAfter,
  holdingsOn,
  lowerFirst,
  partiesOf,
  sCorpRefusal,
  sharesIssue,
} from '../lib/sCorp';
import { SUMMARY_YEARS } from '../lib/settingsSummary';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  /** task set5: the register (its page) or the opening AAA (Settings). */
  part: 'register' | 'aaa';
  /**
   * Product/UX set5 S3-1: the parts' headings, h2 on the register's page
   * (under its h1), h4 in a Settings row (under the row's h3).
   */
  level?: 2 | 4;
  /** The settings' shareholding; null before the first row. */
  shareholding: ShareholdingSettings | null;
  /** The figures the owner stated; null before the first. */
  figures: SCorpStatedFigures | null;
  /** The owner's sign-in: the forms; anyone else reads. */
  owner: boolean;
  /** The day the list opens on: today, or a held election's first day. */
  firstDay: string;
  /** The fiscal year the opening AAA form starts on (its first S year). */
  firstYear: string;
  /**
   * task sw2 (set5 follow-up 10): the AAA part sits in Settings' row,
   * whose value already says the stated years (lib/settingsSummary
   * aaaLine): the body lists them only when the row's value is capped.
   */
  inRow?: boolean;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();
const hTag = computed(() => `h${props.level ?? 4}`);

const history = computed(() => props.shareholding?.history ?? []);
const changes = computed(() => props.shareholding?.changes ?? []);
const named = computed(() => partiesOf(props.shareholding));
/**
 * ui r180 (Product/UX r156 S3-3): the company's parties too, as the owner
 * types a name (lib/partySuggest); the card's own names first.
 */
const found = partySuggester(
  async (text) => (await api.partyNames(token(), text)).parties?.names ?? []
);
onBeforeUnmount(found.stop);
const suggested = computed(() => mergeNames(named.value, found.names.value));

/* ---- the list on a day ---- */
const asOf = ref(props.firstDay);
/**
 * task sw2 (Product/UX set5 S4-2): the section names the day it shows,
 * not the page's title again; without a whole date, what it shows.
 */
const holdersHeading = computed(() =>
  /^\d{4}-\d{2}-\d{2}$/.test(asOf.value)
    ? t('sCorp.shareholders.onDay', { date: day(asOf.value) })
    : t('sCorp.shareholders.who')
);
watch(
  () => props.firstDay,
  (d) => (asOf.value = d)
);
/**
 * task set3 P3b (G3 S10e item 6): a recorded change counts from its day (a
 * transfer from the day after), often after the day the list shows, so the
 * list looked unchanged after a save. Once the page's reread brings the
 * change, the list moves to the day it counts from, when that is later.
 */
let showRecorded = false;
watch(
  () => props.shareholding,
  () => {
    if (!showRecorded) return;
    showRecorded = false;
    const latest = history.value
      .filter((h) => !h.withdrawn)
      .map((h) => h.effectiveFrom)
      .sort()
      .pop();
    if (latest && latest > asOf.value) asOf.value = latest;
  }
);
const onDay = computed(() => holdingsOn(history.value, asOf.value));
const words = (c: ShareholdingSettings['changes'][number]) =>
  changeWords(c, history.value, t, (iso) => day(iso));
const changeById = (id: string) => {
  const c = changes.value.find((x) => x.change === id);
  return c ? words(c) : id;
};

/* ---- what the card last did, said once ---- */
const notice = ref('');
/**
 * r156b (Product/UX r156 S3-1, S3-2): each form opens from its own button;
 * after a save the form closes and the notice shows under that button, with
 * focus, where the owner is looking (a withdrawal's, under the changes).
 */
type Form = 'record' | 'aaa' | 'code';
const open = ref<Form | null>(null);
const noticeAt = ref<Form | 'withdraw' | null>(null);
const FIRST_FIELD: Record<Form, () => string> = {
  record: () => `s-corp-kind-${kind.value}`,
  aaa: () => 's-corp-aaa-year',
  code: () => 's-corp-code-party',
};
async function openForm(f: Form) {
  open.value = f;
  notice.value = '';
  await focus(FIRST_FIELD[f]());
}
async function closeForm(f: Form) {
  open.value = null;
  if (f === 'record') {
    tried.value = false;
    error.value = '';
  } else if (f === 'aaa') {
    aaaTried.value = false;
    aaaError.value = '';
  } else {
    codeTried.value = false;
    codeError.value = '';
  }
  await focus(`s-corp-open-${f}`);
}
async function said(
  at: Form | 'withdraw',
  key: string,
  params: Record<string, string>
) {
  notice.value = t(key, params);
  noticeAt.value = at;
  if (at !== 'withdraw') open.value = null;
  emit('saved');
  await focus('s-corp-notice');
}
const refusal = (err: unknown, asked: Record<string, string>) =>
  sCorpRefusal(
    err,
    t,
    (iso) => day(iso),
    (v) => typeWords(v, t),
    changeById,
    asked
  ) ?? handleError(err);
async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}

/* ---- record an issue or a transfer ---- */
const KINDS = ['issued', 'transferred'] as const;
const kind = ref<'issued' | 'transferred'>('issued');
const party = ref('');
const from = ref('');
const to = ref('');
const shares = ref('');
const date = ref(props.firstDay);
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
const issues = computed(() => ({
  party: kind.value === 'issued' && !party.value.trim(),
  from: kind.value === 'transferred' && !from.value.trim(),
  to:
    kind.value === 'transferred' &&
    (!to.value.trim() || to.value.trim() === from.value.trim()),
  shares: sharesIssue(shares.value),
  date: !date.value,
  reason: !reason.value.trim(),
}));
async function record() {
  tried.value = true;
  error.value = '';
  notice.value = '';
  const bad = Object.entries(issues.value).find(([, v]) => v)?.[0];
  if (bad) return focus(`s-corp-${bad}`);
  const n = Number(shares.value.trim());
  const body: ShareholdingWrite =
    kind.value === 'issued'
      ? {
          kind: 'issued',
          date: date.value,
          party: party.value.trim(),
          shares: n,
        }
      : {
          kind: 'transferred',
          date: date.value,
          from: from.value.trim(),
          to: to.value.trim(),
          shares: n,
        };
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      shareholding: body,
      ...ownerAct(session.name, reason.value),
    });
    const id = out.shareholdingRequest?.actionId ?? out.actionId ?? '';
    tried.value = false;
    reason.value = '';
    shares.value = '';
    showRecorded = !!(out.shareholdingRequest?.changed ?? out.changed);
    if (!(out.shareholdingRequest?.changed ?? out.changed))
      said('record', 'settings.unchanged', {});
    else if (body.kind === 'issued')
      said('record', 'sCorp.saved.issued', {
        party: body.party,
        shares: num(n),
        date: day(body.date),
        id,
      });
    else
      said('record', 'sCorp.saved.transferred', {
        shares: num(n),
        from: body.from,
        to: body.to,
        date: day(body.date),
        counts: day(dayAfter(body.date)),
        id,
      });
  } catch (err) {
    error.value = refusal(err, {
      party: party.value.trim(),
      from: from.value.trim(),
      to: to.value.trim(),
      shares: shares.value.trim(),
      date: date.value,
    });
    await focus('s-corp-record-error');
  } finally {
    sending.value = false;
  }
}

/* ---- withdraw the latest change ---- */
const withdrawing = ref<string | null>(null);
// Issue 247: an open form or withdrawal holds something not saved yet
// (Settings asks before Reload to update; Go back focuses it).
useUnsavedEdits({
  dirty: () => open.value !== null || withdrawing.value !== null,
  focus: () =>
    void focus(
      open.value ? FIRST_FIELD[open.value]() : 's-corp-withdraw-reason'
    ),
});
const wReason = ref('');
const wTried = ref(false);
const wError = ref('');
async function askWithdraw(change: string) {
  withdrawing.value = change;
  wReason.value = '';
  wTried.value = false;
  wError.value = '';
  notice.value = '';
  await focus('s-corp-withdraw-reason');
}
async function withdraw() {
  const c = changes.value.find((x) => x.change === withdrawing.value);
  if (!c) return;
  wTried.value = true;
  wError.value = '';
  if (!wReason.value.trim()) return focus('s-corp-withdraw-reason');
  // r156 S4-2: "Withdrawn: the transfer …", lowercase after the colon.
  const what = lowerFirst(words(c));
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      withdrawShareholding: { change: c.change },
      ...ownerAct(session.name, wReason.value),
    });
    withdrawing.value = null;
    if (!(out.withdrawShareholdingRequest?.changed ?? out.changed))
      said('withdraw', 'settings.unchanged', {});
    else
      said('withdraw', 'sCorp.saved.withdrawn', {
        change: what,
        id: out.withdrawShareholdingRequest?.actionId ?? out.actionId ?? '',
      });
  } catch (err) {
    wError.value = refusal(err, {});
    await focus('s-corp-withdraw-error');
  } finally {
    sending.value = false;
  }
}

/* ---- the opening AAA ---- */
const aaaYear = ref(props.firstYear);
watch(
  () => props.firstYear,
  (y) => (aaaYear.value = y)
);
/**
 * r156 S4-3: "If {year} is the company's first year, state 0" only for a
 * year in the books. The books begin with the fiscal year the company was
 * set up in, the stored fiscalYearStart the company view gives (the
 * server's OPENING_AAA_BEFORE_THE_BOOKS reads the same); unknown: shown.
 */
const booksYear = computed(
  () => session.companyView?.fiscalYearStart?.slice(0, 4) ?? null
);
const showFirst = computed(() => {
  const y = aaaYear.value.trim() || props.firstYear;
  return (
    /^\d{4}$/.test(y) && (booksYear.value === null || y >= booksYear.value)
  );
});
const aaaAmount = ref('');
const aaaReason = ref('');
const aaaTried = ref(false);
const aaaError = ref('');
const aaaIssues = computed(() => ({
  year: !/^\d{4}$/.test(aaaYear.value.trim()),
  amount:
    aaaAmount.value.trim() !== '' && !AAA_AMOUNT.test(aaaAmount.value.trim()),
  reason: !aaaReason.value.trim(),
}));
async function stateAAA() {
  aaaTried.value = true;
  aaaError.value = '';
  notice.value = '';
  const bad = Object.entries(aaaIssues.value).find(([, v]) => v)?.[0];
  if (bad) return focus(`s-corp-aaa-${bad}`);
  const year = aaaYear.value.trim();
  const amount = aaaAmount.value.trim() || null;
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      sCorpOpeningAAA: { fiscalYear: year, amount },
      ...ownerAct(session.name, aaaReason.value),
    });
    const r = out.sCorpOpeningAAARequest;
    aaaTried.value = false;
    aaaReason.value = '';
    aaaAmount.value = '';
    if (!(r?.changed ?? out.changed)) said('aaa', 'settings.unchanged', {});
    else
      said(
        'aaa',
        amount === null ? 'sCorp.saved.aaaCleared' : 'sCorp.saved.aaa',
        {
          date: day(r?.fiscalYearStart ?? `${year}-01-01`),
          amount: amount === null ? '' : amt(amount),
          id: r?.actionId ?? out.actionId ?? '',
        }
      );
  } catch (err) {
    aaaError.value = refusal(err, { year });
    await focus('s-corp-aaa-error');
  } finally {
    sending.value = false;
  }
}

/* ---- payroll codes ---- */
const codeParty = ref('');
const code = ref('');
const codeReason = ref('');
const codeTried = ref(false);
const codeError = ref('');
const codeIssues = computed(() => ({
  party: !codeParty.value.trim(),
  code: code.value.trim() !== '' && !PAYROLL_CODE.test(code.value.trim()),
  reason: !codeReason.value.trim(),
}));
async function stateCode() {
  codeTried.value = true;
  codeError.value = '';
  notice.value = '';
  const bad = Object.entries(codeIssues.value).find(([, v]) => v)?.[0];
  if (bad) return focus(`s-corp-code-${bad}`);
  const who = codeParty.value.trim();
  const value = code.value.trim() || null;
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      shareholderPayrollCode: { party: who, payrollCode: value },
      ...ownerAct(session.name, codeReason.value),
    });
    const r = out.shareholderPayrollCodeRequest;
    codeTried.value = false;
    codeReason.value = '';
    code.value = '';
    if (!(r?.changed ?? out.changed)) said('code', 'settings.unchanged', {});
    else
      said(
        'code',
        value === null ? 'sCorp.saved.codeCleared' : 'sCorp.saved.code',
        {
          party: who,
          code: value ?? '',
          id: r?.actionId ?? out.actionId ?? '',
        }
      );
  } catch (err) {
    codeError.value = refusal(err, { party: who });
    await focus('s-corp-code-error');
  } finally {
    sending.value = false;
  }
}

const statedAAA = computed(() =>
  (props.figures?.openingAAA ?? []).filter((f) => f.amount !== '')
);
/**
 * The body's list of stated years, unless the row's value says them all;
 * latest first, as the row's value runs (Product/UX sw2 S4-1).
 */
const aaaListed = computed(() =>
  props.inRow && statedAAA.value.length <= SUMMARY_YEARS
    ? []
    : [...statedAAA.value].sort((a, b) =>
        b.fiscalYearStart.localeCompare(a.fiscalYearStart)
      )
);
const statedCodes = computed(() =>
  (props.figures?.payrollCodes ?? []).filter((f) => f.payrollCode !== '')
);
// task set3 P3b v2 (Product/UX P3b S4-2): a Tab stop only while it scrolls.
const holdersBox = shallowRef<HTMLElement | null>(null);
const holdersBoxStop = useScrollStop(holdersBox);
</script>

<template>
  <section class="space-y-6" data-test="s-corp" :data-part="part">
    <!-- The shareholders on a day. -->
    <section
      v-if="part === 'register'"
      class="space-y-2"
      data-test="s-corp-shareholders"
    >
      <component :is="hTag" id="s-corp-holders-title" class="font-semibold">
        {{ holdersHeading }}
      </component>
      <div class="space-y-1 max-w-xs">
        <Label for="s-corp-asof">{{ t('sCorp.shareholders.on') }}</Label>
        <DateField id="s-corp-asof" v-model="asOf" data-test="s-corp-asof" />
      </div>
      <!-- task set3 P3b (G3 S10e items 1-2): a named box the keyboard can
           scroll when the table can't fit; the table as wide as its columns. -->
      <div
        v-if="onDay.holders.length"
        ref="holdersBox"
        class="overflow-x-auto"
        role="region"
        :tabindex="holdersBoxStop ? 0 : undefined"
        aria-labelledby="s-corp-holders-title"
        data-test="s-corp-holders-box"
      >
        <table class="w-auto text-sm" data-test="s-corp-holders">
          <thead>
            <tr class="text-left">
              <th scope="col" class="py-1 pr-3">
                {{ t('sCorp.shareholders.name') }}
              </th>
              <th scope="col" class="py-1 pr-3 text-right">
                {{ t('sCorp.shareholders.shares') }}
              </th>
              <th scope="col" class="py-1 text-right">
                {{ t('sCorp.shareholders.percent') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="h in onDay.holders"
              :key="h.party"
              class="border-t border-border"
              data-test="s-corp-holder"
            >
              <td class="py-1 pr-3 wrap-anywhere">{{ h.party }}</td>
              <td class="py-1 pr-3 text-right tabular-nums">
                {{ num(h.shares) }}
              </td>
              <td class="py-1 text-right tabular-nums">
                {{ t('sCorp.shareholders.pct', { percent: num(h.percent) }) }}
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="border-t border-border font-semibold">
              <th scope="row" class="py-1 pr-3 text-left">
                {{ t('sCorp.shareholders.total') }}
              </th>
              <td class="py-1 pr-3 text-right tabular-nums">
                {{ num(onDay.total) }}
              </td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p v-else data-test="s-corp-none">
        {{ t('sCorp.shareholders.none', { date: day(asOf) }) }}
      </p>
    </section>

    <!-- The changes in force, latest first. -->
    <section
      v-if="part === 'register' && changes.length"
      class="space-y-2"
      data-test="s-corp-changes"
    >
      <component :is="hTag" class="font-semibold">{{
        t('sCorp.changes.title')
      }}</component>
      <ul class="space-y-2">
        <li
          v-for="c in changes"
          :key="c.change"
          class="space-y-2"
          data-test="s-corp-change"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="min-w-0 flex-1 break-words">{{ words(c) }}</span>
            <Button
              v-if="owner && c.withdrawable && withdrawing !== c.change"
              variant="outline"
              size="sm"
              data-test="s-corp-withdraw"
              @click="askWithdraw(c.change)"
              >{{ t('sCorp.changes.withdraw') }}</Button
            >
          </div>
          <div
            v-if="owner && withdrawing === c.change"
            class="space-y-2 border-l-2 border-border pl-3"
            data-test="s-corp-withdraw-form"
          >
            <p class="text-sm">{{ t('sCorp.changes.withdrawWhat') }}</p>
            <Label for="s-corp-withdraw-reason">{{
              t('companies.act.reason')
            }}</Label>
            <Textarea
              id="s-corp-withdraw-reason"
              v-model="wReason"
              rows="2"
              maxlength="2000"
              :aria-invalid="wTried && !wReason.trim()"
              data-test="s-corp-withdraw-reason"
            />
            <FieldError
              v-if="wTried && !wReason.trim()"
              field="sCorpWithdrawReason"
              >{{ t('decide.needReason') }}</FieldError
            >
            <Alert
              v-if="wError"
              id="s-corp-withdraw-error"
              tone="error"
              tabindex="-1"
              data-test="s-corp-withdraw-error"
              >{{ wError }}</Alert
            >
            <div class="flex flex-wrap gap-2">
              <Button
                :loading="sending"
                data-test="s-corp-withdraw-send"
                @click="withdraw"
                >{{ t('sCorp.changes.withdrawSend') }}</Button
              >
              <Button
                variant="outline"
                data-test="s-corp-withdraw-cancel"
                @click="withdrawing = null"
                >{{ t('sCorp.changes.keep') }}</Button
              >
            </div>
          </div>
        </li>
      </ul>
      <HelpText>{{ t('sCorp.changes.help') }}</HelpText>
    </section>

    <p
      v-if="notice && noticeAt === 'withdraw'"
      id="s-corp-notice"
      class="font-medium"
      role="status"
      tabindex="-1"
      data-test="s-corp-notice"
    >
      {{ notice }}
    </p>

    <!-- Record an issue or a transfer (the owner), behind its button. -->
    <section
      v-if="owner && part === 'register'"
      class="space-y-3 border-t border-border pt-3"
      data-test="s-corp-record-part"
    >
      <Button
        v-if="open !== 'record'"
        id="s-corp-open-record"
        variant="outline"
        data-test="s-corp-open-record"
        @click="openForm('record')"
        >{{ t('sCorp.record.open') }}</Button
      >
      <p
        v-if="notice && noticeAt === 'record'"
        id="s-corp-notice"
        class="font-medium"
        role="status"
        tabindex="-1"
        data-test="s-corp-notice"
      >
        {{ notice }}
      </p>
      <form
        v-if="open === 'record'"
        class="space-y-3"
        novalidate
        data-test="s-corp-record"
        @submit.prevent="record"
      >
        <component :is="hTag" class="font-semibold">{{
          t('sCorp.record.title')
        }}</component>
        <fieldset class="space-y-2">
          <legend class="text-sm font-medium mb-1">
            {{ t('sCorp.record.kind') }}
          </legend>
          <label
            v-for="k in KINDS"
            :key="k"
            class="radio flex flex-wrap items-center gap-2 break-words"
          >
            <input
              type="radio"
              class="h-4 w-4"
              name="s-corp-kind"
              :value="k"
              :checked="kind === k"
              autocomplete="off"
              :id="`s-corp-kind-${k}`"
              :data-test="`s-corp-kind-${k}`"
              @change="kind = k"
            />
            <span class="min-w-0 flex-1" data-test="radio-words">{{
              t(`sCorp.record.${k}`)
            }}</span>
          </label>
        </fieldset>
        <datalist id="s-corp-parties">
          <option v-for="p in suggested" :key="p" :value="p" />
        </datalist>
        <div v-if="kind === 'issued'" class="space-y-1 max-w-md">
          <Label for="s-corp-party">{{ t('sCorp.record.party') }}</Label>
          <Input
            id="s-corp-party"
            v-model="party"
            list="s-corp-parties"
            @update:model-value="(v: string) => found.ask(v)"
            autocomplete="off"
            :aria-invalid="tried && issues.party"
            aria-describedby="s-corp-party-help"
            data-test="s-corp-party"
          />
          <FieldError v-if="tried && issues.party" field="sCorpParty">{{
            t('sCorp.record.partyMissing')
          }}</FieldError>
        </div>
        <template v-else>
          <div class="space-y-1 max-w-md">
            <Label for="s-corp-from">{{ t('sCorp.record.from') }}</Label>
            <Input
              id="s-corp-from"
              v-model="from"
              list="s-corp-parties"
              @update:model-value="(v: string) => found.ask(v)"
              autocomplete="off"
              :aria-invalid="tried && issues.from"
              aria-describedby="s-corp-party-help"
              data-test="s-corp-from"
            />
            <FieldError v-if="tried && issues.from" field="sCorpFrom">{{
              t('sCorp.record.partyMissing')
            }}</FieldError>
          </div>
          <div class="space-y-1 max-w-md">
            <Label for="s-corp-to">{{ t('sCorp.record.to') }}</Label>
            <Input
              id="s-corp-to"
              v-model="to"
              list="s-corp-parties"
              @update:model-value="(v: string) => found.ask(v)"
              autocomplete="off"
              :aria-invalid="tried && issues.to"
              aria-describedby="s-corp-party-help"
              data-test="s-corp-to"
            />
            <FieldError v-if="tried && issues.to" field="sCorpTo">{{
              t(
                to.trim()
                  ? 'sCorp.record.sameParty'
                  : 'sCorp.record.partyMissing'
              )
            }}</FieldError>
          </div>
        </template>
        <HelpText id="s-corp-party-help" data-test="s-corp-party-help">{{
          t('sCorp.record.partyHelp')
        }}</HelpText>
        <div class="space-y-1 max-w-xs">
          <Label for="s-corp-shares">{{ t('sCorp.record.shares') }}</Label>
          <Input
            id="s-corp-shares"
            v-model="shares"
            inputmode="numeric"
            autocomplete="off"
            :aria-invalid="tried && issues.shares"
            data-test="s-corp-shares"
          />
          <FieldError v-if="tried && issues.shares" field="sCorpShares">{{
            t('sCorp.record.sharesBad')
          }}</FieldError>
        </div>
        <div class="space-y-1 max-w-xs">
          <Label for="s-corp-date">{{
            t(
              kind === 'issued'
                ? 'sCorp.record.dateIssue'
                : 'sCorp.record.dateSale'
            )
          }}</Label>
          <DateField
            id="s-corp-date"
            v-model="date"
            :error="tried && issues.date ? t('sCorp.record.dateMissing') : null"
            data-test="s-corp-date"
          />
          <HelpText
            v-if="kind === 'transferred' && date"
            data-test="s-corp-counts"
            >{{
              t('sCorp.record.counts', {
                date: day(date),
                counts: day(dayAfter(date)),
              })
            }}</HelpText
          >
        </div>
        <div class="space-y-1">
          <Label for="s-corp-reason">{{ t('companies.act.reason') }}</Label>
          <Textarea
            id="s-corp-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="tried && issues.reason"
            data-test="s-corp-reason"
          />
          <FieldError v-if="tried && issues.reason" field="sCorpReason">{{
            t('decide.needReason')
          }}</FieldError>
        </div>
        <Alert
          v-if="error"
          id="s-corp-record-error"
          tone="error"
          tabindex="-1"
          data-test="s-corp-record-error"
          >{{ error }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="sending"
            data-test="s-corp-record-save"
            >{{ t('sCorp.record.save') }}</Button
          >
          <Button
            type="button"
            variant="outline"
            data-test="s-corp-record-cancel"
            @click="closeForm('record')"
            >{{ t('sCorp.form.cancel') }}</Button
          >
        </div>
      </form>
    </section>

    <!-- The opening AAA: Settings' row, whose heading names it (set5). -->
    <section v-if="part === 'aaa'" class="space-y-2" data-test="s-corp-aaa">
      <p class="text-sm text-text-muted">{{ t('sCorp.aaa.what') }}</p>
      <ul v-if="aaaListed.length" class="space-y-1">
        <li
          v-for="f in aaaListed"
          :key="f.fiscalYearStart"
          data-test="s-corp-aaa-stated"
        >
          {{
            t('sCorp.aaa.stated', {
              date: day(f.fiscalYearStart),
              amount: amt(f.amount),
            })
          }}
        </li>
      </ul>
      <p v-else-if="!inRow" data-test="s-corp-aaa-none">
        {{ t('sCorp.aaa.none') }}
      </p>
      <Button
        v-if="owner && open !== 'aaa'"
        id="s-corp-open-aaa"
        variant="outline"
        data-test="s-corp-open-aaa"
        @click="openForm('aaa')"
        >{{ t('sCorp.aaa.open') }}</Button
      >
      <p
        v-if="notice && noticeAt === 'aaa'"
        id="s-corp-notice"
        class="font-medium"
        role="status"
        tabindex="-1"
        data-test="s-corp-notice"
      >
        {{ notice }}
      </p>
      <form
        v-if="owner && open === 'aaa'"
        class="space-y-3"
        novalidate
        data-test="s-corp-aaa-form"
        @submit.prevent="stateAAA"
      >
        <div class="space-y-1 max-w-xs">
          <Label for="s-corp-aaa-year">{{ t('sCorp.aaa.year') }}</Label>
          <Input
            id="s-corp-aaa-year"
            v-model="aaaYear"
            inputmode="numeric"
            maxlength="4"
            autocomplete="off"
            :aria-invalid="aaaTried && aaaIssues.year"
            data-test="s-corp-aaa-year"
          />
          <FieldError v-if="aaaTried && aaaIssues.year" field="sCorpAAAYear">{{
            t('sCorp.aaa.yearBad')
          }}</FieldError>
        </div>
        <div class="space-y-1 max-w-xs">
          <Label for="s-corp-aaa-amount">{{ t('sCorp.aaa.amount') }}</Label>
          <Input
            id="s-corp-aaa-amount"
            v-model="aaaAmount"
            inputmode="decimal"
            autocomplete="off"
            :aria-describedby="showFirst ? 's-corp-aaa-first' : undefined"
            :aria-invalid="aaaTried && aaaIssues.amount"
            data-test="s-corp-aaa-amount"
          />
          <HelpText
            v-if="showFirst"
            id="s-corp-aaa-first"
            data-test="s-corp-aaa-first"
            >{{
              t('sCorp.aaa.first', { year: aaaYear.trim() || firstYear })
            }}</HelpText
          >
          <FieldError
            v-if="aaaTried && aaaIssues.amount"
            field="sCorpAAAAmount"
            >{{ t('sCorp.aaa.amountBad') }}</FieldError
          >
        </div>
        <div class="space-y-1">
          <Label for="s-corp-aaa-reason">{{ t('companies.act.reason') }}</Label>
          <Textarea
            id="s-corp-aaa-reason"
            v-model="aaaReason"
            rows="2"
            maxlength="2000"
            :aria-invalid="aaaTried && aaaIssues.reason"
            data-test="s-corp-aaa-reason"
          />
          <FieldError
            v-if="aaaTried && aaaIssues.reason"
            field="sCorpAAAReason"
            >{{ t('decide.needReason') }}</FieldError
          >
        </div>
        <Alert
          v-if="aaaError"
          id="s-corp-aaa-error"
          tone="error"
          tabindex="-1"
          data-test="s-corp-aaa-error"
          >{{ aaaError }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="sending"
            data-test="s-corp-aaa-save"
            >{{ t('sCorp.aaa.save') }}</Button
          >
          <Button
            type="button"
            variant="outline"
            data-test="s-corp-aaa-cancel"
            @click="closeForm('aaa')"
            >{{ t('sCorp.form.cancel') }}</Button
          >
        </div>
      </form>
    </section>

    <!-- Payroll codes (set5: with the register, on its page). -->
    <section
      v-if="part === 'register'"
      id="s-corp-codes"
      class="space-y-2 border-t border-border pt-3"
      tabindex="-1"
      data-test="s-corp-codes"
    >
      <component :is="hTag" id="s-corp-codes-title" class="font-semibold">
        {{ t('sCorp.codes.title') }}
      </component>
      <p class="text-sm text-text-muted">{{ t('sCorp.codes.what') }}</p>
      <ul v-if="statedCodes.length" class="space-y-1">
        <li
          v-for="f in statedCodes"
          :key="f.party"
          data-test="s-corp-code-stated"
        >
          {{ t('sCorp.codes.stated', { party: f.party, code: f.payrollCode }) }}
        </li>
      </ul>
      <p v-else data-test="s-corp-codes-none">{{ t('sCorp.codes.none') }}</p>
      <Button
        v-if="owner && open !== 'code'"
        id="s-corp-open-code"
        variant="outline"
        data-test="s-corp-open-code"
        @click="openForm('code')"
        >{{ t('sCorp.codes.open') }}</Button
      >
      <p
        v-if="notice && noticeAt === 'code'"
        id="s-corp-notice"
        class="font-medium"
        role="status"
        tabindex="-1"
        data-test="s-corp-notice"
      >
        {{ notice }}
      </p>
      <form
        v-if="owner && open === 'code'"
        class="space-y-3"
        novalidate
        data-test="s-corp-code-form"
        @submit.prevent="stateCode"
      >
        <div class="space-y-1 max-w-md">
          <Label for="s-corp-code-party">{{ t('sCorp.codes.party') }}</Label>
          <Input
            id="s-corp-code-party"
            v-model="codeParty"
            list="s-corp-parties"
            @update:model-value="(v: string) => found.ask(v)"
            autocomplete="off"
            :aria-invalid="codeTried && codeIssues.party"
            data-test="s-corp-code-party"
          />
          <FieldError
            v-if="codeTried && codeIssues.party"
            field="sCorpCodeParty"
            >{{ t('sCorp.record.partyMissing') }}</FieldError
          >
        </div>
        <div class="space-y-1 max-w-xs">
          <Label for="s-corp-code-code">{{ t('sCorp.codes.code') }}</Label>
          <Input
            id="s-corp-code-code"
            v-model="code"
            maxlength="40"
            autocomplete="off"
            aria-describedby="s-corp-code-help"
            :aria-invalid="codeTried && codeIssues.code"
            data-test="s-corp-code-code"
          />
          <HelpText id="s-corp-code-help">{{ t('sCorp.codes.help') }}</HelpText>
          <FieldError v-if="codeTried && codeIssues.code" field="sCorpCode">{{
            t('sCorp.codes.codeBad')
          }}</FieldError>
        </div>
        <div class="space-y-1">
          <Label for="s-corp-code-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="s-corp-code-reason"
            v-model="codeReason"
            rows="2"
            maxlength="2000"
            :aria-invalid="codeTried && codeIssues.reason"
            data-test="s-corp-code-reason"
          />
          <FieldError
            v-if="codeTried && codeIssues.reason"
            field="sCorpCodeReason"
            >{{ t('decide.needReason') }}</FieldError
          >
        </div>
        <Alert
          v-if="codeError"
          id="s-corp-code-error"
          tone="error"
          tabindex="-1"
          data-test="s-corp-code-error"
          >{{ codeError }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="sending"
            data-test="s-corp-code-save"
            >{{ t('sCorp.codes.save') }}</Button
          >
          <Button
            type="button"
            variant="outline"
            data-test="s-corp-code-cancel"
            @click="closeForm('code')"
            >{{ t('sCorp.form.cancel') }}</Button
          >
        </div>
      </form>
    </section>

    <p
      v-if="!owner && part === 'register'"
      class="text-sm"
      data-test="s-corp-owner-only"
    >
      {{ t('sCorp.ownerOnly') }}
    </p>
  </section>
</template>
