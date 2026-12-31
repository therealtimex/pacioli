<script setup lang="ts">
/**
 * Issue 403: what a filed [37] or [38] was for. The owner ticks the documents
 * that were in it, or says that they don't know. Nothing is ticked for them;
 * an amount is filled in only for what they tick, and they can change it.
 */
import { computed, ref } from 'vue';
import { periodName } from '../lib/carLimit';
import { session, t } from '../lib/session';
import {
  amountFor,
  dongText,
  ELSE,
  elseOf,
  keyOf,
  nameOfItem,
  sumsOf,
  wayOf,
  type AskedLine,
  type FiledCanBe,
  type ForState,
} from '../lib/vatFiledFor';
import { dongOf } from '../lib/vatFiled';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

/** So many are shown before the rest is asked for. */
const FIRST = 5;
/** From so many on there is a field to look for one. */
const MANY = 12;

const props = defineProps<{
  line: AskedLine;
  /** What the ticked amounts have to come to. */
  target: bigint;
  items: FiledCanBe[];
  state: ForState;
  /** Save was pressed: say what is missing. */
  tried: boolean;
  /** Unlike any other list's on the page. */
  id: string;
}>();

const all = ref(false);
const find = ref('');
const off = ref(false);
const own = computed(() => wayOf(props.line));
const sums = computed(() =>
  sumsOf(props.line, props.target, props.items, props.state)
);
const nameOf = (x: FiledCanBe) => nameOfItem(x, session.lang, t);
const ticked = (x: FiledCanBe) => props.state.amounts[keyOf(x)] !== undefined;
/** What is free first, then what another return has. */
const mine = computed(() => {
  const its = props.items.filter((x) => x.way === own.value);
  const free = (x: FiledCanBe) => dongOf(x.left) > 0n;
  return [...its.filter(free), ...its.filter((x) => !free(x))];
});
const others = computed(() => props.items.filter((x) => x.way !== own.value));
const shown = computed(() => {
  const words = find.value.trim().toLocaleLowerCase();
  if (all.value)
    return mine.value.filter(
      (x) =>
        ticked(x) || !words || nameOf(x).toLocaleLowerCase().includes(words)
    );
  const open = mine.value.filter((x) => !ticked(x)).slice(0, FIRST);
  return mine.value.filter((x) => ticked(x) || open.includes(x));
});
const more = computed(() => mine.value.length > shown.value.length);
const rows = computed(() => [
  ...shown.value.map((x) => ({ x, off: false })),
  { x: elseOf(props.line), off: false },
  ...(off.value ? others.value : others.value.filter(ticked)).map((x) => ({
    x,
    off: true,
  })),
]);
const onOf = (x: FiledCanBe) =>
  [...new Set(x.on.filter((o) => !o.at && o.period).map((o) => o.period))]
    .map((p) => periodName(p, session.lang, t))
    .join(', ');
const idOf = (x: FiledCanBe) => `${props.id}-${keyOf(x)}`;

function tick(x: FiledCanBe, on: boolean) {
  const { state } = props;
  if (on) {
    const n = amountFor(x, props.line, sums.value);
    state.unknown = false;
    state.amounts[keyOf(x)] =
      n > 0n ? new Intl.NumberFormat(session.lang).format(n) : '';
  } else delete state.amounts[keyOf(x)];
}
function dontKnow(on: boolean) {
  props.state.unknown = on;
  if (on) for (const k of Object.keys(props.state.amounts)) delete props.state.amounts[k];
}
const checkedOf = (e: Event) => (e.target as HTMLInputElement).checked;
const wrongOf = (x: FiledCanBe) => {
  const why = props.tried ? sums.value.wrong[keyOf(x)] : undefined;
  if (!why) return '';
  return why === 'bad'
    ? t('householdTax.amountBad')
    : t('vatFiled.for.most', { amount: dongText(dongOf(x.most)) });
};
const missing = computed(
  () => props.tried && !props.state.unknown && !sums.value.done
);
const left = computed(() => sums.value.target - sums.value.said);
</script>

