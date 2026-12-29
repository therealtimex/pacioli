<script setup lang="ts">
/**
 * Issue 403: the figures of a VAT return as the owner filed it. What Pacioli
 * shows stands beside each one, and the difference in words right before the
 * one button that saves. Nothing is filled in for the owner.
 */
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import {
  besideFiled,
  dongOf,
  furtherKind,
  typedDong,
  type FiledFigures,
  type FiledLine,
  type VatFiledBody,
  type VatFiledPage,
} from '../lib/vatFiled';
import {
  askFor,
  ASKED_LINES,
  emptyFor,
  keyOf,
  sumsOf,
  toExplain,
  type AskedLine,
  type FiledAnswers,
  type FiledPart,
} from '../lib/vatFiledFor';
import VatFiledCounted from './VatFiledCounted.vue';
import VatFiledFor from './VatFiledFor.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  page: VatFiledPage;
  /** The first record, a further return, or a mistake in the last record. */
  mode: 'first' | 'further' | 'corrected';
  /** Issue 419: only gives the figures; another act saves them. */
  collect?: boolean;
  /** Issue 455: [37] and [38] as the owner stated them on this page. */
  stated?: { '37'?: string; '38'?: string };
}>();
const emit = defineEmits<{
  (e: 'saved'): void;
  (e: 'collected', body: VatFiledBody): void;
  (e: 'cancel'): void;
  /** The books changed meanwhile: read what stands beside again. */
  (e: 'changed'): void;
}>();

const money = (n: bigint) => `${amt(String(n), 'VND')} đồng`;
const fmt = (n: bigint) => new Intl.NumberFormat(session.lang).format(n);
const id = (...x: string[]) => ['vat-filed', props.page.period, ...x].join('-');

const was = props.mode === 'corrected' ? props.page.record : null;
const text = reactive<Record<FiledLine, string>>({
  '40': '',
  '40b': '',
  '43': '',
  '42': '',
  '24a': '',
  '37': '',
  '38': '',
});
for (const [line, v] of Object.entries(was?.figures ?? {}))
  text[line as FiledLine] = fmt(dongOf(v));
/** [22] as filed, only where the books can't say it (issue 419). */
const text22 = ref('');
const filedOn = ref(was?.filedOn ?? '');
const moved = ref(false);
/** Lines that few returns have: asked for only when the owner says so. */
const has = reactive({
  '42': dongOf(was?.figures['42']) > 0n,
  '40b': dongOf(was?.figures['40b']) > 0n,
  earlier:
    dongOf(was?.figures['37']) > 0n ||
    dongOf(was?.figures['38']) > 0n ||
    dongOf(props.stated?.['37']) > 0n ||
    dongOf(props.stated?.['38']) > 0n,
});
const tried = ref(false);
const saving = ref(false);
const error = ref('');

const beside = computed(() =>
  props.mode === 'corrected' ? props.page.then : props.page.now
);
const only43 = computed(() => props.page.only43 || !beside.value);
const kind = computed(() =>
  props.mode === 'further'
    ? furtherKind(props.page, filedOn.value, moved.value)
    : props.mode
);
const late = computed(
  () =>
    props.mode === 'further' &&
    !props.page.record?.first &&
    !!props.page.dueOn &&
    filedOn.value > props.page.dueOn
);

