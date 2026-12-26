<script setup lang="ts">
/**
 * Issue 381: the owner says which cars are on one bill, and whether the limit
 * of 1.6 billion đồng applies to them. For each line over the limit one of
 * four answers; with the limit, each car's price before VAT, filled in from
 * the bill. If the bill's return can be filed already, whether it is, with its
 * [41] and [42]; what a filed return has of an answer before stays. What can't
 * be deducted is shown before saving; the server works it out again
 * (agent-tools/carLimitOwner.ts).
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import {
  asAmount,
  CAR_ANSWERS,
  inFiled,
  overLimit,
  pricesOf,
  wholeDong,
  type CarAnswer,
  type CarFiled,
  type CarIn37,
  type CarLimitBill,
  type CarLimitBody,
  type CarLine,
} from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { amt } from '../lib/format';
import { parseDong } from '../lib/householdTax';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import CarLimitFiled from './CarLimitFiled.vue';
import CarLimitIn37 from './CarLimitIn37.vue';
import CarLimitStays from './CarLimitStays.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{ bill: CarLimitBill }>();
const emit = defineEmits<{ (e: 'saved'): void; (e: 'cancel'): void }>();

const fmt = (n: bigint) => new Intl.NumberFormat(session.lang).format(n);
const money = (n: bigint) => amt(asAmount(n), 'VND');
const id = (...parts: (string | number)[]) =>
  ['car-limit', props.bill.bill, ...parts].join('-');

interface Row {
  line: CarLine;
  answer: CarAnswer | null;
  prices: string[];
  /** After a debit note of the same period. */
  left: string[];
}
/** A saved answer's figures again, or the bill's own. */
function rowOf(line: CarLine): Row {
  const cars = (props.bill.car?.cars ?? []).filter((c) => c.line === line.line);
  const limited = cars.filter((c) => c.answer === 'limited');
  const from = pricesOf(line);
  // One car alone: what is left is the bill's own rest.
  const rest =
    props.bill.notes !== null &&
    from.length === 1 &&
    props.bill.lines.length === 1
      ? wholeDong(line.net) - wholeDong(props.bill.notes)
      : null;
  return {
    line,
    answer: limited.length ? 'limited' : cars[0]?.answer ?? null,
    prices: from.map((p, i) =>
      limited.length
        ? limited[i]
          ? fmt(wholeDong(limited[i].price))
          : ''
        : fmt(p)
    ),
    left: from.map((_, i) =>
      limited[i]?.left
        ? fmt(wholeDong(limited[i].left!))
        : rest !== null && rest >= 0n
        ? fmt(rest)
        : ''
    ),
  };
}
const rows = ref<Row[]>(props.bill.lines.map(rowOf));
const filed = ref<CarFiled | null>(null);
const in37 = ref<CarIn37>();
/** Of the answer before: what is off [25], and what is in [37]. */
const before = inFiled(props.bill);
const credit = ref(fmt(wholeDong(props.bill.credit)));
const refund = ref('0');
const tried = ref(false);
const saving = ref(false);
const error = ref('');

const hasNotes = computed(() => props.bill.notes !== null);
/** What is typed for a line with the limit: price, and what is left of it. */
const typed = (r: Row) =>
  r.prices.map((text, i) => ({
    price: text.trim() ? parseDong(text) : undefined,
    left: hasNotes.value
      ? r.left[i].trim()
        ? parseDong(r.left[i])
        : null
      : undefined,
  }));
