<script setup lang="ts">
/**
 * Issue 253, step 3 (Product/UX STEP3-PRODUCTUX.md): a person drafts the money
 * received or paid on one posted invoice. They enter the money that moved;
 * then, if a part is left, whether it is still to come or is written off; what
 * the draft will do stands above Save.
 */
import { computed, nextTick, ref, watch } from 'vue';
import type { WaitingSettlementView } from '../../../agent-tools/viewTypes';
import type { FormIssue } from '../lib/draftForm';
import { documentTypeName } from '../lib/docTypes';
import { amt, day, decimalsFor } from '../lib/format';
import { accountWords } from '../lib/ownerWords';
import {
  isBankMethod,
  isStuck,
  newPaymentForm,
  paymentIssues,
  paymentParts,
} from '../lib/paymentForm';
import type {
  PaymentForm,
  PaymentMethodRow,
  PaymentSettings,
} from '../lib/paymentForm';
import { t } from '../lib/session';
import { methodLabel } from '../lib/till';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  invoice: { schemaName: string; name: string; party: string };
  open: string;
  currency: string;
  accounts: string[];
  methods: PaymentMethodRow[];
  settings: PaymentSettings;
  today: string;
  /** Drafts that would settle the invoice too. */
  waiting: WaitingSettlementView[];
  /** One of them came while the form was filled in: nothing was saved. */
  cameSince?: boolean;
  saving?: boolean;
  /** The server's refusals, at their fields. */
  refused?: FormIssue[];
  /** What was open before, when the server said that it changed. */
  openBefore?: string | null;
  /** To start with, in the gallery. */
  start?: Partial<PaymentForm>;
  startAnother?: boolean;
}>();
const emit = defineEmits<{ (e: 'save', form: PaymentForm): void }>();

const side = computed(() =>
  props.invoice.schemaName === 'SalesInvoice' ? 'in' : 'out'
);
const s = (key: string) => `payForm.${side.value}.${key}`;
const form = ref<PaymentForm>({
  ...newPaymentForm(props.today, props.settings, props.accounts, props.methods),
  ...props.start,
});
/**
 * Product/UX: with something waiting, a further payment is a decision of its
 * own. What came to wait while somebody fills the form in doesn't close it.
 */
const isOpen = ref(!props.waiting.length || !!props.startAnother);
async function openAnother() {
  isOpen.value = true;
  await nextTick();
  document.getElementById('pay-money')?.focus();
}
const waitingName = (w: WaitingSettlementView) =>
  `${documentTypeName(t, w.schemaName, {
    isReturn: w.kind === 'creditNote',
  })} ${w.name}`;
/**
 * finance-architect: what a supplier lets go is other income, not the account
 * a customer's rest goes to, so a bill offers no write-off; and while a draft
 * waits, the rest can be what that one settles.
 */
const canWriteOff = computed(
  () => side.value === 'in' && !props.waiting.length
);
const rules = computed(() => ({
  ...props.settings,
  writeOffAccount: canWriteOff.value ? props.settings.writeOffAccount : null,
}));
watch(
  canWriteOff,
  (can) => {
    if (!can && form.value.rest === 'writeoff') form.value.rest = '';
  },
  { immediate: true }
);
/** Mostly the same day: it follows the first until somebody changes it. */
watch(
  () => form.value.date,
  (date, was) => {
    if (form.value.clearanceDate === was) form.value.clearanceDate = date;
  }
);
/** From the first try to save on, what is missing follows what is entered. */
const isTried = ref(false);
const found = computed(() =>
  isTried.value
    ? paymentIssues(
        form.value,
        props.open,
        props.settings,
        props.methods,
        decimalsFor(props.currency)
      )
    : []
);
/** What the server said was of the entries as they were then. */
const isEdited = ref(false);
watch(form, () => (isEdited.value = true), { deep: true });
watch(
  () => props.refused,
  () => (isEdited.value = false)
);
const issues = computed(() => [
  ...found.value,
  ...(isEdited.value ? [] : props.refused ?? []),
]);
const FIELDS = [
  ...['amount', 'date', 'cashAccount', 'paymentMethod'],
  ...['referenceId', 'clearanceDate', 'rest'],
];
const others = computed(() =>
  issues.value.filter((i) => !FIELDS.includes(fieldOf(i)))
);
/** The server's `writeoff` is this form's choice for the rest. */
const fieldOf = (i: FormIssue) => (i.field === 'writeoff' ? 'rest' : i.field);
const text = (i: FormIssue) =>
  i.key
    ? t(i.key, {
        ...i.params,
        ...(i.params?.open ? { open: money(String(i.params.open)) } : {}),
        ...(i.params?.date ? { date: day(String(i.params.date)) } : {}),
      })
    : i.message ?? '';
