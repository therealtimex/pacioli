<script setup lang="ts">
/**
 * Issue 277, part 1b: under the result of the corporate income tax return,
 * what this return takes off for earlier losses, or why nothing. The owner
 * enters once what the returns of the five years before showed; [C3a], the tax
 * and appendix 03-2 follow. Closed to one line until it is needed. The owner's
 * only, signed in: `citReturnChoices.earlierReturns` on POST
 * /api/approvals/settings; others read what is saved.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { earlierStopWords } from '../../../agent-tools/earlierReturnsWords';
import { formatUnits, parseUnits } from '../../../agent-tools/decimal';
import type { CitReturn } from '../lib/citReturn';
import { ownerAct } from '../lib/companies';
import {
  checksOf,
  EARLIER_QUESTIONS,
  inputOf,
  isProfit,
  lossesFor,
  OLDER,
  previewOf,
  resultOfTyped,
  typedOf,
  unreadOf,
  type EarlierStop,
  type TypedEntry,
  type TypedYear,
} from '../lib/earlierReturns';
import { amt, day } from '../lib/format';
import { wordsIn } from '../lib/household';
import { formatAmount } from '../lib/money';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import EarlierLossesTable from './EarlierLossesTable.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  ret: CitReturn;
  owner: boolean;
  /** Only the gallery's and tests': the form open, with this in it. */
  typed?: TypedEntry;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const ID = 'earlier-returns';
const FIELDS = ['c1', 'c2'] as const;
const money = (v: string) => amt(v, 'VND');
const saved = computed(() => props.ret.earlierReturns ?? null);
const isLossYear = computed(() => !!props.ret.loss);
const profit = computed(() =>
  String(props.ret.indicators.find((i) => i.id === 'C1')?.value ?? '0')
);

const isOpen = ref(!!props.typed);
const form = ref<TypedEntry>(
  props.typed ?? typedOf(props.ret.year, saved.value?.entry, session.lang)
);
const preview = computed(() =>
  previewOf(props.ret.year, profit.value, form.value)
);
const checks = computed(() => checksOf(form.value));
const problems = ref<string[]>([]);
const isAsked = ref(false);
const sending = ref(false);
const error = ref('');
const notice = ref(false);
// What was confirmed is what was typed then.
watch(
  form,
  () => {
    isAsked.value = false;
    if (problems.value.length) problems.value = unreadOf(form.value);
  },
  { deep: true }
);
watch(
  () => props.ret.year,
  () => close()
);

const stopText = (s: EarlierStop) =>
  wordsIn(
    earlierStopWords(s, (units, lang) =>
      `${formatAmount(formatUnits(units, 0), 0, lang)} đồng`
    ),
    session.lang
  );
/** The saved reasons, with their amounts as numbers again. */
const savedStops = computed(() =>
  (saved.value?.stops ?? []).map((s) =>
    stopText({
      ...s,
      ...(s.amount ? { amount: parseUnits(s.amount) ?? 0n } : {}),
    } as EarlierStop)
  )
);
const openWords = computed(() => {
  const { years, questions } = preview.value.open;
  return [
    ...(years.length
      ? [t('earlierReturns.openYears', { years: years.join(', ') })]
      : []),
    ...(questions.length
      ? [
          t('earlierReturns.openQuestions', {
            list: questions
              .map((q) => String(EARLIER_QUESTIONS.indexOf(q) + 1))
              .join(', '),
          }),
        ]
      : []),
  ];
});
const checkWords = (c: (typeof checks.value)[number]) =>
  c.kind === 'together'
    ? t('earlierReturns.check.together', {
        amount: money(c.total),
        year: String(c.year),
      })
    : t('earlierReturns.check.overLoss', {
        took: money(c.took),
        loss: money(c.loss),
        of: c.of,
      });
