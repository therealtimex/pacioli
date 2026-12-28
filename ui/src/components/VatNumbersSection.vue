<script setup lang="ts">
/**
 * Issue 419: on the VAT return's page of a company whose chart has no account
 * with the number 33311 or 1331 (a file from Frappe Books). The owner says
 * which account is the one for VAT, then which return was filed last, and sees
 * all that changes before the one yes. Taken back the same way.
 */
import { computed, nextTick, onMounted, reactive, ref, shallowRef } from 'vue';
import { periodName } from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { focusTarget } from '../lib/fctChoices';
import { amt, day, today } from '../lib/format';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { dongOf, type VatFiledBody, type VatFiledPage } from '../lib/vatFiled';
import {
  accountsFor,
  bothSides,
  missingNumbers,
  monthsOf,
  DONE_MEANWHILE,
  NUMBERS_REFUSED,
  periodsBefore,
  type VatAccountLook,
  type VatNumber,
  type VatNumbersBody,
  type VatNumbersPage,
  type VatNumbersPreview,
} from '../lib/vatNumbers';
import type { Declares } from '../lib/vatReturn';
import VatFiledForm from './VatFiledForm.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import VatNumbersCompare from './VatNumbersCompare.vue';
import Notice from './ui/Notice.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  owner: boolean;
  /** Reads the return again, keeping what's shown. */
  reload: () => Promise<unknown>;
}>();

type Step = 'accounts' | 'last' | 'form' | 'check';
const LAST = ['filed', 'none', 'unknown'] as const;

const page = shallowRef<VatNumbersPage | null>(null);
const step = ref<Step | null>(null);
const chosen = reactive<Record<VatNumber, string>>({ '33311': '', '1331': '' });
const last = ref<(typeof LAST)[number] | ''>('');
const declares = ref<Declares>('monthly');
const period = ref('');
const form = shallowRef<VatFiledPage | null>(null);
const body = shallowRef<VatNumbersBody | null>(null);
const preview = shallowRef<VatNumbersPreview | null>(null);
const tried = ref(false);
const busy = ref(false);
const error = ref('');
const saved = ref('');
const headEl = shallowRef<HTMLElement | null>(null);
const statusEl = shallowRef<HTMLElement | null>(null);

const money = (v: string | bigint) => `${amt(String(v), 'VND')} đồng`;
const name = (p: string) => periodName(p, session.lang, t);

const missing = computed(() => (page.value ? missingNumbers(page.value) : []));
const both = computed(() => (page.value ? bothSides(page.value) : []));
const options = (n: VatNumber) => (page.value ? accountsFor(page.value, n) : []);
const canChoose = computed(() => missing.value.some((n) => options(n.number).length));
const numbers = computed(() =>
  missing.value
    .filter((n) => chosen[n.number])
    .map((n) => ({ number: n.number, account: chosen[n.number] }))
);
const lookOf = (account: string): VatAccountLook | undefined =>
  page.value?.accounts.find((a) => a.account === account);
/** Each number with an account to choose needs one: one alone gives no return. */
const unchosen = (n: VatNumber) => !!options(n).length && !chosen[n];
/** What couldn't be done now, in the page's words where it has them. */
function said(err: unknown): string {
  const d = (err as { details?: Record<string, unknown> }).details ?? {};
  const reason = typeof d.reason === 'string' ? d.reason : '';
  if (!NUMBERS_REFUSED.includes(reason)) return handleError(err);
  const words = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
  if (DONE_MEANWHILE.includes(reason)) return t('vatNumbers.refused.meanwhile');
  return t(`vatNumbers.refused.${reason}`, {
    account: words('account'),
    number: words('number'),
    holder: words('holder'),
    document: words('document'),
    template: words('template'),
    period: d.period ? name(words('period')) : '',
  });
}

async function load() {
  if (!props.owner) return;
  try {
    const out = await api.vatNumbers(token());
    page.value = out.settings.vatNumbers ?? null;
    for (const n of page.value?.numbers ?? [])
      chosen[n.number] = n.proposed ?? '';
  } catch (err) {
    error.value = handleError(err);
  }
}
onMounted(load);

