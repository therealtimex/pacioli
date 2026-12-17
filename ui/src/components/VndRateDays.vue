<script setup lang="ts">
/**
 * issue 111 (task vn11; Product/UX 3 and 3b): the days with documents that
 * need a VND rate, the rate first and the documents after it. 25 days, then
 * 25 more in place: what is typed is never left on another page. The number
 * is shown as it was read, on a real document, under every rate.
 *
 * Enter goes to the next rate; only the Save button saves.
 */
import { computed, nextTick, ref } from 'vue';
import { amt, day, num } from '../lib/format';
import { t } from '../lib/session';
import { docKey, doubtMark, inDong, SOURCE_MAX } from '../lib/vndRates';
import type {
  Doubt,
  FieldRead,
  RateDay,
  RateDraft,
  RateField,
  Side,
} from '../lib/vndRates';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import VndRateDocs from './VndRateDocs.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  days: RateDay[];
  reads: Map<string, FieldRead>;
  draft: RateDraft;
  booksCurrency: string;
  /** Only the owner types; others see what is missing. */
  owner: boolean;
  /** After a refused save: what stops a field is said at once. */
  tried: boolean;
  /** The server's refusal at one field. */
  refusal: { key: string; text: string } | null;
}>();
const emit = defineEmits<{ (e: 'typed', key: string): void }>();

const STEP = 25;
const limit = ref(STEP);
const shown = computed(() => props.days.slice(0, limit.value));
const fields = computed(() => shown.value.flatMap((d) => d.fields));
const several = computed(
  () =>
    new Set(props.days.flatMap((d) => d.docs.map((x) => x.currency))).size > 1
);

/** Left once: its problem is said until the next key. */
const left = ref<Record<string, boolean>>(
  // What was typed before another period was read is said at once.
  Object.fromEntries(Object.keys(props.draft.typed).map((k) => [k, true]))
);
const id = (f: RateField, part = 'rate') =>
  `rates-${part}-${f.key.replace(/\|/g, '-')}`;
const readOf = (f: RateField) => props.reads.get(f.key) as FieldRead;
const says = (f: RateField) => props.tried || left.value[f.key];

function type(f: RateField, text: string) {
  props.draft.typed[f.key] = text;
  // The tick was for the number before.
  props.draft.sure[f.key] = undefined;
  left.value[f.key] = false;
  emit('typed', f.key);
}
const labelOf = (f: RateField) =>
  t(`rates.field.${f.slot}`, { currency: f.currency, date: day(f.date) });

/** What was read, on the first document with an amount. */
function resultOf(f: RateField): string {
  const { rate } = readOf(f);
  if (!rate) return '';
  const d = f.docs.find((x) => Number(x.amount)) ?? f.docs[0];
  return t('rates.result', {
    rate: num(rate),
    amount: `${amt(d.amount, d.currency)} ${d.currency}`,
    dong: amt(inDong(d.amount, rate), 'VND'),
  });
}
function problemOf(f: RateField): string {
  const { read } = readOf(f);
  if (!read || 'rate' in read || !says(f)) return '';
  return read.problem === 'twoWays'
    ? t('rates.r.twoWays', {
        grouped: num(read.grouped),
        plain: read.grouped,
        decimal: num(read.decimal),
      })
    : t(`rates.r.${read.problem}`, {
        example: num('25432.5'),
        currency: f.currency,
      });
}
const doubtWords = (f: RateField, d: Doubt) =>
  t(`rates.doubt.${d.kind}`, {
    rate: num(d.rate),
    date: day(d.date),
    currency: f.currency,
  });
const isSure = (f: RateField) => {
  const { rate, doubts } = readOf(f);
  return !!rate && props.draft.sure[f.key] === doubtMark(rate, doubts);
};
function setSure(f: RateField, on: boolean) {
  const { rate, doubts } = readOf(f);
  props.draft.sure[f.key] = on && rate ? doubtMark(rate, doubts) : undefined;
}