/** The lines asked for. `rows` has the order on the page. */
const lines = computed((): FiledLine[] => {
  if (only43.value) return ['43'];
  const a = beside.value!.asks;
  return [
    ...(a['24a'] ? (['24a'] as const) : []),
    ...(a['37'] || has.earlier ? (['37'] as const) : []),
    ...(a['38'] || has.earlier ? (['38'] as const) : []),
    '40',
    ...(has['40b'] ? (['40b'] as const) : []),
    '43',
    ...(has['42'] ? (['42'] as const) : []),
  ];
});
/** The lines, with each checkbox right before the ones that it asks for. */
const BOXES = [
  { has: 'earlier', test: 'earlier', says: 'vatFiled.hasEarlier' },
  { has: '42', test: 'refund', says: 'vatFiled.hasRefund' },
  { has: '40b', test: 'project', says: 'vatFiled.hasProject' },
] as const;
type Box = (typeof BOXES)[number];
const rows = computed((): { key: string; line?: FiledLine; box?: Box }[] => {
  const row = (l: FiledLine) => ({ key: l, line: l });
  if (only43.value) return lines.value.map(row);
  const a = beside.value!.asks;
  const boxOf = (l: FiledLine): Box['has'] | null => {
    if (l === '42' || l === '40b') return l;
    return (l === '37' || l === '38') && !a[l] ? 'earlier' : null;
  };
  return [
    ...lines.value.filter((l) => !boxOf(l)).map(row),
    ...BOXES.filter((b) => b.has !== 'earlier' || !a['37'] || !a['38']).flatMap(
      (b) => [
        { key: `has-${b.has}`, box: b },
        ...lines.value.filter((l) => boxOf(l) === b.has).map(row),
      ]
    ),
  ];
});
const label = (l: FiledLine) => t(`vatFiled.line.${l}`);
const typed = computed(
  () =>
    Object.fromEntries(
      lines.value.map((l) => [l, typedDong(text[l], l === '24a')])
    ) as Partial<Record<FiledLine, bigint | null>>
);
const asks22 = computed(() => !only43.value && !!beside.value?.asks22);
const typed22 = computed(() => typedDong(text22.value));
const wrong22 = computed(() =>
  asks22.value && typed22.value === null
    ? t(text22.value.trim() ? 'householdTax.amountBad' : 'vatFiled.needed')
    : ''
);
const own = computed(() => {
  if (!beside.value || only43.value) return null;
  if (!asks22.value) return besideFiled(beside.value.net, typed.value);
  // Nothing to compare before [22] is there.
  if (typed22.value === null) return null;
  return besideFiled(
    String(dongOf(beside.value.net) - typed22.value),
    typed.value
  );
});
/** What Pacioli has beside a line; '' where it has nothing to compare. */
function pacioli(l: FiledLine): string {
  if (l === '40' || l === '43') return own.value ? money(own.value[l]) : '';
  if (l !== '37' && l !== '38') return '';
  const named = beside.value?.asks[l];
  const stated = props.stated?.[l];
  return [
    ...(named ? [t('vatFiled.named', { amount: money(dongOf(named)) })] : []),
    ...(stated == null
      ? []
      : [t('vatFiled.stated', { amount: money(dongOf(stated)) })]),
  ].join(' ');
}
const wrong = computed(() => {
  const out: Partial<Record<FiledLine, string>> = {};
  for (const l of lines.value)
    if (typed.value[l] === null)
      out[l] = t(text[l].trim() ? 'householdTax.amountBad' : 'vatFiled.needed');
  const above = (l: FiledLine) => (typed.value[l] ?? 0n) > 0n;
  if ((above('40') || above('40b')) && (above('43') || above('42')))
    out[above('43') ? '43' : '42'] = t('vatFiled.both');
  return out;
});
const dayWrong = computed(() => {
  if (!filedOn.value) return t('vatFiled.dayNeeded');
  if (filedOn.value <= props.page.to)
    return t('vatFiled.dayEarly', { date: day(props.page.to) });
  if (filedOn.value > props.page.today) return t('vatFiled.dayLate');
  const last = props.page.record?.filedOn;
  return props.mode === 'further' && last && filedOn.value < last
    ? t('vatFiled.dayBefore', { date: day(last) })
    : '';
});
/** [40] and [43] against Pacioli's, in words. */
const differences = computed((): string[] => {
  const o = own.value;
  if (!o || typed.value['40'] == null || typed.value['43'] == null) return [];
  const now = props.mode === 'corrected' ? 'Then' : '';
  const out = (['40', '43'] as const).flatMap((l) => {
    const d = typed.value[l]! - o[l];
    if (d === 0n) return [];
    return [
      t(`vatFiled.${d < 0n ? 'less' : 'more'}${now}`, {
        line: `[${l}]`,
        amount: money(d < 0n ? -d : d),
      }),
    ];
  });
  if (out.length)
    return [...out, t('vatFiled.why'), ...(now ? [] : [t('vatFiled.notOnIt')])];
  // [40] and [43] go by what is typed for [37] and [38]: no match to speak of.
  return higher.value.length ? [] : [t(`vatFiled.same${now}`)];
});

/**
 * [37] or [38] above all that Pacioli has for it, or not as the owner stated
 * it on this page: a typing mistake, or not.
 */
const higher = computed((): string[] => {
  const most = beside.value?.most;
  const other = (['37', '38'] as const).flatMap((l) => {
    const stated = props.stated?.[l];
    if (stated == null || typed.value[l] == null) return [];
    if (typed.value[l] === dongOf(stated)) return [];
    const amount = money(dongOf(stated));
    return [t('vatFiled.statedOther', { line: `[${l}]`, amount })];
  });
  if (!most) return other;
  const above = (['37', '38'] as const).flatMap((l) => {
    const more = (typed.value[l] ?? 0n) - dongOf(most[l]);
    // Less than that is rounding, as in the return's own notice.
    if (more < 1000n) return [];
    return [t('vatFiled.higher', { line: `[${l}]`, amount: money(more) })];
  });
  return [...above, ...other];
});

