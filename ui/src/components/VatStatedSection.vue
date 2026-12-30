<script setup lang="ts">
/**
 * Issue 455: above the return, the owner states [37] and [38] of a return
 * that isn't recorded as filed. What Pacioli names stands beside each field;
 * the figures of the return, its paper and the tax calendar then have them.
 */
import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue';
import { periodName } from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { focusTarget } from '../lib/fctChoices';
import { day } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { dongOf, type VatFiledPage } from '../lib/vatFiled';
import { dongText } from '../lib/vatFiledFor';
import type { VatReturn } from '../lib/vatReturn';
import {
  figureOf,
  isAsNamed,
  keptOf,
  namedOf,
  refusedFor,
  resultOf,
  STATED_LINES,
  STATED_SINCE,
  sumNamed,
  type StatedLine,
} from '../lib/vatStated';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  ret: VatReturn;
  page: VatFiledPage;
  owner: boolean;
  /** Reads the return again, keeping what's shown. */
  reload: () => Promise<unknown>;
  /** A link leads to these lines: the heading takes focus, once. */
  toLines?: boolean;
  /** Figures from a link: filled in, and not saved. */
  filled?: Partial<Record<StatedLine, string>>;
}>();
const emit = defineEmits<{ (e: 'filled'): void }>();

const name = (p: string) => periodName(p, session.lang, t);
const both = <T,>(of: (line: StatedLine) => T) =>
  ({ '37': of('37'), '38': of('38') } as Record<StatedLine, T>);
const kept = computed(() => both((l) => keptOf(props.ret, l)));
const named = computed(() => both((l) => namedOf(props.ret, l)));
const stated = computed(() =>
  STATED_LINES.filter((l) => kept.value[l]?.value != null)
);
const unchecked = computed(() =>
  STATED_LINES.some((l) => kept.value[l]?.unchecked)
);
/** Recorded as filed since: this is how it came to its figures, no more. */
const isHistory = computed(() => !!props.page.record);
/** The entry is one for both lines: who, when and why are the same. */
const entry = computed(() => kept.value['37'] ?? kept.value['38']);

const open = ref(false);
const text = reactive<Record<StatedLine, string>>({ '37': '', '38': '' });
const reason = ref('');
const fromLink = ref(false);
const tried = ref(false);
const saving = ref(false);
const error = ref('');
/** For whoever helps: the code and the server's own words. */
const detail = ref('');
const saved = ref('');
const statusEl = shallowRef<HTMLElement | null>(null);
const titleEl = shallowRef<HTMLElement | null>(null);
const root = shallowRef<HTMLElement | null>(null);

const figures = computed(() => both((l) => figureOf(text[l])));
const isWrong = computed(() =>
  STATED_LINES.some((l) => figures.value[l] === undefined)
);
const isEmpty = computed(() =>
  STATED_LINES.every((l) => figures.value[l] === null)
);
/** Exactly what is named: then the page says so, and no reason is asked. */
const asNamed = computed(() =>
  STATED_LINES.every((l) => {
    const f = figures.value[l];
    return f == null || isAsNamed(f, named.value[l]);
  })
);
const result = computed(() =>
  isWrong.value
    ? null
    : resultOf(props.page, props.ret, {
        '37': figures.value['37'] ?? null,
        '38': figures.value['38'] ?? null,
      })
);
const namedWords = (l: StatedLine) => {
  const x = named.value[l];
  const sum = sumNamed(x);
  return [
    sum > 0n
      ? t('vatStated.named', {
          amount: dongText(sum),
          periods: (x?.amounts ?? []).map((a) => name(a.period)).join(', '),
        })
      : t('vatStated.namedNone'),
    ...(x?.undecided ? [t('vatStated.undecided')] : []),
  ].join(' ');
};
/** What has changed since it was stated, one sentence a period. */
const changed = computed(() =>
  stated.value.flatMap((l) =>
    (['more', 'new', 'less', 'gone'] as const).flatMap((kind) =>
      (kept.value[l]?.since?.[kind] ?? []).map((a) =>
        t(
          kind === 'more' || kind === 'new'
            ? 'vatStated.since.more'
            : `vatStated.since.less${l}`,
          {
            line: `[${l}]`,
            amount: dongText(dongOf(a.amount)),
            period: name(a.period),
          }
        )
      )
    )
  )
);
/** Less than named: it comes back on the next return (issue 455, S3-3). */
const leavesOut = computed(() =>
  stated.value.filter(
    (l) => dongOf(kept.value[l]?.value) < sumNamed(named.value[l])
  )
);
const sums = computed(() =>
  stated.value.map((l) => ({
    line: l,
    label: t(`vatFiled.line.${l}`),
    then: dongText(sumNamed(kept.value[l]?.namedThen?.[0] ?? null)),
    now: dongText(sumNamed(named.value[l])),
    amount: dongText(dongOf(kept.value[l]?.value)),
  }))
);