async function focus(target: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(target)?.focus();
}
/** To the next rate; after the last one, to what comes next. */
function enter(f: RateField) {
  left.value[f.key] = true;
  const at = fields.value.findIndex((x) => x.key === f.key);
  const next = fields.value[at + 1];
  void focus(
    next
      ? id(next)
      : shown.value.length < props.days.length
      ? 'rates-more'
      : 'rates-save'
  );
}
async function more() {
  const from = limit.value;
  limit.value += STEP;
  await focus(`rates-day-${props.days[from].date}`);
}
/** For a refused save: the field, shown if it was further down. */
async function show(key: string, part = 'rate') {
  const at = props.days.findIndex((d) => d.fields.some((f) => f.key === key));
  const f = props.days[at]?.fields.find((x) => x.key === key);
  if (!f) return;
  while (limit.value <= at) limit.value += STEP;
  await focus(id(f, part));
}
defineExpose({ show });

/* ---- a day's own source ---- */
function openSource(f: RateField) {
  props.draft.own[f.key] = readOf(f).source;
  void focus(id(f, 'source'));
}
function closeSource(f: RateField) {
  props.draft.own[f.key] = undefined;
  void focus(id(f, 'source-open'));
}
const sourceProblem = (f: RateField) => {
  const { stop } = readOf(f);
  if (stop === 'long') return t('rates.r.sourceLong', { max: `${SOURCE_MAX}` });
  return stop === 'source' && props.tried ? t('rates.r.source') : '';
};
const pickSide = (key: string, side: Side) => (props.draft.sides[key] = side);
</script>