/** What [37] and [38] were for: asked where the figure doesn't tell. */
const fors = reactive({ '37': emptyFor(), '38': emptyFor() });
const isAsked = (l: FiledLine): l is AskedLine => l === '37' || l === '38';
const canBe = computed(() =>
  (beside.value?.canBe ?? []).filter((x) => !x.beside)
);
const askOf = (l: AskedLine) =>
  lines.value.includes(l)
    ? askFor(l, typed.value[l], props.page, beside.value)
    : { asks: false, counted: null };
const targetOf = (l: AskedLine) =>
  toExplain(l, typed.value[l] ?? 0n, beside.value);
const listed = (l: AskedLine) => {
  const { asks, counted } = askOf(l);
  return asks || (!!counted && fors[l].changing);
};
/** The same list, with what it counts for now to look at. */
function change(l: AskedLine, parts: FiledPart[]) {
  Object.assign(fors[l], emptyFor(), { changing: true });
  for (const p of parts) fors[l].amounts[keyOf(p)] = fmt(dongOf(p.vat));
}
const unsaid = computed(() =>
  ASKED_LINES.filter(
    (l) =>
      listed(l) &&
      !fors[l].unknown &&
      !sumsOf(l, targetOf(l), canBe.value, fors[l]).done
  )
);
function answersNow(): FiledAnswers | undefined {
  const its = ASKED_LINES.filter(listed);
  if (!its.length) return undefined;
  return Object.fromEntries(
    its.map((l) => [
      l,
      fors[l].unknown
        ? null
        : sumsOf(l, targetOf(l), canBe.value, fors[l]).parts,
    ])
  );
}