const priceWrong = (r: Row, i: number): string => {
  const all = typed(r);
  const { price } = all[i];
  if (price === null) return t('householdTax.amountBad');
  if (all.every((x) => x.price === undefined)) return t('carLimit.priceNeeded');
  const sum = all.reduce((n, x) => n + (x.price ?? 0n), 0n);
  return price !== undefined && sum > wholeDong(r.line.net)
    ? t('carLimit.priceTooMuch', { net: money(wholeDong(r.line.net)) })
    : '';
};
const leftWrong = (r: Row, i: number): string => {
  const { price, left } = typed(r)[i];
  if (!hasNotes.value || !price) return '';
  if (left === null || left === undefined) return t('carLimit.leftNeeded');
  return left > price ? t('carLimit.leftTooMuch') : '';
};
const limited = computed(() => rows.value.some((r) => r.answer === 'limited'));
/** Over the limit with what is typed; null: something is still missing. */
const over = computed<bigint | null>(() => {
  let sum = 0n;
  for (const r of rows.value) {
    if (!r.answer) return null;
    if (r.answer !== 'limited') continue;
    for (const [i, x] of typed(r).entries()) {
      if (priceWrong(r, i) || leftWrong(r, i)) return null;
      if (x.price) sum += overLimit(r.line, x.left ?? x.price);
    }
  }
  return sum;
});
const asksFiled = computed(
  () =>
    props.bill.ended &&
    (before.off > 0n || (limited.value && over.value !== 0n))
);
/** What filed returns have, by the owner. */
const kept = computed(
  () =>
    before.entered +
    (filed.value === 'declared' ? before.off : 0n) +
    (in37.value ? before.unsaid : 0n)
);
/** It gives less than a filed return has: nothing can be saved. */
const stays = computed(
  () => over.value !== null && over.value < kept.value
);
const asksCredit = computed(
  () =>
    asksFiled.value &&
    (filed.value === 'yes' || filed.value === 'declared') &&
    over.value !== 0n &&
    (over.value === null || over.value > kept.value)
);
function pickFiled(v: CarFiled) {
  filed.value = v;
  // [41] as it was filed: with less in [25] it is that much lower.
  const all = wholeDong(props.bill.credit);
  const less = v === 'declared' ? before.off : 0n;
  credit.value = fmt(all > less ? all - less : 0n);
}
const amountWrong = (text: string) => {
  const v = text.trim() ? parseDong(text) : null;
  return v === null ? t('householdTax.amountBad') : '';
};
const refundWrong = computed(
  () =>
    amountWrong(refund.value) ||
    ((parseDong(refund.value) ?? 0n) > (parseDong(credit.value) ?? 0n)
      ? t('carLimit.refundTooMuch')
      : '')
);
const vat = computed(() =>
  rows.value.reduce((n, r) => n + wholeDong(r.line.vat), 0n)
);

async function firstWrong() {
  await nextTick();
  if (typeof document === 'undefined') return;
  document
    .getElementById(id('form'))
    ?.querySelector<HTMLElement>('[aria-invalid=true]')
    ?.focus();
}
async function save() {
  if (saving.value || stays.value) return;
  tried.value = true;
  error.value = '';
  const filedWrong =
    asksFiled.value &&
    (!filed.value ||
      (asksCredit.value &&
        !!(amountWrong(credit.value) || refundWrong.value)));
  const in37Wrong = before.unsaid > 0n && in37.value === undefined;
  if (over.value === null || filedWrong || in37Wrong) {
    await firstWrong();
    return;
  }
  type Cars = NonNullable<CarLimitBody['cars']>;
  const cars = rows.value.flatMap(
    (r): Cars =>
    r.answer === 'limited'
      ? typed(r)
          .filter((x) => x.price)
          .map((x) => ({
            line: r.line.line,
            price: asAmount(x.price!),
            ...(hasNotes.value ? { left: asAmount(x.left!) } : {}),
            answer: 'limited' as const,
          }))
      : [{ line: r.line.line, price: r.line.net, answer: r.answer! }]
  );
  saving.value = true;
  try {
    await api.setApprovalSettings(token(), {
      vatCarLimit: {
        bill: props.bill.bill,
        period: props.bill.period,
        cars,
        ...(asksFiled.value && filed.value === 'no' ? { filed: null } : {}),
        ...(asksCredit.value
          ? {
              filed: {
                credit: asAmount(parseDong(credit.value)!),
                refund: asAmount(parseDong(refund.value)!),
              },
            }
          : {}),
        ...(asksFiled.value && before.off > 0n && filed.value !== 'no'
          ? { declared: filed.value === 'declared' }
          : {}),
        ...(before.unsaid > 0n ? { in37: in37.value } : {}),
      },
      ...ownerAct(session.name, t('carLimit.reason')),
    });
    emit('saved');
  } catch (err) {
    error.value = handleError(err);
  } finally {
    saving.value = false;
  }
}
onMounted(async () => {
  await nextTick();
  if (typeof document === 'undefined') return;
  document
    .getElementById(id('form'))
    ?.querySelector<HTMLElement>('input')
    ?.focus();
});
</script>