const periods = computed(() => {
  const ended = periodsBefore(today(), declares.value, declares.value === 'monthly' ? 24 : 8);
  // The first return can be this period's, which isn't over.
  const now = today();
  const current =
    declares.value === 'monthly'
      ? now.slice(0, 7)
      : `${now.slice(0, 4)}-Q${Math.ceil(Number(now.slice(5, 7)) / 3)}`;
  return last.value === 'none' ? [current, ...ended] : ended;
});

async function to(next: Step | null) {
  step.value = next;
  tried.value = false;
  error.value = '';
  await nextTick();
  focusTarget(headEl.value);
}
/** One question to the server at a time; what it refuses is said here. */
async function asking(what: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await what();
  } catch (err) {
    error.value = said(err);
  } finally {
    busy.value = false;
  }
}
function start() {
  saved.value = '';
  void to('accounts');
}
function chooseAccounts() {
  tried.value = true;
  if (missing.value.some((n) => unchosen(n.number)) || !numbers.value.length)
    return;
  void to('last');
}
/** Shows all that the yes would do. */
const check = (choice: VatNumbersBody) =>
  asking(async () => {
    const out = await api.vatNumbers(token(), choice);
    const its = out.settings.vatNumbersPreview ?? null;
    if (its?.own && choice.lastReturn) {
      // The books changed while it was typed.
      await openForm();
      error.value = t('vatFiled.changed');
      return;
    }
    body.value = choice;
    preview.value = its;
    await to('check');
  });
async function openForm() {
  const out = await api.vatNumbers(token(), {
    numbers: numbers.value,
    lastPeriod: period.value,
  });
  form.value = out.settings.vatNumbersFiled ?? null;
  await to('form');
}
function chooseLast() {
  tried.value = true;
  if (!last.value || (last.value !== 'unknown' && !period.value)) return;
  if (last.value === 'filed') void asking(openForm);
  else
    void check({
      numbers: numbers.value,
      ...(last.value === 'none' ? { firstReturn: period.value } : {}),
    });
}
const formClosed = computed(() => {
  const p = form.value;
  if (p?.overlaps) return t('vatFiled.overlaps', { period: name(p.overlaps) });
  if (p?.notAPeriod) return t('vatFiled.notAPeriod');
  return p && !p.only43 && !p.now ? t('vatFiled.unread') : '';
});
const collected = (lastReturn: VatFiledBody) =>
  check({ numbers: numbers.value, lastReturn });
const back = () => {
  if (body.value?.takeBack || step.value === 'accounts') return to(null);
  return to(step.value === 'last' ? 'accounts' : 'last');
};
const takeBack = () =>
  check({ numbers: page.value!.given, takeBack: true });

const save = () =>
  asking(async () => {
    const choice = body.value!;
    try {
      await api.setApprovalSettings(token(), {
        vatNumbers: { ...choice, state: preview.value!.state },
        ...ownerAct(session.name, t('vatNumbers.reason')),
      });
    } catch (err) {
      const reason = (err as { details?: { reason?: string } }).details?.reason;
      if (reason === 'STATE_CHANGED') {
        const out = await api.vatNumbers(token(), choice);
        preview.value = out.settings.vatNumbersPreview ?? null;
      }
      if (DONE_MEANWHILE.includes(reason ?? '')) {
        step.value = null;
        body.value = null;
        await load();
        await props.reload();
      }
      throw err;
    }
    step.value = null;
    body.value = null;
    last.value = '';
    period.value = '';
    await load();
    await props.reload();
    saved.value = t(choice.takeBack ? 'vatNumbers.takenBack' : 'vatNumbers.saved');
    await nextTick();
    focusTarget(statusEl.value);
  });