async function firstWrong() {
  await nextTick();
  if (typeof document === 'undefined') return;
  document
    .getElementById(id('form'))
    ?.querySelector<HTMLElement>(
      '[aria-invalid=true], [data-unsaid=true] input'
    )
    ?.focus();
}
async function save() {
  if (saving.value) return;
  tried.value = true;
  error.value = '';
  if (
    dayWrong.value ||
    wrong22.value ||
    Object.keys(wrong.value).length ||
    unsaid.value.length
  ) {
    await firstWrong();
    return;
  }
  const figures: FiledFigures = {};
  for (const l of lines.value) figures[l] = String(typed.value[l]);
  const answers = answersNow();
  const vatFiled: VatFiledBody = {
    period: props.page.period,
    kind: kind.value,
    ...(props.page.record && props.mode !== 'first'
      ? { record: props.page.record.record }
      : {}),
    filedOn: filedOn.value,
    figures,
    ...(own.value
      ? { shown: { '40': String(own.value['40']), '43': String(own.value['43']) } }
      : {}),
    ...(asks22.value ? { carriedForwardIn: String(typed22.value) } : {}),
    ...(answers ? { answers } : {}),
    ...(late.value && moved.value ? { dueDayMoved: true } : {}),
  };
  if (props.collect) {
    emit('collected', vatFiled);
    return;
  }
  saving.value = true;
  try {
    await api.setApprovalSettings(token(), {
      vatFiled,
      ...ownerAct(session.name, t('vatFiled.reason')),
    });
    emit('saved');
  } catch (err) {
    const reason = (err as { details?: { reason?: string } }).details?.reason;
    if (reason === 'SHOWN_CHANGED') {
      error.value = t('vatFiled.changed');
      emit('changed');
    } else error.value = handleError(err);
  } finally {
    saving.value = false;
  }
}
const checkedOf = (e: Event) => (e.target as HTMLInputElement).checked;
/** What a checkbox asks for stays in view, also at the edge of a phone. */
async function choose(box: Box, on: boolean) {
  has[box.has] = on;
  await nextTick();
  if (!on || typeof document === 'undefined') return;
  const at = rows.value.findIndex((r) => r.box === box);
  const rest = rows.value.slice(at + 1);
  const next = rest.findIndex((r) => r.box);
  const last = (next < 0 ? rest : rest.slice(0, next)).pop()?.line;
  if (last)
    document.getElementById(id(last))?.scrollIntoView?.({ block: 'nearest' });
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
    data-test="vat-filed-form"
    @submit.prevent="save"
  >
    <div class="max-w-xs space-y-1">
      <Label :for="id('day')">{{ t('vatFiled.day') }}</Label>
      <DateField
        :id="id('day')"
        v-model="filedOn"
        blank-when-invalid
        :error="tried && dayWrong ? dayWrong : null"
        :aria-invalid="tried && dayWrong ? 'true' : undefined"
        data-test="vat-filed-day"
      />
    </div>
    <div
      v-if="mode === 'further' && filedOn"
      class="space-y-2 text-sm"
      data-test="vat-filed-kind"
    >
      <p>
        {{
          t(`vatFiled.kind.${kind}`, {
            date: page.dueOn ? day(page.dueOn) : '',
          })
        }}
      </p>
      <label v-if="late" class="flex items-start gap-2">
        <input
          type="checkbox"
          class="mt-1"
          :checked="moved"
          data-test="vat-filed-moved"
          @change="moved = checkedOf($event)"
        />
        <span class="min-w-0">{{ t('vatFiled.moved') }}</span>
      </label>
    </div>
    <HelpText v-if="only43">{{ t('vatFiled.only43') }}</HelpText>
    <fieldset class="space-y-3">
      <legend class="font-medium">{{ t('vatFiled.asFiled') }}</legend>
      <div
        v-if="asks22"
        class="max-w-xs space-y-1"
        data-test="vat-filed-line"
        data-line="22"
      >
        <Label :for="id('22')">{{ t('vatFiled.line.22') }}</Label>
        <Input
          :id="id('22')"
          v-model="text22"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="tried && wrong22 ? 'true' : undefined"
          data-test="vat-filed-figure"
        />
        <FieldError v-if="tried && wrong22" field="vatFiled">{{
          wrong22
        }}</FieldError>
      </div>
      <template v-for="{ key, line: l, box } in rows" :key="key">
        <div
          v-if="l"
          class="grid items-start gap-x-4 gap-y-1 sm:grid-cols-2"
          data-test="vat-filed-line"
          :data-line="l"
        >
          <div class="min-w-0 space-y-1">
            <Label :for="id(l)">{{ label(l) }}</Label>
            <Input
              :id="id(l)"
              v-model="text[l]"
              :inputmode="l === '24a' ? 'text' : 'numeric'"
              autocomplete="off"
              :aria-invalid="tried && wrong[l] ? 'true' : undefined"
              :aria-describedby="pacioli(l) ? id(l, 'beside') : undefined"
              data-test="vat-filed-figure"
            />
            <FieldError v-if="tried && wrong[l]" field="vatFiled">{{
              wrong[l]
            }}</FieldError>
          </div>
          <p
            v-if="pacioli(l)"
            :id="id(l, 'beside')"
            class="min-w-0 text-sm text-text-muted tabular-nums sm:pt-7"
            data-test="vat-filed-beside"
          >
            <template v-if="l === '40' || l === '43'"
              >{{ t(mode === 'corrected' ? 'vatFiled.then' : 'vatFiled.now') }}:
            </template>
            {{ pacioli(l) }}
          </p>
          <div
            v-if="isAsked(l) && (listed(l) || askOf(l).counted?.length)"
            class="pt-2 sm:col-span-2"
            :data-unsaid="unsaid.includes(l) ? 'true' : undefined"
          >
            <VatFiledFor
              v-if="listed(l)"
              :id="id(l, 'for')"
              :line="l"
              :target="targetOf(l)"
              :items="canBe"
              :state="fors[l]"
              :tried="tried"
            />
            <VatFiledCounted
              v-else
              :line="l"
              :parts="askOf(l).counted ?? []"
              :items="canBe"
              owner
              @change="change(l, askOf(l).counted ?? [])"
            />
          </div>
        </div>
        <label v-else-if="box" class="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            class="mt-1"
            :checked="has[box.has]"
            :data-test="`vat-filed-has-${box.test}`"
            @change="choose(box, checkedOf($event))"
          />
          <span class="min-w-0">{{ t(box.says) }}</span>
        </label>
      </template>
    </fieldset>
    <div
      v-if="higher.length || differences.length"
      class="space-y-1 text-sm font-medium tabular-nums"
      role="status"
      data-test="vat-filed-difference"
    >
      <p v-for="h in higher" :key="h" data-test="vat-filed-higher">{{ h }}</p>
      <p v-for="(d, i) in differences" :key="i">{{ d }}</p>
    </div>
    <Alert v-if="error" tone="error" data-test="vat-filed-error">{{
      error
    }}</Alert>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" :loading="saving" data-test="vat-filed-save">{{
        t(collect ? 'vatNumbers.next' : 'vatFiled.save')
      }}</Button>
      <Button
        type="button"
        variant="outline"
        data-test="vat-filed-cancel"
        @click="emit('cancel')"
        >{{ t(collect ? 'vatNumbers.back' : 'householdTax.cancel') }}</Button
      >
    </div>
  </form>
</template>