<template>
  <form
    :id="id('form')"
    class="space-y-4"
    novalidate
    data-test="car-limit-form"
    @submit.prevent="save"
  >
    <fieldset
      v-for="(r, n) in rows"
      :key="r.line.line"
      class="space-y-2"
      :aria-describedby="id(n, 'price-now')"
      data-test="car-limit-line"
    >
      <legend class="font-medium break-words">
        {{ t('carLimit.question', { item: r.line.item }) }}
      </legend>
      <p :id="id(n, 'price-now')" class="text-sm text-text-muted tabular-nums">
        {{
          t('carLimit.linePrice', {
            net: money(wholeDong(r.line.net)),
            vat: money(wholeDong(r.line.vat)),
          })
        }}
      </p>
      <template v-for="a in CAR_ANSWERS" :key="a">
        <label class="radio break-words">
          <input
            type="radio"
            :name="id(n, 'answer')"
            :value="a"
            :checked="r.answer === a"
            :aria-invalid="tried && !r.answer ? 'true' : undefined"
            autocomplete="off"
            data-test="car-limit-answer"
            @change="r.answer = a"
          />
          <span class="min-w-0 flex-1">{{ t(`carLimit.answer.${a}`) }}</span>
        </label>
        <div v-if="a === 'limited' && r.answer === a" class="space-y-3 pl-6">
          <HelpText v-if="r.prices.length > 1">{{
            t('carLimit.severalCars')
          }}</HelpText>
          <div
            v-for="(_, i) in r.prices"
            :key="i"
            class="grid gap-3 sm:grid-cols-2"
          >
            <div class="min-w-0 space-y-1">
              <Label :for="id(n, i, 'price')">{{
                r.prices.length > 1
                  ? t('carLimit.priceOf', { n: String(i + 1) })
                  : t('carLimit.price')
              }}</Label>
              <Input
                :id="id(n, i, 'price')"
                v-model="r.prices[i]"
                inputmode="numeric"
                autocomplete="off"
                :aria-invalid="tried && priceWrong(r, i) ? 'true' : undefined"
                data-test="car-limit-price"
              />
              <FieldError
                v-if="tried && priceWrong(r, i)"
                field="vatCarLimit"
                >{{ priceWrong(r, i) }}</FieldError
              >
            </div>
            <div v-if="hasNotes" class="min-w-0 space-y-1">
              <Label :for="id(n, i, 'left')">{{ t('carLimit.left') }}</Label>
              <Input
                :id="id(n, i, 'left')"
                v-model="r.left[i]"
                inputmode="numeric"
                autocomplete="off"
                :aria-invalid="tried && leftWrong(r, i) ? 'true' : undefined"
                data-test="car-limit-left"
              />
              <FieldError v-if="tried && leftWrong(r, i)" field="vatCarLimit">{{
                leftWrong(r, i)
              }}</FieldError>
            </div>
          </div>
        </div>
      </template>
      <FieldError v-if="tried && !r.answer" field="vatCarLimit">{{
        t('carLimit.answerNeeded')
      }}</FieldError>
    </fieldset>

    <p v-if="bill.severalLines" class="text-sm" data-test="car-limit-several">
      {{ t('carLimit.severalLines') }}
    </p>
    <p
      v-if="over !== null"
      class="text-sm font-medium tabular-nums"
      role="status"
      data-test="car-limit-over"
    >
      {{
        over > 0n
          ? t('carLimit.over', { vat: money(vat), over: money(over) })
          : t('carLimit.allDeducted', { vat: money(vat) })
      }}
    </p>

    <CarLimitIn37
      v-if="before.unsaid > 0n"
      v-model="in37"
      :bill="bill"
      :missing="tried && in37 === undefined"
    />
    <CarLimitFiled
      v-if="asksFiled"
      :model-value="filed"
      :bill="bill"
      :missing="tried && !filed"
      @update:model-value="pickFiled"
    />
    <div v-if="asksCredit" class="grid gap-3 pl-6 sm:grid-cols-2">
      <div class="min-w-0 space-y-1">
        <Label :for="id('credit')">{{ t('carLimit.credit') }}</Label>
        <Input
          :id="id('credit')"
          v-model="credit"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="tried && amountWrong(credit) ? 'true' : undefined"
          data-test="car-limit-credit"
        />
        <FieldError v-if="tried && amountWrong(credit)" field="vatCarLimit">{{
          amountWrong(credit)
        }}</FieldError>
      </div>
      <div class="min-w-0 space-y-1">
        <Label :for="id('refund')">{{ t('carLimit.refund') }}</Label>
        <Input
          :id="id('refund')"
          v-model="refund"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="tried && refundWrong ? 'true' : undefined"
          data-test="car-limit-refund"
        />
        <FieldError v-if="tried && refundWrong" field="vatCarLimit">{{
          refundWrong
        }}</FieldError>
      </div>
    </div>

    <CarLimitStays
      v-if="stays"
      :bill="bill"
      :amount="asAmount(kept - (over ?? 0n))"
      :in37="in37"
      @saved="emit('saved')"
    >
      <Button
        type="button"
        variant="outline"
        data-test="car-limit-cancel"
        @click="emit('cancel')"
        >{{ t('carLimit.keep') }}</Button
      >
    </CarLimitStays>
    <Alert v-if="error" tone="error" data-test="car-limit-error">{{
      error
    }}</Alert>
    <div v-if="!stays" class="flex flex-wrap gap-2">
      <Button type="submit" :loading="saving" data-test="car-limit-save">{{
        t('carLimit.save')
      }}</Button>
      <Button
        type="button"
        variant="outline"
        data-test="car-limit-cancel"
        @click="emit('cancel')"
        >{{ t('householdTax.cancel') }}</Button
      >
    </div>
  </form>
</template>