<template>
  <fieldset
    class="space-y-3 border-l-2 border-border pl-3"
    data-test="vat-filed-for"
    :data-line="line"
  >
    <legend class="text-sm font-medium">
      {{ t('vatFiled.for.ask', { line: `[${line}]` }) }}
    </legend>
    <div v-if="all && mine.length > MANY" class="max-w-xs space-y-1">
      <Label :for="`${id}-find`">{{ t('vatFiled.for.find') }}</Label>
      <Input
        :id="`${id}-find`"
        v-model="find"
        type="search"
        autocomplete="off"
        data-test="vat-filed-for-find"
      />
    </div>
    <ul class="space-y-3">
      <li
        v-for="{ x, off: takenOff } in rows"
        :key="keyOf(x)"
        class="space-y-1 text-sm"
        data-test="vat-filed-for-item"
        :data-of="x.of"
      >
        <label class="flex items-start gap-2">
          <input
            type="checkbox"
            class="mt-1"
            :checked="ticked(x)"
            data-test="vat-filed-for-tick"
            @change="tick(x, checkedOf($event))"
          />
          <span class="wrap-anywhere min-w-0">
            {{
              takenOff
                ? t('vatFiled.for.off', { line: `[${line}]`, name: nameOf(x) })
                : nameOf(x)
            }}
            <span
              v-if="x.of !== ELSE && !x.asks"
              class="block tabular-nums text-text-muted"
              >{{
                t('vatFiled.for.vat', { amount: dongText(dongOf(x.most)) })
              }}</span
            >
            <span
              v-if="onOf(x)"
              class="block text-text-muted"
              data-test="vat-filed-for-on"
              >{{ t('vatFiled.for.on', { period: onOf(x) }) }}</span
            >
          </span>
        </label>
        <div v-if="ticked(x)" class="max-w-xs space-y-1 pl-6">
          <Label :for="idOf(x)">{{
            t(takenOff ? 'vatFiled.for.amountOff' : 'vatFiled.for.amount', {
              line: `[${line}]`,
            })
          }}</Label>
          <Input
            :id="idOf(x)"
            v-model="state.amounts[keyOf(x)]"
            inputmode="numeric"
            autocomplete="off"
            :aria-invalid="wrongOf(x) ? 'true' : undefined"
            data-test="vat-filed-for-amount"
          />
          <FieldError v-if="wrongOf(x)" field="vatFiled">{{
            wrongOf(x)
          }}</FieldError>
          <HelpText v-if="x.of === ELSE">{{
            t(line === '38' ? 'vatFiled.for.else38' : 'vatFiled.for.else37')
          }}</HelpText>
        </div>
      </li>
    </ul>
    <div class="flex flex-wrap gap-2">
      <Button
        v-if="more && !all"
        type="button"
        variant="outline"
        size="sm"
        data-test="vat-filed-for-all"
        @click="all = true"
        >{{ t('vatFiled.for.all', { count: mine.length }) }}</Button
      >
      <Button
        v-if="others.length && !off"
        type="button"
        variant="outline"
        size="sm"
        data-test="vat-filed-for-off"
        @click="off = true"
        >{{
          t(line === '38' ? 'vatFiled.for.net38' : 'vatFiled.for.net37')
        }}</Button
      >
    </div>
    <label class="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        class="mt-1"
        :checked="state.unknown"
        data-test="vat-filed-for-unknown"
        @change="dontKnow(checkedOf($event))"
      />
      <span class="min-w-0"
        >{{ t('vatFiled.for.unknown') }}
        <span class="block text-text-muted">{{
          t(line === '38' ? 'vatFiled.for.unknown38' : 'vatFiled.for.unknown37')
        }}</span></span
      >
    </label>
    <dl
      v-if="!state.unknown"
      class="grid max-w-md grid-cols-2 gap-x-4 gap-y-1 text-sm tabular-nums"
      role="status"
      data-test="vat-filed-for-sums"
    >
      <dt>{{ t('vatFiled.for.filed', { line: `[${line}]` }) }}</dt>
      <dd class="text-right">{{ dongText(sums.target) }}</dd>
      <dt>{{ t('vatFiled.for.said') }}</dt>
      <dd class="text-right">{{ dongText(sums.said) }}</dd>
      <dt>{{ t(left < 0n ? 'vatFiled.for.over' : 'vatFiled.for.left') }}</dt>
      <dd class="text-right font-medium">
        {{ dongText(left < 0n ? -left : left) }}
      </dd>
    </dl>
    <FieldError
      v-if="missing"
      field="vatFiled"
      data-test="vat-filed-for-missing"
      >{{ t('vatFiled.for.missing', { line: `[${line}]` }) }}</FieldError
    >
  </fieldset>
</template>