const months = computed(() => monthsOf(preview.value?.accounts ?? []));
const forBills = computed(
  () => preview.value?.accounts.find((a) => a.number === '1331')?.account ?? ''
);
const notDeducted = computed(
  () => preview.value?.accounts.flatMap((a) => a.notDeducted) ?? []
);
const notDeductedSum = computed(() =>
  notDeducted.value.reduce((a, b) => a + dongOf(b.vat), 0n)
);
const replaced = computed(
  () => preview.value?.accounts.filter((a) => a.replaces) ?? []
);
const inLiabilities = computed(
  () =>
    preview.value?.accounts.find(
      (a) => a.number === '1331' && a.rootType === 'Liability'
    )?.account ?? null
);
/** The last return, as it goes along with the numbers. */
const lastWords = computed(() => {
  const b = body.value;
  if (!b || b.takeBack) return '';
  if (b.lastReturn)
    return t('vatNumbers.withReturn', {
      period: name(b.lastReturn.period),
      date: day(b.lastReturn.filedOn ?? ''),
      amount: money(b.lastReturn.figures?.['43'] ?? '0'),
    });
  return b.firstReturn
    ? t('vatNumbers.withFirst', { period: name(b.firstReturn) })
    : t('vatNumbers.withNothing');
});
const heading = computed(() =>
  step.value === 'check'
    ? t(body.value?.takeBack ? 'vatNumbers.checkBack' : 'vatNumbers.check')
    : step.value === 'last' || step.value === 'form'
    ? t('vatNumbers.lastTitle')
    : t('vatNumbers.title')
);
const cannot = computed(() => page.value?.cannot ?? null);
const shown = computed(
  () => !props.owner || (page.value ? cannot.value?.reason !== 'NOT_VIETNAM' : !!error.value)
);
</script>