function resultWords(y: TypedYear): string {
  const net = resultOfTyped(y);
  if (net === null) return '';
  const kind = net === '0' ? 'none' : isProfit(y) ? 'profit' : 'loss';
  const after = y.c2.trim() && !/^0+$/.test(y.c2.trim()) ? 'After' : '';
  return t(`earlierReturns.result.${kind}${kind === 'none' ? '' : after}`, {
    amount: money(net.replace('-', '')),
  });
}
const lossName = (of: string) =>
  of === OLDER
    ? t('earlierReturns.older', { year: String(props.ret.year - 5) })
    : t('earlierReturns.lossOf', { year: of });
const idOf = (field: string) => `${ID}-${field.replace(/\./g, '-')}`;
const isBad = (field: string) => problems.value.includes(field);

async function open() {
  form.value = typedOf(props.ret.year, saved.value?.entry, session.lang);
  problems.value = [];
  error.value = '';
  notice.value = false;
  isOpen.value = true;
  await nextTick();
  document.getElementById(`${ID}-form-title`)?.focus();
}
function close() {
  isOpen.value = false;
  problems.value = [];
  isAsked.value = false;
  error.value = '';
}
async function cancel() {
  close();
  await nextTick();
  document.getElementById(`${ID}-enter`)?.focus();
}
async function save() {
  if (sending.value) return;
  error.value = '';
  problems.value = unreadOf(form.value);
  if (problems.value.length) {
    await nextTick();
    document.getElementById(idOf(problems.value[0]))?.focus();
    return;
  }
  if (checks.value.length && !isAsked.value) {
    isAsked.value = true;
    await nextTick();
    document.getElementById(`${ID}-checks`)?.focus();
    return;
  }
  sending.value = true;
  try {
    await api.setApprovalSettings(token(), {
      citReturnChoices: {
        year: String(props.ret.year),
        earlierReturns: inputOf(form.value),
      },
      ...ownerAct(session.name, t('earlierReturns.reason')),
    });
    close();
    notice.value = true;
    emit('saved');
    await nextTick();
    document.getElementById(`${ID}-title`)?.focus();
  } catch (err) {
    error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <section
    class="space-y-2"
    :class="saved ? '' : 'no-print'"
    :aria-labelledby="`${ID}-title`"
    data-test="earlier-returns"
  >
    <h2 :id="`${ID}-title`" class="text-lg font-semibold" tabindex="-1">
      {{ t('earlierReturns.title') }}
    </h2>
    <Alert v-if="notice" tone="ok" data-test="earlier-returns-saved">{{
      t('earlierReturns.saved')
    }}</Alert>

    <p v-if="isLossYear" data-test="earlier-returns-loss-year">
      {{ t('earlierReturns.lossYear') }}
    </p>
    <template v-else-if="saved && savedStops.length">
      <p class="font-semibold" data-test="earlier-returns-stopped">
        {{ t('earlierReturns.stopped') }}
      </p>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="(s, k) in savedStops" :key="k">{{ s }}</li>
      </ul>
    </template>
    <template v-else-if="saved">
      <p class="font-semibold" data-test="earlier-returns-taken">
        {{ t('earlierReturns.taken', { amount: money(saved.taken ?? '0') }) }}
      </p>
      <EarlierLossesTable :lines="saved.lines" :taken="saved.taken ?? '0'" />
      <p class="text-sm" data-test="earlier-returns-books">
        {{ t('earlierReturns.books', { year: String(ret.year) }) }}
      </p>
    </template>
    <p v-else-if="!isOpen">{{ t('earlierReturns.invite') }}</p>

    <template v-if="saved">
      <p class="text-sm text-text-muted" data-test="earlier-returns-by">
        {{
          t('earlierReturns.by', {
            name: saved.savedBy,
            date: saved.savedOn ? day(saved.savedOn) : '',
          })
        }}
      </p>
      <details v-if="!isOpen" class="text-sm">
        <summary class="cursor-pointer">
          {{ t('earlierReturns.entry') }}
        </summary>
        <ul class="mt-1 space-y-1" data-test="earlier-returns-entry">
          <li
            v-for="y in typedOf(ret.year, saved.entry, session.lang).years"
            :key="y.year"
          >
            {{ y.year }}:
            <template v-if="y.filed === 'filed'">
              {{ resultWords(y)
              }}{{ y.isExempt ? `, ${t('earlierReturns.exemptShort')}` : '' }}
              <span
                v-for="(v, loss) in y.took"
                :key="loss"
                class="block pl-5 text-text-muted"
                >{{ lossName(String(loss)) }}: {{ v }}</span
              >
            </template>
            <template v-else>{{
              t(`earlierReturns.filed.${y.filed || 'unknown'}`)
            }}</template>
          </li>
        </ul>
      </details>
    </template>

    <p
      v-if="!owner && !isLossYear"
      class="text-sm text-text-muted"
      data-test="earlier-returns-not-owner"
    >
      {{ t('earlierReturns.notOwner') }}
    </p>
    <Button
      v-else-if="owner && !isLossYear && !isOpen"
      :id="`${ID}-enter`"
      type="button"
      variant="outline"
      class="no-print"
      data-test="earlier-returns-enter"
      @click="open"
      >{{ t(saved ? 'earlierReturns.change' : 'earlierReturns.enter') }}</Button
    >

    <form
      v-if="isOpen && owner && !isLossYear"
      class="no-print space-y-6"
      novalidate
      data-test="earlier-returns-form"
      @submit.prevent="save"
    >
      <div class="space-y-3">
        <h3 :id="`${ID}-form-title`" class="font-semibold" tabindex="-1">
          {{ t('earlierReturns.step1') }}
        </h3>
        <HelpText>{{ t('earlierReturns.step1Help') }}</HelpText>
        <Card
          v-for="y in form.years"
          :key="y.year"
          as="div"
          class="space-y-3 p-3"
          :data-year="y.year"
        >
          <fieldset class="min-w-0 space-y-3">
            <legend
              class="
                sticky
                top-0
                z-10
                w-full
                py-1
                font-semibold
                bg-surface
                sm:static
              "
            >
              {{ t('earlierReturns.returnFor', { year: String(y.year) }) }}
            </legend>
            <div class="flex flex-col gap-2">
              <label
                v-for="f in ['filed', 'none', 'suspended', 'unknown']"
                :key="f"
                class="flex items-start gap-2 text-sm"
              >
                <input
                  v-model="y.filed"
                  type="radio"
                  class="mt-1"
                  :name="`${ID}-${y.year}`"
                  :value="f"
                  :data-test="`earlier-${y.year}-${f}`"
                />
                {{ t(`earlierReturns.filed.${f}`) }}
              </label>
            </div>
            <template v-if="y.filed === 'filed'">
              <div class="grid gap-3 sm:grid-cols-2">
                <div v-for="f in FIELDS" :key="f">
                  <Label :for="idOf(`${y.year}.${f}`)">{{
                    t(`earlierReturns.${f}`)
                  }}</Label>
                  <Input
                    :id="idOf(`${y.year}.${f}`)"
                    v-model="y[f]"
                    :inputmode="f === 'c1' ? 'text' : 'numeric'"
                    autocomplete="off"
                    :aria-invalid="isBad(`${y.year}.${f}`) ? true : undefined"
                    :aria-describedby="`${idOf(`${y.year}.${f}`)}-help`"
                  />
                  <HelpText :id="`${idOf(`${y.year}.${f}`)}-help`">{{
                    t(`earlierReturns.${f}Help`)
                  }}</HelpText>
                  <FieldError
                    v-if="isBad(`${y.year}.${f}`)"
                    :field="`${y.year}.${f}`"
                    >{{ t(`earlierReturns.problem.${f}`) }}</FieldError
                  >
                </div>
              </div>
              <label class="flex items-start gap-2 text-sm">
                <input v-model="y.isExempt" type="checkbox" class="mt-1" />
                {{ t('earlierReturns.exempt') }}
              </label>
              <p
                class="text-sm font-medium"
                aria-live="polite"
                :data-test="`earlier-${y.year}-result`"
              >
                {{ resultWords(y) }}
              </p>
              <fieldset v-if="isProfit(y)" class="min-w-0 space-y-2">
                <legend class="text-sm font-medium">
                  {{ t('earlierReturns.took') }}
                </legend>
                <div class="grid gap-3 sm:grid-cols-2">
                  <div v-for="of in lossesFor(form, y)" :key="of">
                    <Label :for="idOf(`${y.year}.took.${of}`)">{{
                      lossName(of)
                    }}</Label>
                    <Input
                      :id="idOf(`${y.year}.took.${of}`)"
                      v-model="y.took[of]"
                      inputmode="numeric"
                      autocomplete="off"
                      :aria-invalid="
                        isBad(`${y.year}.took.${of}`) ? true : undefined
                      "
                    />
                    <FieldError
                      v-if="isBad(`${y.year}.took.${of}`)"
                      :field="`${y.year}.took.${of}`"
                      >{{ t('earlierReturns.problem.c2') }}</FieldError
                    >
                  </div>
                </div>
              </fieldset>
            </template>
          </fieldset>
        </Card>
      </div>

      <div class="space-y-3">
        <h3 class="font-semibold">{{ t('earlierReturns.step2') }}</h3>
        <fieldset
          v-for="(q, k) in EARLIER_QUESTIONS"
          :key="q"
          class="min-w-0 space-y-1"
          :data-question="q"
        >
          <legend class="text-sm">
            {{ k + 1 }}.
            {{
              t(`earlierReturns.question.${q}`, {
                from: String(ret.year - 5),
                to: String(ret.year),
              })
            }}
          </legend>
          <div class="flex flex-wrap gap-x-6 gap-y-1">
            <label
              v-for="a in ['yes', 'no', 'unknown']"
              :key="a"
              class="flex items-start gap-2 text-sm"
            >
              <input
                v-model="form.answers[q]"
                type="radio"
                class="mt-1"
                :name="`${ID}-${q}`"
                :value="a"
                :data-test="`earlier-${q}-${a}`"
              />
              {{ t(`earlierReturns.answer.${a}`) }}
            </label>
          </div>
        </fieldset>
      </div>

      <div class="space-y-2" data-test="earlier-returns-preview">
        <h3 class="font-semibold">{{ t('earlierReturns.step3') }}</h3>
        <p class="text-sm text-text-muted">{{ t('earlierReturns.preview') }}</p>
        <template v-if="openWords.length || preview.stops.length">
          <p class="font-semibold">{{ t('earlierReturns.stopped') }}</p>
          <ul class="list-disc space-y-1 pl-5 text-sm">
            <li v-for="s in preview.stops" :key="stopText(s)">
              {{ stopText(s) }}
            </li>
            <li v-for="w in openWords" :key="w">{{ w }}</li>
          </ul>
        </template>
        <p v-else-if="!preview.lines.length" class="text-sm">
          {{ t('earlierReturns.noLoss') }}
        </p>
        <EarlierLossesTable
          v-else
          :lines="preview.lines"
          :taken="preview.taken"
        />
      </div>

      <div class="space-y-3">
        <div
          v-if="isAsked"
          :id="`${ID}-checks`"
          tabindex="-1"
          class="space-y-1 text-sm"
          data-test="earlier-returns-checks"
        >
          <p v-for="(c, k) in checks" :key="k">{{ checkWords(c) }}</p>
        </div>
        <Alert v-if="error" tone="error" data-test="earlier-returns-error">{{
          error
        }}</Alert>
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="sending"
            data-test="earlier-returns-save"
            >{{
              t(isAsked ? 'earlierReturns.saveAsFiled' : 'earlierReturns.save')
            }}</Button
          >
          <Button
            type="button"
            variant="outline"
            data-test="earlier-returns-cancel"
            @click="cancel"
            >{{ t('earlierReturns.cancel') }}</Button
          >
        </div>
        <HelpText>{{ t('earlierReturns.yours') }}</HelpText>
      </div>
    </form>
  </section>
</template>