const at = (field: string) => {
  const i = issues.value.find((x) => fieldOf(x) === field);
  return i ? text(i) : '';
};
/** Always with its currency: an invoice's page has other amounts too. */
const money = (v: string) => `${amt(v, props.currency)}\u00a0${props.currency}`;

const parts = computed(() =>
  paymentParts(form.value, props.open, decimalsFor(props.currency))
);
const stuck = computed(() => isStuck(parts.value, rules.value));
const isBank = computed(() =>
  isBankMethod(form.value.paymentMethod, props.methods)
);
const writeOffTo = computed(() =>
  props.settings.writeOffAccount
    ? accountWords(props.settings.writeOffAccount)
    : ''
);

/** A method with an account of its own names it, until one is chosen. */
function pickMethod(name: string) {
  form.value.paymentMethod = name;
  const its = props.methods.find((m) => m.name === name)?.account;
  if (!form.value.cashAccount && its && props.accounts.includes(its))
    form.value.cashAccount = its;
}

/**
 * Another amount is open now: a write-off chosen before would be another one,
 * so it is asked again. Everything else stays as entered.
 */
function askRestAgain() {
  if (form.value.rest === 'writeoff') form.value.rest = '';
}
defineExpose({ askRestAgain });

const ID: Record<string, string> = {
  amount: 'pay-money',
  date: 'pay-date',
  cashAccount: 'pay-account',
  paymentMethod: 'pay-method',
  referenceId: 'pay-reference',
  clearanceDate: 'pay-bank-date',
  rest: 'pay-rest-keep',
};
async function save() {
  if (props.saving || stuck.value) return;
  isTried.value = true;
  if (!found.value.length) return emit('save', { ...form.value });
  await nextTick();
  const id = ID[found.value[0].field];
  const el = document.getElementById(id) as HTMLInputElement | null;
  (el?.disabled ? document.getElementById('pay-rest-writeoff') : el)?.focus();
}
</script>