<template>
  <div class="space-y-3">
    <p v-if="owner && draft.method" class="text-sm text-text-muted">
      {{ t('rates.column') }}
    </p>
    <ul class="border-t border-border-subtle" data-test="rates-days">
      <li
        v-for="d in shown"
        :key="d.date"
        class="
          flex flex-wrap
          gap-x-4 gap-y-1
          border-b border-border-subtle
          py-2
        "
        :data-test="`rates-day-${d.date}`"
      >
        <h3
          :id="`rates-day-${d.date}`"
          tabindex="-1"
          class="tnum w-24 whitespace-nowrap pt-2 text-sm font-medium"
        >
          {{ day(d.date) }}
        </h3>
        <div class="min-w-0 flex-1 space-y-2">
          <template v-if="owner">
            <div
              v-for="f in d.fields"
              :key="f.key"
              class="gap-x-4 gap-y-1 space-y-1 lg:flex lg:space-y-0"
              :data-test="`rates-field-${f.key}`"
            >
              <div class="space-y-1 lg:w-80 lg:flex-shrink-0">
                <div class="flex max-w-xs items-center gap-2">
                  <label
                    :for="id(f)"
                    :class="
                      f.slot === 'both' && !several
                        ? 'sr-only'
                        : 'w-24 flex-shrink-0 text-sm'
                    "
                    ><span aria-hidden="true"
                      >{{ f.slot === 'both' ? '' : t(`rates.side.${f.slot}`)
                      }}{{ several ? ` ${f.currency}` : '' }}</span
                    >{{ ' '
                    }}<span class="sr-only">{{ labelOf(f) }}</span></label
                  >
                  <Input
                    :id="id(f)"
                    :model-value="draft.typed[f.key] ?? ''"
                    size="sm"
                    class="tnum rates-scroll"
                    inputmode="decimal"
                    autocomplete="off"
                    maxlength="40"
                    :aria-invalid="!!problemOf(f) || refusal?.key === f.key"
                    :aria-describedby="id(f, 'said')"
                    :data-test="`rates-rate-${f.key}`"
                    @update:model-value="type(f, $event)"
                    @blur="left[f.key] = true"
                    @keydown.enter.prevent="enter(f)"
                  />
                </div>
                <div :id="id(f, 'said')" class="space-y-1 text-sm">
                  <p
                    v-if="resultOf(f)"
                    class="tnum text-text-muted"
                    :data-test="`rates-result-${f.key}`"
                  >
                    {{ resultOf(f) }}
                  </p>
                  <FieldError v-if="problemOf(f)" field="rate">{{
                    problemOf(f)
                  }}</FieldError>
                  <FieldError v-if="refusal?.key === f.key" field="refused">
                    <WholeText :text="refusal.text" />
                  </FieldError>
                  <div
                    v-if="readOf(f).doubts.length && (says(f) || isSure(f))"
                    class="space-y-1"
                    :data-test="`rates-doubt-${f.key}`"
                  >
                    <p
                      v-for="x in readOf(f).doubts"
                      :key="x.kind"
                      class="text-status-warn-fg"
                    >
                      <WholeText :text="doubtWords(f, x)" />
                    </p>
                    <label class="flex items-start gap-2">
                      <input
                        :id="id(f, 'sure')"
                        type="checkbox"
                        class="mt-1 rates-scroll"
                        :checked="isSure(f)"
                        :data-test="`rates-sure-${f.key}`"
                        @change="
                          setSure(
                            f,
                            ($event.target as HTMLInputElement).checked
                          )
                        "
                      />
                      <span>{{ t('rates.sure') }}</span>
                    </label>
                  </div>
                  <template v-if="readOf(f).rate">
                    <div
                      v-if="draft.own[f.key] !== undefined"
                      class="space-y-1"
                    >
                      <label :for="id(f, 'source')">{{
                        t('rates.source.day')
                      }}</label>
                      <Input
                        :id="id(f, 'source')"
                        :model-value="draft.own[f.key] ?? ''"
                        @update:model-value="draft.own[f.key] = $event"
                        size="sm"
                        class="rates-scroll"
                        autocomplete="off"
                        :maxlength="SOURCE_MAX"
                        :aria-invalid="!!sourceProblem(f)"
                        :data-test="`rates-own-${f.key}`"
                      />
                      <button
                        type="button"
                        class="link"
                        :data-test="`rates-own-drop-${f.key}`"
                        @click="closeSource(f)"
                      >
                        {{ t('rates.source.sameAgain') }}
                      </button>
                    </div>
                    <p v-else class="text-text-muted">
                      <span
                        v-if="readOf(f).source"
                        class="wrap-anywhere"
                        :data-test="`rates-source-of-${f.key}`"
                        ><WholeText :text="readOf(f).source" />{{ ' ' }}</span
                      ><button
                        :id="id(f, 'source-open')"
                        type="button"
                        class="link"
                        :data-test="`rates-own-open-${f.key}`"
                        @click="openSource(f)"
                      >
                        {{ t('rates.source.another') }}
                      </button>
                    </p>
                    <FieldError v-if="sourceProblem(f)" field="source">{{
                      sourceProblem(f)
                    }}</FieldError>
                  </template>
                </div>
              </div>
              <VndRateDocs
                class="lg:flex-1 lg:pt-2"
                :docs="f.docs"
                :books-currency="booksCurrency"
              />
            </div>
            <fieldset
              v-for="a in d.asks"
              :key="docKey(a)"
              class="space-y-1 text-sm"
              :data-test="`rates-ask-${docKey(a)}`"
            >
              <legend>
                <WholeText
                  :text="t('rates.ask', { document: a.referenceName })"
                />
              </legend>
              <VndRateDocs
                v-if="!draft.sides[docKey(a)]"
                :docs="[a]"
                :books-currency="booksCurrency"
              />
              <div class="flex flex-wrap gap-x-4 gap-y-1">
                <label
                  v-for="s in ['in', 'out'] as const"
                  :key="s"
                  class="flex items-center gap-2"
                >
                  <input
                    type="radio"
                    :name="`rates-side-${docKey(a)}`"
                    :checked="draft.sides[docKey(a)] === s"
                    :data-test="`rates-side-${s}-${docKey(a)}`"
                    @change="pickSide(docKey(a), s)"
                  />
                  <span>{{ t(`rates.side.${s}`) }}</span>
                </label>
              </div>
            </fieldset>
          </template>
          <VndRateDocs
            v-if="!owner || !draft.method"
            class="pt-2"
            :docs="d.docs"
            :books-currency="booksCurrency"
          />
        </div>
      </li>
    </ul>
    <p
      v-if="shown.length < days.length"
      class="flex flex-wrap items-center gap-3 text-sm"
    >
      <Button
        id="rates-more"
        variant="outline"
        size="sm"
        data-test="rates-more"
        @click="more"
        >{{
          t('rates.more', {
            count: String(Math.min(STEP, days.length - shown.length)),
          })
        }}</Button
      >
      <span class="text-text-muted">{{
        t('rates.daysShown', {
          shown: String(shown.length),
          total: String(days.length),
        })
      }}</span>
    </p>
  </div>
</template>

<style>
/* A field reached by the keyboard stops above the fixed Save bar. */
.rates-scroll {
  scroll-margin-bottom: 10rem;
}
</style>
