<script setup lang="ts">
/**
 * Issue 381: the owner says which cars are on one bill, and whether the limit
 * of 1.6 billion đồng applies to them. For each line over the limit one of
 * four answers; with the limit, each car's price before VAT, filled in from
 * the bill. If the bill's return can be filed already, whether it is, with its
 * [41] and [42]. What can't be deducted is shown before saving; the server
 * works it out again (agent-tools/carLimitOwner.ts).
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import {
  asAmount,
  CAR_ANSWERS,
  overLimit,
  periodName,
  pricesOf,
  wholeDong,
  type CarAnswer,
  type CarLimitBill,
  type CarLimitBody,
  type CarLine,
} from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { amt } from '../lib/format';
import { parseDong } from '../lib/householdTax';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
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
const filed = ref<'yes' | 'no' | null>(null);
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
  () => props.bill.ended && limited.value && over.value !== 0n
);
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
  if (saving.value) return;
  tried.value = true;
  error.value = '';
  const filedWrong =
    asksFiled.value &&
    (!filed.value ||
      (filed.value === 'yes' &&
        !!(amountWrong(credit.value) || refundWrong.value)));
  if (over.value === null || filedWrong) {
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
        ...(asksFiled.value
          ? {
              filed:
                filed.value === 'yes'
                  ? {
                      credit: asAmount(parseDong(credit.value)!),
                      refund: asAmount(parseDong(refund.value)!),
                    }
                  : null,
            }
          : {}),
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

    <fieldset v-if="asksFiled" class="space-y-2" data-test="car-limit-filed">
      <legend class="font-medium">
        {{
          t('carLimit.filed', {
            period: periodName(bill.period, session.lang, t),
          })
        }}
      </legend>
      <label v-for="a in (['no', 'yes'] as const)" :key="a" class="radio">
        <input
          type="radio"
          :name="id('filed')"
          :value="a"
          :checked="filed === a"
          :aria-invalid="tried && !filed ? 'true' : undefined"
          autocomplete="off"
          data-test="car-limit-filed-answer"
          @change="filed = a"
        />
        <span class="min-w-0 flex-1">{{ t(`carLimit.filed.${a}`) }}</span>
      </label>
      <FieldError v-if="tried && !filed" field="vatCarLimit">{{
        t('carLimit.answerNeeded')
      }}</FieldError>
      <div v-if="filed === 'yes'" class="grid gap-3 pl-6 sm:grid-cols-2">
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
    </fieldset>

    <Alert v-if="error" tone="error" data-test="car-limit-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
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