async function focusOn(selector: string) {
  await nextTick();
  if (typeof document === 'undefined') return;
  root.value?.querySelector<HTMLElement>(selector)?.focus();
}
async function begin(filled?: Partial<Record<StatedLine, string>>) {
  const show = new Intl.NumberFormat(session.lang);
  for (const l of STATED_LINES) {
    // A line that the link hasn't stays as it is stated.
    const v = filled?.[l] ?? kept.value[l]?.value;
    text[l] = v == null ? '' : show.format(dongOf(v));
  }
  // The owner's own reason stays with a line that they gave it for.
  const isKept = STATED_LINES.every(
    (l) => !filled?.[l] || isAsNamed(dongOf(filled[l]), named.value[l])
  );
  reason.value = isKept ? entry.value?.reason ?? '' : '';
  if (reason.value === t('vatStated.asNamed')) reason.value = '';
  fromLink.value = !!filled;
  tried.value = false;
  error.value = detail.value = '';
  saved.value = '';
  open.value = true;
  await focusOn('input');
}
function close() {
  open.value = false;
  if (fromLink.value) emit('filled');
  fromLink.value = false;
}
watch(
  () => [props.ret.period, props.filled] as const,
  ([, filled]) => {
    open.value = false;
    saved.value = '';
    if (props.owner && !isHistory.value && filled && Object.keys(filled).length)
      void begin(filled);
  },
  { immediate: true }
);
watch(
  () => [props.ret.period, props.toLines] as const,
  async ([, isAsked]) => {
    if (!isAsked) return;
    await nextTick();
    focusTarget(titleEl.value);
    emit('filled');
  },
  { immediate: true }
);

async function send(lines: Record<StatedLine, string | null>, why: string) {
  if (saving.value) return;
  saving.value = true;
  error.value = detail.value = '';
  const isNone = STATED_LINES.every((l) => lines[l] === null);
  try {
    await api.setApprovalSettings(token(), {
      vatLines: {
        period: props.ret.period,
        lines,
        ...(!isNone && asNamed.value ? { asNamed: true } : {}),
      },
      ...ownerAct(session.name, why),
    });
    await props.reload();
    close();
    saved.value = t(isNone ? 'vatStated.takenBack' : 'vatStated.saved');
    await nextTick();
    focusTarget(statusEl.value);
  } catch (err) {
    const why = refusedFor(err);
    error.value = why ? t(why.key) : handleError(err);
    detail.value = why?.detail ?? '';
    // What is named beside the fields can be another amount now.
    if (why?.isStale) await props.reload();
  } finally {
    saving.value = false;
  }
}
async function save() {
  tried.value = true;
  if (isWrong.value || isEmpty.value || (!asNamed.value && !reason.value.trim())) {
    await focusOn('[aria-invalid=true], input');
    return;
  }
  await send(
    both((l) => {
      const f = figures.value[l];
      return f == null ? null : String(f);
    }),
    asNamed.value ? t('vatStated.asNamed') : reason.value
  );
}
const takeBack = () =>
  send({ '37': null, '38': null }, t('vatStated.takeBack'));
</script>

