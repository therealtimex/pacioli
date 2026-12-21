<script setup lang="ts">
/**
 * task k113 (issue 113 C7 part 1, plan §2; words-c1 C1-2 with Product/UX's
 * notes): a Vietnamese cooperative's charter card in Settings, as the
 * partners card (issue 100):
 * - the rules in force today (kind, funds, the share paid out by use, how
 *   income from others is paid out, how use is measured, the lowest share
 *   of business with members) and who decided them;
 * - the changes, latest first; the latest can be withdrawn;
 * - the owner records the whole set of rules from a day, prefilled from
 *   the rules in force (POST /api/approvals/settings `cooperativeCharter`,
 *   C1 judges the Law's floors), with a reason, recorded.
 * With `owner` false the card shows no forms.
 *
 * Product/UX PRODUCTUX-1: the one cooperative card in Settings (Q1), with
 * the members on their own page (S2-1): a line with the count and capital
 * contributed links there. Remove puts focus on the next fund's name, or
 * on Add when none follows (Q3).
 */
import { computed, nextTick, ref } from 'vue';
import { useUnsavedEdits } from '../lib/unsavedEdits';
import { RouterLink } from 'vue-router';
// Task ga8 (Product/UX ga8 ask 3 S3-2): the change's date kept whole.
import WholeText from './WholeText.vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import { amt, day, num, today as todayIso } from '../lib/format';
import { coopRefusal } from '../lib/coopRefusal';
import type { CooperativeSettings, CoopCharterView } from '../lib/api';
import {
  COOP_KINDS,
  EXTERNAL_BASES,
  USE_MEASURES,
  charterForm,
  charterIssues,
  charterOk,
  charterWrite,
  accountParts,
  emptyFund,
  percentShown,
  type CharterForm,
} from '../lib/cooperative';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import Textarea from './ui/Textarea.vue';

const props = defineProps<{
  cooperative: CooperativeSettings;
  owner: boolean;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const inForce = computed(() => props.cooperative.charter.inForce);
const changes = computed(() => props.cooperative.charter.changes);
const pct = (p: string | null) => percentShown(p, num);
const memberCount = computed(
  () => props.cooperative.members.members.length
);

const kindWords = (r: CoopCharterView) => t(`coop.kind.${r.kind}`);
const basisWords = (r: CoopCharterView) =>
  t(`coop.charter.basis.${r.externalBasis}`);
const measureWords = (r: CoopCharterView) =>
  t(`coop.charter.measure.${r.useMeasure}`) +
  (r.useMeasureItemGroup || r.useMeasureAccount
    ? ` (${r.useMeasureItemGroup || r.useMeasureAccount || ''})`
    : '');

/* ---- what the card last did ---- */
const notice = ref('');
async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function said(words: string) {
  notice.value = words;
  emit('saved');
  await focus('coop-charter-notice');
}

/* ---- record the rules ---- */
const open = ref(false);
const form = ref<CharterForm>(charterForm(null, ''));
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
const errorEn = ref(false);
const issues = computed(() => charterIssues(form.value));

async function openForm() {
  form.value = charterForm(inForce.value, todayIso());
  open.value = true;
  notice.value = '';
  await focus('coop-charter-date');
}
async function closeForm() {
  open.value = false;
  tried.value = false;
  error.value = '';
  await focus('coop-charter-open');
}
async function addFund() {
  form.value.funds = [...form.value.funds, emptyFund()];
  await focus(`coop-fund-name-${form.value.funds.length - 1}`);
}
async function removeFund(i: number) {
  form.value.funds = form.value.funds.filter((_, j) => j !== i);
  await focus(
    i < form.value.funds.length
      ? `coop-fund-name-${i}`
      : 'coop-charter-add-fund'
  );
}
function firstBad(): string | null {
  const i = issues.value;
  if (i.date) return 'coop-charter-date';
  for (const [n, f] of i.funds.entries()) {
    if (f.name) return `coop-fund-name-${n}`;
    if (f.members) return `coop-fund-members-${n}`;
    if (f.others) return `coop-fund-others-${n}`;
  }
  if (i.useShare) return 'coop-charter-use-share';
  if (i.minInternal) return 'coop-charter-min';
  if (!reason.value.trim()) return 'coop-charter-reason';
  return null;
}
async function record() {
  tried.value = true;
  error.value = '';
  notice.value = '';
  const bad = firstBad();
  if (bad || !charterOk(issues.value)) return focus(bad ?? 'coop-charter-date');
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      cooperativeCharter: charterWrite(form.value),
      ...ownerAct(session.name, reason.value),
    });
    const r = out.cooperativeCharterRequest;
    tried.value = false;
    reason.value = '';
    open.value = false;
    await said(
      r?.changed ?? out.changed
        ? t('coop.charter.saved', {
            date: day(form.value.date),
            id: r?.actionId ?? out.actionId ?? '',
          })
        : t('settings.unchanged')
    );
  } catch (err) {
    // task g113 (k113 FU 2): a business rule in the page's language.
    const r = coopRefusal(err, t, { day, num });
    errorEn.value = !!r?.en;
    error.value = r?.text ?? handleError(err);
    await focus('coop-charter-error');
  } finally {
    sending.value = false;
  }
}