<template>
  <Card
    v-if="shown"
    class="space-y-4 p-4"
    aria-labelledby="vat-numbers-title"
    data-test="vat-numbers"
  >
    <h2
      id="vat-numbers-title"
      ref="headEl"
      tabindex="-1"
      class="font-semibold"
      data-test="vat-numbers-title"
    >
      {{ heading }}
    </h2>
    <Alert v-if="error" tone="error" data-test="vat-numbers-error">{{
      error
    }}</Alert>

    <p v-if="!owner" class="text-sm" data-test="vat-numbers-owner">
      {{ t('vatNumbers.ownerOnly') }}
    </p>
    <template v-else-if="cannot">
      <p class="text-sm" data-test="vat-numbers-cannot">
        {{ t(`vatNumbers.cannot.${cannot.reason}`) }}
        <router-link
          v-if="cannot.reason === 'VAT_METHOD_NOT_SAVED'"
          :to="{ name: 'settings', query: { focus: 'vat-method' } }"
          class="link"
          >{{ t('vatMethodRow.choose') }}</router-link
        >
      </p>
    </template>

    <template v-else-if="page && !step">
      <div v-if="page.given.length" class="space-y-2">
        <ul class="space-y-1 text-sm" data-test="vat-numbers-given">
          <li v-for="g in page.given" :key="g.number">
            {{ t('vatNumbers.has', { number: g.number, account: g.account }) }}
          </li>
        </ul>
        <!-- Open right after the yes; later still to be found. -->
        <details :open="!!saved" data-test="vat-numbers-compare">
          <summary class="cursor-pointer text-sm">
            {{ t('vatNumbers.compareLater') }}
          </summary>
          <VatNumbersCompare now class="mt-2" />
        </details>
        <Button
          variant="outline"
          size="sm"
          :loading="busy"
          data-test="vat-numbers-take-back"
          @click="takeBack"
          >{{ tn('vatNumbers.takeBack', page.given.length) }}</Button
        >
      </div>
      <template v-if="missing.length">
        <p class="text-sm" data-test="vat-numbers-intro">
          {{ t(page.direct ? 'vatNumbers.introDirect' : 'vatNumbers.intro') }}
        </p>
        <!-- Said here too: who hears it at the check only, begins again. -->
        <p v-if="canChoose" class="text-sm" data-test="vat-numbers-copy-first">
          {{ t('vatNumbers.copyFirst') }}
        </p>
        <Button
          v-if="canChoose"
          size="sm"
          data-test="vat-numbers-start"
          @click="start"
          >{{ t('vatNumbers.start') }}</Button
        >
        <p
          v-else-if="!both.length"
          class="text-sm"
          data-test="vat-numbers-none"
        >
          {{ t('vatNumbers.none') }}
        </p>
        <Notice
          v-for="a in both"
          :key="a.account"
          level="attention"
          data-test="vat-numbers-both"
        >
          <p>{{ t('vatNumbers.both', { account: a.account }) }}</p>
          <p class="mt-1">
            {{ t('vatNumbers.bothWay', { account: a.account }) }}
          </p>
        </Notice>
      </template>
    </template>

    <form
      v-else-if="page && step === 'accounts'"
      class="space-y-4"
      novalidate
      data-test="vat-numbers-accounts"
      @submit.prevent="chooseAccounts"
    >
      <div v-for="n in missing" :key="n.number" class="space-y-2">
        <template v-if="options(n.number).length">
          <div class="max-w-md space-y-1">
            <Label :for="`vat-numbers-${n.number}`">{{
              t(`vatNumbers.which.${n.number}`)
            }}</Label>
            <Select
              :id="`vat-numbers-${n.number}`"
              v-model="chosen[n.number]"
              :aria-invalid="tried && unchosen(n.number) ? 'true' : undefined"
              :data-test="`vat-numbers-${n.number}`"
            >
              <option value="">{{ t('vatNumbers.choose') }}</option>
              <option
                v-for="a in options(n.number)"
                :key="a.account"
                :value="a.account"
              >
                {{ a.account }}
              </option>
            </Select>
            <FieldError v-if="tried && unchosen(n.number)" field="vatNumbers">{{
              t('vatNumbers.needed')
            }}</FieldError>
          </div>
          <div
            v-if="lookOf(chosen[n.number])"
            class="space-y-1 text-sm"
            :data-test="`vat-numbers-look-${n.number}`"
          >
            <p>
              {{
                n.number === '33311'
                  ? tn('vatNumbers.sales', lookOf(chosen[n.number])!.sales)
                  : tn('vatNumbers.bills', lookOf(chosen[n.number])!.purchases)
              }}
            </p>
            <p
              v-if="!lookOf(chosen[n.number])!.others.length"
              class="font-medium"
            >
              {{ t('vatNumbers.allVatOnly') }}
            </p>
            <template v-else>
              <p>{{ t('vatNumbers.others') }}</p>
              <ul class="list-disc pl-5 tabular-nums">
                <li v-for="o in lookOf(chosen[n.number])!.others" :key="o.year">
                  {{
                    tn('vatNumbers.otherYear', o.entries, {
                      year: o.year,
                      amount: money(o.amount),
                    })
                  }}
                </li>
              </ul>
              <p class="font-medium">{{ t('vatNumbers.allVat') }}</p>
            </template>
          </div>
        </template>
        <p v-else class="text-sm" :data-test="`vat-numbers-no-${n.number}`">
          {{ t(`vatNumbers.noAccount.${n.number}`) }}
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button type="submit" data-test="vat-numbers-next">{{
          t('vatNumbers.next')
        }}</Button>
        <Button
          type="button"
          variant="outline"
          data-test="vat-numbers-back"
          @click="back"
          >{{ t('vatNumbers.back') }}</Button
        >
      </div>
    </form>

    <form
      v-else-if="step === 'last'"
      class="space-y-4"
      novalidate
      data-test="vat-numbers-last"
      @submit.prevent="chooseLast"
    >
      <fieldset class="space-y-2" aria-describedby="vat-numbers-last-help">
        <legend class="mb-1 text-sm font-medium">
          {{ t('vatNumbers.last') }}
        </legend>
        <HelpText id="vat-numbers-last-help">{{
          t('vatNumbers.lastWhy')
        }}</HelpText>
        <label v-for="l in LAST" :key="l" class="radio break-words">
          <input
            type="radio"
            name="vat-numbers-last"
            :value="l"
            :checked="last === l"
            autocomplete="off"
            :data-test="`vat-numbers-last-${l}`"
            @change="
              last = l;
              period = '';
            "
          />
          <span class="min-w-0 flex-1">{{ t(`vatNumbers.last.${l}`) }}</span>
        </label>
        <FieldError v-if="tried && !last" field="vatNumbers">{{
          t('vatNumbers.neededLast')
        }}</FieldError>
      </fieldset>
      <div
        v-if="last === 'filed' || last === 'none'"
        class="flex flex-wrap items-start gap-x-4 gap-y-3"
      >
        <div class="space-y-1">
          <Label for="vat-numbers-declares">{{
            t('vatReturn.declares')
          }}</Label>
          <Select
            id="vat-numbers-declares"
            :model-value="declares"
            data-test="vat-numbers-declares"
            @update:model-value="
              (d: string) => {
                declares = d === 'quarterly' ? 'quarterly' : 'monthly';
                period = '';
              }
            "
          >
            <option value="monthly">{{ t('vatReturn.monthly') }}</option>
            <option value="quarterly">{{ t('vatReturn.quarterly') }}</option>
          </Select>
        </div>
        <div class="space-y-1">
          <Label for="vat-numbers-period">{{
            t(
              last === 'filed'
                ? 'vatNumbers.lastPeriod'
                : 'vatNumbers.firstPeriod'
            )
          }}</Label>
          <Select
            id="vat-numbers-period"
            v-model="period"
            :aria-invalid="tried && !period ? 'true' : undefined"
            data-test="vat-numbers-period"
          >
            <option value="">{{ t('vatNumbers.choose') }}</option>
            <option v-for="p in periods" :key="p" :value="p">
              {{ name(p) }}
            </option>
          </Select>
          <FieldError v-if="tried && !period" field="vatNumbers">{{
            t('vatNumbers.neededPeriod')
          }}</FieldError>
        </div>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button type="submit" :loading="busy" data-test="vat-numbers-next">{{
          t('vatNumbers.next')
        }}</Button>
        <Button
          type="button"
          variant="outline"
          data-test="vat-numbers-back"
          @click="back"
          >{{ t('vatNumbers.back') }}</Button
        >
      </div>
    </form>

    <template v-else-if="step === 'form' && form">
      <p class="text-sm" data-test="vat-numbers-form-period">
        {{ t('vatNumbers.formOf', { period: name(form.period) }) }}
      </p>
      <template v-if="form.record || formClosed">
        <p class="text-sm" data-test="vat-numbers-recorded">
          {{
            form.record
              ? t('vatNumbers.recorded', { date: day(form.record.filedOn) })
              : formClosed
          }}
        </p>
        <div class="flex flex-wrap gap-2">
          <Button
            v-if="form.record"
            :loading="busy"
            data-test="vat-numbers-next"
            @click="check({ numbers })"
            >{{ t('vatNumbers.next') }}</Button
          >
          <Button
            variant="outline"
            data-test="vat-numbers-back"
            @click="back"
            >{{ t('vatNumbers.back') }}</Button
          >
        </div>
      </template>
      <VatFiledForm
        v-else
        :key="form.period"
        :page="form"
        mode="first"
        collect
        @collected="collected"
        @cancel="back"
      />
    </template>

    <div
      v-else-if="step === 'check' && preview"
      class="space-y-4 text-sm"
      data-test="vat-numbers-check"
    >
      <ul class="space-y-1 font-medium" data-test="vat-numbers-chosen">
        <li v-for="a in preview.accounts" :key="a.number">
          {{
            t(body?.takeBack ? 'vatNumbers.loses' : 'vatNumbers.gets', {
              number: a.number,
              account: a.account,
            })
          }}
        </li>
      </ul>
      <p v-for="a in replaced" :key="a.number" data-test="vat-numbers-replaces">
        {{
          t('vatNumbers.replaces', {
            account: a.replaces ?? '',
            number: a.number,
          })
        }}
      </p>
      <p>
        {{
          t(body?.takeBack ? 'vatNumbers.changesBack' : 'vatNumbers.changes')
        }}
      </p>
      <p
        v-for="n in preview.sameCodeInName"
        :key="n.number"
        data-test="vat-numbers-same-code"
      >
        {{
          t(
            body?.takeBack ? 'vatNumbers.sameCodeBack' : 'vatNumbers.sameCode',
            {
              number: n.number,
              account:
                preview.accounts.find((a) => a.number === n.number)?.account ??
                '',
              others: n.accounts.join(', '),
            }
          )
        }}
      </p>
      <Notice
        v-if="preview.notCounted.length"
        level="attention"
        data-test="vat-numbers-not-counted"
        >{{
          t('vatNumbers.notCounted', { others: preview.notCounted.join(', ') })
        }}</Notice
      >
      <p v-if="preview.intoCost" data-test="vat-numbers-into-cost">
        {{
          t(
            body?.takeBack ? 'vatNumbers.intoCostBack' : 'vatNumbers.intoCost',
            { account: forBills }
          )
        }}
      </p>
      <p v-if="preview.askAgain.length" data-test="vat-numbers-ask-again">
        {{
          t('vatNumbers.askAgain', { documents: preview.askAgain.join(', ') })
        }}
      </p>
      <p v-if="lastWords" data-test="vat-numbers-return">{{ lastWords }}</p>
      <Notice
        v-if="preview.beforeFirst"
        level="attention"
        data-test="vat-numbers-before-first"
        >{{
          t('vatNumbers.beforeFirst', {
            period: name(body?.firstReturn ?? ''),
            sales: money(preview.beforeFirst.sales),
            bills: money(preview.beforeFirst.purchases),
          })
        }}</Notice
      >
      <p v-if="body?.takeBack" data-test="vat-numbers-record-stays">
        {{ t('vatNumbers.recordStays') }}
      </p>
      <div class="overflow-x-auto">
        <table class="tbl" data-test="vat-numbers-months">
          <caption class="mb-1 text-left font-medium">
            {{
              t('vatNumbers.months')
            }}
          </caption>
          <thead>
            <tr>
              <th scope="col">{{ t('vatReturn.month') }}</th>
              <th scope="col" class="num">{{ t('vatNumbers.onSales') }}</th>
              <th scope="col" class="num">{{ t('vatNumbers.onBills') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in months" :key="m.month">
              <th scope="row" class="font-normal">{{ name(m.month) }}</th>
              <td class="num">{{ amt(String(m.sales), 'VND') }}</td>
              <td class="num">{{ amt(String(m.purchases), 'VND') }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <Notice
        v-if="notDeducted.length && !body?.takeBack"
        level="attention"
        data-test="vat-numbers-not-deducted"
      >
        <p>
          {{
            tn('vatNumbers.notDeducted', notDeducted.length, {
              amount: money(notDeductedSum),
            })
          }}
        </p>
        <ul class="mt-1 list-disc pl-5">
          <li v-for="b in notDeducted" :key="b.bill">
            {{ b.bill }}, {{ day(b.date) }}: {{ money(b.vat) }}
          </li>
        </ul>
      </Notice>
      <p
        v-if="inLiabilities && !body?.takeBack"
        data-test="vat-numbers-liability"
      >
        {{ t('vatNumbers.liability', { account: inLiabilities }) }}
      </p>
      <!-- Taken back, there is no return left to compare with. -->
      <VatNumbersCompare v-if="!body?.takeBack" />
      <Notice
        v-if="!body?.takeBack"
        level="attention"
        data-test="vat-numbers-older-version"
      >
        <p class="font-medium">
          {{ t('vatNumbers.olderVersion', { version: preview.needs }) }}
        </p>
        <p class="mt-1">{{ t('booksCheck.does.copy') }}</p>
      </Notice>
      <div class="flex flex-wrap gap-2">
        <Button :loading="busy" data-test="vat-numbers-save" @click="save">{{
          tn(
            body?.takeBack ? 'vatNumbers.takeBack' : 'vatNumbers.give',
            preview.accounts.length
          )
        }}</Button>
        <Button variant="outline" data-test="vat-numbers-back" @click="back">{{
          t('vatNumbers.back')
        }}</Button>
      </div>
    </div>
    <p
      ref="statusEl"
      role="status"
      tabindex="-1"
      :class="saved ? 'text-sm' : 'sr-only'"
      data-test="vat-numbers-status"
    >
      {{ saved }}
    </p>
  </Card>
</template>