<template>
  <Card
    v-if="(owner && !isHistory) || stated.length || unchecked"
    class="space-y-3 p-4"
    aria-labelledby="vat-stated-title"
    data-test="vat-stated"
  >
    <div ref="root" class="space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div class="min-w-0 space-y-1">
          <h2
            id="vat-stated-title"
            ref="titleEl"
            class="font-semibold"
            tabindex="-1"
          >
            {{ t('vatStated.title') }}
          </h2>
          <template v-if="!open">
            <Alert
              v-if="unchecked"
              tone="warn"
              data-test="vat-stated-unchecked"
              >{{ t('vatStated.unchecked') }}</Alert
            >
            <template v-else-if="stated.length">
              <p
                v-for="x in sums"
                :key="x.line"
                class="text-sm tabular-nums"
                data-test="vat-stated-line"
              >
                {{ x.label }}: <span class="font-medium">{{ x.amount }}</span>
              </p>
              <p
                v-if="isHistory"
                class="text-sm"
                data-test="vat-stated-history"
              >
                {{ t('vatStated.history') }}
              </p>
              <p class="text-sm text-text-muted" data-test="vat-stated-by">
                {{
                  t('vatStated.by', {
                    who: entry?.by ?? '',
                    date: entry?.savedOn ? day(entry.savedOn) : '',
                    reason: entry?.reason ?? '',
                  })
                }}
              </p>
            </template>
            <p v-else class="text-sm" data-test="vat-stated-none">
              {{ t('vatStated.none') }}
              <template v-if="STATED_LINES.some((l) => named[l])">{{
                t('vatStated.noneNamed')
              }}</template>
            </p>
          </template>
        </div>
        <Button
          v-if="owner && !open && !isHistory"
          variant="outline"
          size="sm"
          data-test="vat-stated-open"
          @click="begin()"
          >{{
            t(
              changed.length
                ? 'vatStated.review'
                : stated.length || unchecked
                ? 'vatStated.change'
                : 'vatStated.state'
            )
          }}</Button
        >
      </div>

      <template v-if="!open && stated.length && !unchecked && !isHistory">
        <Alert v-if="changed.length" tone="warn" data-test="vat-stated-changed">
          <p v-for="(c, i) in changed" :key="i">{{ c }}</p>
          <p v-for="x in sums" :key="x.line" class="tabular-nums">
            {{
              t('vatStated.thenNow', {
                line: `[${x.line}]`,
                then: x.then,
                now: x.now,
              })
            }}
          </p>
        </Alert>
        <p v-if="leavesOut.length" class="text-sm" data-test="vat-stated-less">
          {{ t('vatStated.leftOut') }}
          <template v-if="leavesOut.includes('38')">{{
            t('vatStated.leftOutBill')
          }}</template>
        </p>
        <p
          v-if="stated.some((l) => dongOf(kept[l]?.value) > 0n)"
          class="text-sm text-text-muted"
          data-test="vat-stated-older"
        >
          {{ t('vatStated.older', { version: STATED_SINCE }) }}
        </p>
      </template>

      <form
        v-if="open"
        class="space-y-4"
        novalidate
        data-test="vat-stated-form"
        @submit.prevent="save"
      >
        <Alert v-if="fromLink" tone="info" data-test="vat-stated-link">{{
          t('vatStated.notSaved')
        }}</Alert>
        <p id="vat-stated-hint" class="text-sm text-text-muted">
          {{ t('vatStated.hint') }}
        </p>
        <div
          v-for="l in STATED_LINES"
          :key="l"
          class="grid items-start gap-x-4 gap-y-1 sm:grid-cols-2"
          data-test="vat-stated-field"
          :data-line="l"
        >
          <div class="min-w-0 space-y-1">
            <Label :for="`vat-stated-${l}`">{{
              t(`vatFiled.line.${l}`)
            }}</Label>
            <Input
              :id="`vat-stated-${l}`"
              v-model="text[l]"
              inputmode="numeric"
              autocomplete="off"
              :aria-invalid="
                tried && (figures[l] === undefined || isEmpty)
                  ? 'true'
                  : undefined
              "
              :aria-describedby="`vat-stated-hint vat-stated-${l}-named`"
              data-test="vat-stated-figure"
            />
            <FieldError
              v-if="tried && figures[l] === undefined"
              field="vatStated"
              >{{ t('vatStated.wrong') }}</FieldError
            >
          </div>
          <div class="min-w-0 space-y-1 text-sm sm:pt-7">
            <p
              :id="`vat-stated-${l}-named`"
              class="text-text-muted tabular-nums"
              data-test="vat-stated-named"
            >
              {{ namedWords(l) }}
            </p>
            <Button
              v-if="
                sumNamed(named[l]) > 0n && figures[l] !== sumNamed(named[l])
              "
              type="button"
              variant="outline"
              size="sm"
              data-test="vat-stated-take"
              @click="
                text[l] = new Intl.NumberFormat(session.lang).format(
                  sumNamed(named[l])
                )
              "
              >{{ t('vatStated.take', { line: `[${l}]` }) }}</Button
            >
          </div>
        </div>
        <FieldError v-if="tried && isEmpty" field="vatStated">{{
          t('vatStated.empty')
        }}</FieldError>
        <div
          v-if="!isEmpty && !isWrong && !asNamed"
          class="space-y-1"
          data-test="vat-stated-reason"
        >
          <Label for="vat-stated-reason">{{ t('vatStated.reason') }}</Label>
          <Input
            id="vat-stated-reason"
            v-model="reason"
            autocomplete="off"
            :aria-invalid="tried && !reason.trim() ? 'true' : undefined"
          />
          <FieldError v-if="tried && !reason.trim()" field="vatStated">{{
            t('vatStated.reasonMissing')
          }}</FieldError>
        </div>
        <div
          v-if="result && !isEmpty"
          class="space-y-1 text-sm"
          aria-live="polite"
          data-test="vat-stated-result"
        >
          <p class="font-medium">{{ t('vatStated.result') }}</p>
          <p v-for="r in result" :key="r.id" class="tabular-nums">
            {{ t(`vatStated.line.${r.id}`) }}: {{ dongText(r.value) }}
          </p>
        </div>
        <Alert v-if="error" tone="error" data-test="vat-stated-error">
          <p>{{ error }}</p>
          <p v-if="detail" class="pt-2 text-xs break-words">
            {{ t('till.notRecorded.support') }}: {{ detail }}
          </p>
        </Alert>
        <div class="flex flex-wrap gap-2">
          <Button type="submit" :loading="saving" data-test="vat-stated-save">{{
            t('vatStated.save')
          }}</Button>
          <Button
            v-if="stated.length || unchecked"
            type="button"
            variant="outline"
            :disabled="saving"
            data-test="vat-stated-take-back"
            @click="takeBack"
            >{{ t('vatStated.takeBack') }}</Button
          >
          <Button
            type="button"
            variant="outline"
            :disabled="saving"
            data-test="vat-stated-cancel"
            @click="close"
            >{{ t('householdTax.cancel') }}</Button
          >
        </div>
      </form>
      <p
        ref="statusEl"
        role="status"
        tabindex="-1"
        :class="saved ? 'text-sm' : 'sr-only'"
        data-test="vat-stated-status"
      >
        {{ saved }}
      </p>
    </div>
  </Card>
</template>