/* ---- withdraw the latest change ---- */
const withdrawing = ref<string | null>(null);
// Issue 247: an open form or withdrawal holds something not saved yet
// (Settings asks before Reload to update; Go back focuses it).
useUnsavedEdits({
  dirty: () => open.value || withdrawing.value !== null,
  focus: () =>
    void focus(open.value ? 'coop-charter-date' : 'coop-charter-withdraw-reason'),
});
const wReason = ref('');
const wTried = ref(false);
const wError = ref('');
const wErrorEn = ref(false);
async function askWithdraw(change: string) {
  withdrawing.value = change;
  wReason.value = '';
  wTried.value = false;
  wError.value = '';
  notice.value = '';
  await focus('coop-charter-withdraw-reason');
}
async function withdraw() {
  const c = changes.value.find((x) => x.change === withdrawing.value);
  if (!c) return;
  wTried.value = true;
  wError.value = '';
  if (!wReason.value.trim()) return focus('coop-charter-withdraw-reason');
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      withdrawCooperativeCharter: { change: c.change },
      ...ownerAct(session.name, wReason.value),
    });
    const r = out.withdrawCooperativeCharterRequest;
    withdrawing.value = null;
    await said(
      r?.changed ?? out.changed
        ? t('coop.charter.withdrawn', {
            date: day(c.effectiveFrom),
            id: r?.actionId ?? out.actionId ?? '',
          })
        : t('settings.unchanged')
    );
  } catch (err) {
    // task g113 (k113 FU 2): a business rule in the page's language.
    const r = coopRefusal(err, t, { day, num });
    wErrorEn.value = !!r?.en;
    wError.value = r?.text ?? handleError(err);
    await focus('coop-charter-withdraw-error');
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <section class="space-y-5" data-test="coop-charter">
    <!-- Product/UX S2-1: the members are on their own page. -->
    <p class="text-sm" data-test="coop-charter-members">
      <RouterLink
        to="/members"
        class="link tnum"
        data-test="coop-charter-members-link"
        >{{
          memberCount
            ? t('coop.card.members', {
                count: num(memberCount),
                amount: amt(cooperative.members.capitalContributed ?? '0'),
              })
            : t('coop.card.noMembers')
        }}</RouterLink
      >
    </p>
    <h4 id="coop-charter-heading" class="font-semibold" tabindex="-1">
      {{ t('coop.charter.title') }}
    </h4>
    <p class="text-sm text-text-muted">{{ t('coop.charter.what') }}</p>

    <!-- The rules in force today. -->
    <section v-if="inForce" class="space-y-3" data-test="coop-charter-in-force">
      <p class="font-medium">
        {{
          t('coop.charter.inForce', {
            date: day(inForce.effectiveFrom),
            kind: kindWords(inForce),
          })
        }}
      </p>
      <div v-if="inForce.funds.length" class="space-y-1">
        <h4 class="font-semibold">{{ t('coop.charter.funds') }}</h4>
        <div class="hidden sm:block overflow-x-auto">
          <!-- task set3 P3b (G3 S10e item 2): as wide as its columns. -->
          <table class="w-auto text-sm" data-test="coop-charter-funds">
            <thead>
              <tr class="text-left">
                <th scope="col" class="py-1 pr-3">
                  {{ t('coop.charter.fundName') }}
                </th>
                <th scope="col" class="py-1 pr-3 text-right">
                  {{ t('coop.charter.fromMembers') }}
                </th>
                <th scope="col" class="py-1 pr-3 text-right">
                  {{ t('coop.charter.fromOthers') }}
                </th>
                <th scope="col" class="py-1 pr-3">
                  {{ t('coop.charter.indivisible') }}
                </th>
                <th scope="col" class="py-1">
                  {{ t('coop.charter.account') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="f in inForce.funds"
                :key="f.name"
                class="border-t border-border"
                data-test="coop-charter-fund"
              >
                <td class="py-1 pr-3 wrap-anywhere fund-name">{{ f.name }}</td>
                <td class="py-1 pr-3 text-right tnum">
                  {{ pct(f.fromMembersPercent) }}
                </td>
                <td class="py-1 pr-3 text-right tnum">
                  {{ pct(f.fromOthersPercent) }}
                </td>
                <td class="py-1 pr-3">
                  {{
                    f.indivisible ? t('coop.charter.yes') : t('coop.charter.no')
                  }}
                </td>
                <td
                  class="py-1 break-normal"
                  data-test="coop-charter-fund-account"
                >
                  <span class="mono text-xs">{{
                    accountParts(f.account).code
                  }}</span>
                  {{ accountParts(f.account).name }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="sm:hidden space-y-2" data-test="coop-charter-funds-cards">
          <li
            v-for="f in inForce.funds"
            :key="f.name"
            class="border-t border-border pt-2"
          >
            <p class="font-medium break-words">{{ f.name }}</p>
            <dl class="grid grid-cols-2 gap-x-3 text-sm">
              <dt class="text-text-muted">
                {{ t('coop.charter.fromMembers') }}
              </dt>
              <dd class="text-right tnum">{{ pct(f.fromMembersPercent) }}</dd>
              <dt class="text-text-muted">
                {{ t('coop.charter.fromOthers') }}
              </dt>
              <dd class="text-right tnum">{{ pct(f.fromOthersPercent) }}</dd>
              <dt class="text-text-muted">
                {{ t('coop.charter.indivisible') }}
              </dt>
              <dd class="text-right">
                {{
                  f.indivisible ? t('coop.charter.yes') : t('coop.charter.no')
                }}
              </dd>
              <dt class="text-text-muted">{{ t('coop.charter.account') }}</dt>
              <dd class="text-right break-normal">
                <span class="mono text-xs">{{
                  accountParts(f.account).code
                }}</span>
                {{ accountParts(f.account).name }}
              </dd>
            </dl>
          </li>
        </ul>
      </div>
      <p v-else class="text-sm">{{ t('coop.charter.noFunds') }}</p>
      <dl
        class="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2"
        data-test="coop-charter-rules"
      >
        <div>
          <dt class="text-text-muted">{{ t('coop.charter.useShare') }}</dt>
          <dd class="tnum">{{ pct(inForce.useSharePercent) }}</dd>
        </div>
        <div>
          <dt class="text-text-muted">{{ t('coop.charter.externalBasis') }}</dt>
          <dd>{{ basisWords(inForce) }}</dd>
        </div>
        <div>
          <dt class="text-text-muted">{{ t('coop.charter.useMeasure') }}</dt>
          <dd>{{ measureWords(inForce) }}</dd>
        </div>
        <div>
          <dt class="text-text-muted">{{ t('coop.charter.minInternal') }}</dt>
          <dd class="tnum">
            {{
              inForce.minInternalPercent
                ? pct(inForce.minInternalPercent)
                : t('coop.charter.minNone')
            }}
          </dd>
        </div>
      </dl>
      <p class="text-xs text-text-muted break-words">
        {{ t('coop.charter.decidedBy', { who: inForce.decidedBy }) }}
      </p>
    </section>
    <p v-else data-test="coop-charter-none">{{ t('coop.charter.none') }}</p>

    <!-- The changes, latest first. -->
    <section
      v-if="changes.length"
      class="space-y-2"
      data-test="coop-charter-changes"
    >
      <h4 class="font-semibold">{{ t('coop.charter.changes') }}</h4>
      <ul class="space-y-2">
        <li
          v-for="c in changes"
          :key="c.change"
          class="space-y-2"
          data-test="coop-charter-change"
          :data-change="c.change"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="min-w-0 flex-1 break-words">
              <span class="font-medium"
                ><WholeText
                  :text="
                    t('coop.charter.changeFrom', {
                      date: day(c.effectiveFrom),
                    })
                  "
              /></span>
              ·
              {{ kindWords(c.rules) }} · {{ t('coop.charter.useShare') }}
              {{ pct(c.rules.useSharePercent) }}
              ·
              {{ t('coop.charter.decidedBy', { who: c.rules.decidedBy }) }}
            </span>
            <Button
              v-if="owner && c.withdrawable && withdrawing !== c.change"
              variant="outline"
              size="sm"
              data-test="coop-charter-withdraw"
              @click="askWithdraw(c.change)"
              >{{ t('coop.charter.withdraw') }}</Button
            >
          </div>
          <div
            v-if="owner && withdrawing === c.change"
            class="space-y-2 border-l-2 border-border pl-3"
            data-test="coop-charter-withdraw-form"
          >
            <p class="text-sm">{{ t('coop.charter.withdrawWhat') }}</p>
            <Label for="coop-charter-withdraw-reason">{{
              t('companies.act.reason')
            }}</Label>
            <Textarea
              id="coop-charter-withdraw-reason"
              v-model="wReason"
              rows="2"
              maxlength="2000"
              :aria-invalid="wTried && !wReason.trim()"
              data-test="coop-charter-withdraw-reason"
            />
            <FieldError
              v-if="wTried && !wReason.trim()"
              field="coopCharterWithdrawReason"
              >{{ t('decide.needReason') }}</FieldError
            >
            <Alert
              v-if="wError"
              id="coop-charter-withdraw-error"
              tone="error"
              tabindex="-1"
              :lang="wErrorEn ? 'en' : undefined"
              >{{ wError }}</Alert
            >
            <div class="flex flex-wrap gap-2">
              <Button
                :loading="sending"
                data-test="coop-charter-withdraw-send"
                @click="withdraw"
                >{{ t('coop.withdrawSend') }}</Button
              >
              <Button variant="outline" @click="withdrawing = null">{{
                t('coop.keep')
              }}</Button>
            </div>
          </div>
        </li>
      </ul>
    </section>

    <Alert
      v-if="notice"
      id="coop-charter-notice"
      tone="ok"
      tabindex="-1"
      data-test="coop-charter-notice"
      >{{ notice }}</Alert
    >

    <!-- Record the rules (the owner), behind its button. -->
    <section
      v-if="owner"
      class="space-y-3 border-t border-border pt-3"
      data-test="coop-charter-record-part"
    >
      <Button
        v-if="!open"
        id="coop-charter-open"
        variant="outline"
        data-test="coop-charter-open"
        @click="openForm"
        >{{
          t(inForce ? 'coop.charter.recordChange' : 'coop.charter.record')
        }}</Button
      >
      <form
        v-if="open"
        class="space-y-3"
        novalidate
        aria-labelledby="coop-charter-form-title"
        data-test="coop-charter-form"
        @submit.prevent="record"
      >
        <h4 id="coop-charter-form-title" class="font-semibold">
          {{ t(inForce ? 'coop.charter.recordChange' : 'coop.charter.record') }}
        </h4>
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <Label for="coop-charter-date">{{ t('coop.charter.from') }}</Label>
            <DateField
              id="coop-charter-date"
              v-model="form.date"
              :error="
                tried && issues.date ? t('coop.charter.dateMissing') : null
              "
              data-test="coop-charter-date"
            />
            <HelpText>{{ t('coop.charter.fromHelp') }}</HelpText>
          </div>
          <div class="space-y-1">
            <Label for="coop-charter-kind">{{ t('coop.charter.kind') }}</Label>
            <Select
              id="coop-charter-kind"
              v-model="form.kind"
              data-test="coop-charter-kind"
            >
              <option v-for="k in COOP_KINDS" :key="k" :value="k">
                {{ t(`coop.kind.${k}`) }}
              </option>
            </Select>
          </div>
        </div>

        <fieldset class="space-y-2">
          <legend class="font-semibold">{{ t('coop.charter.funds') }}</legend>
          <ul class="space-y-3">
            <li
              v-for="(f, i) in form.funds"
              :key="i"
              class="grid gap-2 sm:grid-cols-2 border-l-2 border-border pl-3"
              data-test="coop-charter-form-fund"
            >
              <div class="space-y-1 sm:col-span-2 max-w-md">
                <Label :for="`coop-fund-name-${i}`">{{
                  t('coop.charter.fundName')
                }}</Label>
                <Input
                  :id="`coop-fund-name-${i}`"
                  v-model="f.name"
                  maxlength="120"
                  autocomplete="off"
                  :aria-invalid="tried && !!issues.funds[i]?.name"
                  data-test="coop-fund-name"
                />
                <FieldError
                  v-if="tried && issues.funds[i]?.name"
                  :field="`coopFundName${i}`"
                  >{{
                    issues.funds[i].name === 'twice'
                      ? t('coop.charter.fundTwice', { name: f.name.trim() })
                      : t('coop.charter.fundMissing')
                  }}</FieldError
                >
              </div>
              <div class="space-y-1">
                <Label :for="`coop-fund-members-${i}`">{{
                  t('coop.charter.fromMembers')
                }}</Label>
                <Input
                  :id="`coop-fund-members-${i}`"
                  v-model="f.fromMembers"
                  inputmode="decimal"
                  autocomplete="off"
                  :aria-invalid="tried && !!issues.funds[i]?.members"
                  data-test="coop-fund-members"
                />
                <FieldError
                  v-if="tried && issues.funds[i]?.members"
                  :field="`coopFundMembers${i}`"
                  >{{ t('coop.charter.percentBad') }}</FieldError
                >
              </div>
              <div class="space-y-1">
                <Label :for="`coop-fund-others-${i}`">{{
                  t('coop.charter.fromOthers')
                }}</Label>
                <Input
                  :id="`coop-fund-others-${i}`"
                  v-model="f.fromOthers"
                  inputmode="decimal"
                  autocomplete="off"
                  :aria-invalid="tried && !!issues.funds[i]?.others"
                  data-test="coop-fund-others"
                />
                <FieldError
                  v-if="tried && issues.funds[i]?.others"
                  :field="`coopFundOthers${i}`"
                  >{{ t('coop.charter.percentBad') }}</FieldError
                >
              </div>
              <!-- Product/UX k113 v2 S4: the help under the label, so pl's
                   "Niepodzielny" keeps its line. -->
              <div class="flex flex-wrap items-center gap-x-2 sm:col-span-2">
                <input
                  :id="`coop-fund-indivisible-${i}`"
                  v-model="f.indivisible"
                  type="checkbox"
                  class="h-4 w-4"
                  :aria-describedby="`coop-fund-indivisible-help-${i}`"
                  data-test="coop-fund-indivisible"
                />
                <Label :for="`coop-fund-indivisible-${i}`">{{
                  t('coop.charter.indivisible')
                }}</Label>
                <HelpText
                  :id="`coop-fund-indivisible-help-${i}`"
                  class="basis-full"
                  >{{ t('coop.charter.indivisibleHelp') }}</HelpText
                >
              </div>
              <div class="sm:col-span-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  :aria-label="
                    t('coop.charter.removeFundOne', {
                      name: f.name.trim() || String(i + 1),
                    })
                  "
                  data-test="coop-fund-remove"
                  @click="removeFund(i)"
                  >{{ t('coop.charter.removeFund') }}</Button
                >
              </div>
            </li>
          </ul>
          <Button
            id="coop-charter-add-fund"
            type="button"
            variant="outline"
            size="sm"
            data-test="coop-charter-add-fund"
            @click="addFund"
            >{{ t('coop.charter.addFund') }}</Button
          >
        </fieldset>

        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <Label for="coop-charter-use-share">{{
              t('coop.charter.useShare')
            }}</Label>
            <Input
              id="coop-charter-use-share"
              v-model="form.useShare"
              inputmode="decimal"
              autocomplete="off"
              :aria-invalid="tried && issues.useShare"
              aria-describedby="coop-charter-use-share-help"
              data-test="coop-charter-use-share"
            />
            <FieldError v-if="tried && issues.useShare" field="coopUseShare">{{
              t('coop.charter.percentBad')
            }}</FieldError>
            <HelpText id="coop-charter-use-share-help">{{
              t('coop.charter.useShareHelp')
            }}</HelpText>
          </div>
          <div class="space-y-1">
            <Label for="coop-charter-basis">{{
              t('coop.charter.externalBasis')
            }}</Label>
            <Select
              id="coop-charter-basis"
              v-model="form.externalBasis"
              data-test="coop-charter-basis"
            >
              <option v-for="b in EXTERNAL_BASES" :key="b" :value="b">
                {{ t(`coop.charter.basis.${b}`) }}
              </option>
            </Select>
          </div>
          <div class="space-y-1">
            <Label for="coop-charter-measure">{{
              t('coop.charter.useMeasure')
            }}</Label>
            <Select
              id="coop-charter-measure"
              v-model="form.useMeasure"
              data-test="coop-charter-measure"
            >
              <option v-for="m in USE_MEASURES" :key="m" :value="m">
                {{ t(`coop.charter.measure.${m}`) }}
              </option>
            </Select>
          </div>
          <div class="space-y-1">
            <Label for="coop-charter-min">{{
              t('coop.charter.minInternal')
            }}</Label>
            <Input
              id="coop-charter-min"
              v-model="form.minInternal"
              inputmode="decimal"
              autocomplete="off"
              :aria-invalid="tried && issues.minInternal"
              aria-describedby="coop-charter-min-help"
              data-test="coop-charter-min"
            />
            <FieldError v-if="tried && issues.minInternal" field="coopMin">{{
              t('coop.charter.percentBad')
            }}</FieldError>
            <HelpText id="coop-charter-min-help">{{
              t('coop.charter.minInternalHelp')
            }}</HelpText>
          </div>
        </div>

        <div class="space-y-1">
          <Label for="coop-charter-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="coop-charter-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="tried && !reason.trim()"
            data-test="coop-charter-reason"
          />
          <FieldError
            v-if="tried && !reason.trim()"
            field="coopCharterReason"
            >{{ t('decide.needReason') }}</FieldError
          >
        </div>
        <Alert
          v-if="error"
          id="coop-charter-error"
          tone="error"
          tabindex="-1"
          :lang="errorEn ? 'en' : undefined"
          data-test="coop-charter-error"
          >{{ error }}</Alert
        >
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="sending"
            data-test="coop-charter-save"
            >{{ t('coop.charter.save') }}</Button
          >
          <Button type="button" variant="outline" @click="closeForm">{{
            t('sCorp.form.cancel')
          }}</Button>
        </div>
      </form>
    </section>
  </section>
</template>

<style scoped>
/* Issue 77 (task vn11): a long word breaks rather than widening the table, and
   the column keeps room for ordinary names. */
.fund-name {
  min-width: 9rem;
}
</style>