<template>
  <div class="space-y-4" data-test="payment-form">
    <Alert
      v-if="waiting.length"
      id="pay-waiting"
      tone="warn"
      tabindex="-1"
      data-test="pay-waiting"
    >
      <p class="font-semibold">
        {{ t(cameSince ? 'payForm.waiting.since' : 'payForm.waiting.title') }}
      </p>
      <ul class="mt-1 space-y-1">
        <li v-for="w in waiting" :key="w.name" data-test="pay-waiting-row">
          <router-link
            :to="{
              name: 'document',
              params: { schemaName: w.schemaName, name: w.name },
            }"
            class="link"
            >{{
              documentTypeName(t, w.schemaName, {
                isReturn: w.kind === 'creditNote',
              })
            }}
            <span class="id">{{ w.name }}</span></router-link
          >
          · {{ money(w.amount) }}
          <span v-if="w.date" class="whitespace-nowrap"
            >· {{ day(w.date) }}</span
          >
        </li>
      </ul>
      <p class="mt-1">
        {{
          t(cameSince ? 'payForm.waiting.sinceText' : 'payForm.waiting.text')
        }}
      </p>
      <div v-if="!isOpen" class="mt-3 flex flex-wrap gap-2">
        <Button
          :to="{
            name: 'document',
            params: {
              schemaName: waiting[0].schemaName,
              name: waiting[0].name,
            },
          }"
          data-test="pay-waiting-open"
          >{{
            t('payForm.waiting.open', { what: waitingName(waiting[0]) })
          }}</Button
        >
        <Button
          variant="secondary"
          data-test="pay-another"
          @click="openAnother"
          >{{ t('payForm.another') }}</Button
        >
      </div>
    </Alert>

    <Alert
      v-if="openBefore"
      id="pay-changed"
      tone="error"
      tabindex="-1"
      data-test="pay-changed"
    >
      <p class="font-semibold">{{ t('payForm.changed.title') }}</p>
      <p>
        {{
          t('payForm.changed.text', {
            before: money(openBefore),
            now: money(open),
          })
        }}
      </p>
    </Alert>
    <Alert v-if="others.length" tone="error" data-test="pay-refused">
      <p v-for="(i, n) in others" :key="n">{{ text(i) }}</p>
    </Alert>

    <Card
      v-if="isOpen"
      as="form"
      class="p-4 sm:p-6 space-y-4"
      novalidate
      @submit.prevent="save"
    >
      <p data-test="pay-invoice">
        <span class="break-words">{{ invoice.party }}</span> ·
        <span class="id">{{ invoice.name }}</span
        ><br />
        {{ t('payForm.open') }}
        <strong data-test="pay-open">{{ money(open) }}</strong>
      </p>

      <fieldset :disabled="saving" class="min-w-0 space-y-4">
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div class="space-y-2">
            <Label for="pay-money">{{ t(s('money'), { currency }) }}</Label>
            <Input
              id="pay-money"
              v-model="form.money"
              inputmode="decimal"
              autocomplete="off"
              :aria-invalid="Boolean(at('amount'))"
              data-test="pay-money"
            />
            <FieldError v-if="at('amount')" field="amount">{{
              at('amount')
            }}</FieldError>
          </div>
          <div class="space-y-2">
            <Label for="pay-date">{{ t(s('date')) }}</Label>
            <DateField
              id="pay-date"
              v-model="form.date"
              blank-when-invalid
              :error="at('date') || null"
              data-test="pay-date"
            />
          </div>
          <div class="space-y-2">
            <Label for="pay-method">{{ t('payForm.method') }}</Label>
            <Select
              id="pay-method"
              class="w-full"
              :model-value="form.paymentMethod"
              :aria-invalid="Boolean(at('paymentMethod'))"
              data-test="pay-method"
              @update:model-value="pickMethod(String($event))"
            >
              <option value="" disabled>{{ t('payForm.choose') }}</option>
              <option v-for="m in methods" :key="m.name" :value="m.name">
                {{ methodLabel(m.name) }}
              </option>
            </Select>
            <FieldError v-if="at('paymentMethod')" field="paymentMethod">{{
              at('paymentMethod')
            }}</FieldError>
          </div>
          <div class="space-y-2">
            <Label for="pay-account">{{ t(s('account')) }}</Label>
            <Select
              id="pay-account"
              class="w-full"
              v-model="form.cashAccount"
              :aria-invalid="Boolean(at('cashAccount'))"
              data-test="pay-account"
            >
              <option value="" disabled>{{ t('payForm.choose') }}</option>
              <option v-for="a in accounts" :key="a" :value="a">
                {{ accountWords(a, accounts) }}
              </option>
            </Select>
            <FieldError v-if="at('cashAccount')" field="cashAccount">{{
              at('cashAccount')
            }}</FieldError>
          </div>
          <template v-if="isBank">
            <div class="space-y-2">
              <Label for="pay-reference">{{ t('payForm.reference') }}</Label>
              <Input
                id="pay-reference"
                v-model="form.referenceId"
                maxlength="200"
                autocomplete="off"
                :aria-invalid="Boolean(at('referenceId'))"
                data-test="pay-reference"
              />
              <FieldError v-if="at('referenceId')" field="referenceId">{{
                at('referenceId')
              }}</FieldError>
            </div>
            <div class="space-y-2">
              <Label for="pay-bank-date">{{ t('payForm.bankDate') }}</Label>
              <DateField
                id="pay-bank-date"
                v-model="form.clearanceDate"
                blank-when-invalid
                :error="at('clearanceDate') || null"
                data-test="pay-bank-date"
              />
            </div>
          </template>
        </div>

        <fieldset v-if="parts?.hasRest" class="space-y-2" data-test="pay-rest">
          <legend class="font-semibold">
            {{ t('payForm.rest', { amount: money(parts.left) }) }}
          </legend>
          <div>
            <label class="flex items-start gap-2">
              <input
                id="pay-rest-keep"
                v-model="form.rest"
                type="radio"
                name="pay-rest"
                class="mt-1"
                value="keep"
                :disabled="!settings.enablePartialPayment"
                aria-describedby="pay-keep-off"
                data-test="pay-rest-keep"
              />
              <span>{{ t(s('keep')) }}</span>
            </label>
            <HelpText
              v-if="!settings.enablePartialPayment"
              id="pay-keep-off"
              class="pl-6"
              data-test="pay-keep-off"
              >{{ t('payForm.keepOff') }}</HelpText
            >
          </div>
          <HelpText v-if="side === 'out'" data-test="pay-writeoff-bill">{{
            t('payForm.writeoffBill')
          }}</HelpText>
          <HelpText v-else-if="!canWriteOff" data-test="pay-writeoff-waits">{{
            t('payForm.writeoffWaits')
          }}</HelpText>
          <div v-else>
            <label class="flex items-start gap-2">
              <input
                id="pay-rest-writeoff"
                v-model="form.rest"
                type="radio"
                name="pay-rest"
                class="mt-1"
                value="writeoff"
                :disabled="!settings.writeOffAccount"
                aria-describedby="pay-writeoff-help"
                data-test="pay-rest-writeoff"
              />
              <span>{{ t('payForm.in.writeoff') }}</span>
            </label>
            <HelpText
              id="pay-writeoff-help"
              class="pl-6"
              data-test="pay-writeoff-help"
              >{{
                settings.writeOffAccount
                  ? t('payForm.writeoffTo', { account: writeOffTo })
                  : t('payForm.writeoffOff')
              }}</HelpText
            >
            <HelpText
              v-if="form.rest === 'writeoff'"
              class="pl-6"
              data-test="pay-writeoff-not"
              >{{ t('payForm.writeoffNot') }}</HelpText
            >
          </div>
          <FieldError v-if="at('rest')" field="rest">{{
            at('rest')
          }}</FieldError>
        </fieldset>
      </fieldset>

      <div
        v-if="parts"
        class="border-t border-border-subtle pt-4"
        aria-live="polite"
        data-test="pay-preview"
      >
        <h2 class="font-semibold">{{ t('payForm.preview') }}</h2>
        <dl class="mt-1 space-y-1">
          <div
            v-for="row in [
              [t(s('moved')), parts.money],
              [t('payForm.preview.writeoff'), parts.writeoff],
              [t('payForm.preview.settled'), parts.settled],
              [t('payForm.preview.left'), parts.openAfter],
            ]"
            :key="row[0]"
            class="flex flex-wrap justify-between gap-x-4"
          >
            <dt>{{ row[0] }}</dt>
            <dd class="num">{{ money(row[1]) }}</dd>
          </div>
        </dl>
      </div>

      <div>
        <Button
          type="submit"
          :loading="saving"
          :disabled="stuck"
          data-test="pay-save"
          >{{ saving ? t('draft.saving') : t('draft.save') }}</Button
        >
        <HelpText v-if="stuck" class="mt-2" data-test="pay-stuck">{{
          t(canWriteOff ? 'payForm.stuck' : 'payForm.stuckPart')
        }}</HelpText>
      </div>
    </Card>
  </div>
</template>
