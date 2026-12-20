<script setup lang="ts">
/**
 * Pacioli (issue 111 C2, task vn11, a preview): a fiscal year's rates for
 * its statements in VND, asked in the form's place on the forms page
 * (Product/UX 18). Fields only for what's missing, what's saved above them
 * as a short list; Change opens them all. Saving part is allowed. The owner
 * saves (POST /api/approvals/settings vndStatementRates); anyone else sees
 * what's missing, by name, to tell the owner.
 */
import { computed, nextTick, reactive, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { NO_REASON_GIVEN } from '../lib/fctTerms';
import { amt, day, num } from '../lib/format';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import {
  bodyOf,
  fieldsOf,
  gapOf,
  openingDay,
  isDoubtful,
  missingAfter,
  readBack,
  readField,
  YEAR_RATES,
} from '../lib/vndStatements';
import type {
  FieldRead,
  Span,
  StatementField,
  StatementRatesView,
  UsedStatementRate,
  VndStatementRatesBody,
} from '../lib/vndStatements';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  view: StatementRatesView;
  /** What is typed for this year, kept by the page (S3-4). */
  typed: Record<string, string>;
  changing: boolean;
}>();
const emit = defineEmits<{
  (e: 'type', key: string, text: string): void;
  (e: 'saved', actionId: string | null): void;
  (e: 'cancel'): void;
  /** Sweep 12-19 item 30: open this year's choice on the page. */
  (e: 'openYear', fromDate: string): void;
}>();

const owner = computed(() => isOwnerSignIn());
const from = computed(() => props.view.booksCurrency);
const all = computed(() => fieldsOf(props.view));
/** S3-1: the year before's, shown read-only and marked, never as fields. */
const fromBefore = computed(() =>
  all.value.filter((f) => f.saved?.fromYearBefore && !f.missing)
);
/**
 * Issue 111 C3: equity worked out from the year before's statement, listed
 * and marked; in Change a field like any other, empty: what is typed there
 * is saved and used instead.
 */
const fromStatement = computed(() =>
  props.changing
    ? []
    : all.value.filter((f) => f.saved?.fromStatement && !f.missing)
);
const asked = computed(() =>
  props.changing
    ? all.value.filter((f) => !(f.saved?.fromYearBefore && !f.missing))
    : all.value.filter((f) => f.missing)
);
/** Product/UX 20 S4: the year short of rates said once, at the first. */
const firstStop = computed(
  () => asked.value.find((f) => f.chainStops)?.key ?? null
);
/**
 * Sweep 12-19 item 30 (Product/UX 20 S4): the year the chain stops at, when
 * the page's year choice offers it, so the line can open it.
 */
const openable = (span: Span | undefined) =>
  !!span && props.view.years.some((y) => y.fromDate === span.fromDate);
const savedList = computed(() =>
  props.changing
    ? []
    : all.value.filter(
        (f) =>
          f.saved &&
          !f.missing &&
          !f.saved.fromYearBefore &&
          !f.saved.fromStatement
      )
);

const id = (f: StatementField, part = '') =>
  `vnd-${f.key.replace(/[^\w-]/g, '-')}${part ? `-${part}` : ''}`;

/* ---- the words ---- */

const yearEnd = computed(() => props.view.fiscalYear.toDate);
const yearStart = computed(() => props.view.fiscalYear.fromDate);
function labelOf(f: StatementField): string {
  if (f.input === 'spotRates')
    return t('forms.vnd.f.spotRates', { date: day(f.date), from: from.value });
  if (f.input === 'equityAtStart')
    return t('forms.vnd.f.equityAtStart', {
      account: f.account ?? '',
      date: day(yearStart.value),
    });
  return t(`forms.vnd.f.${f.input}`, {
    end: day(yearEnd.value),
    // Only the opening rate takes a start: the year before's last day.
    start: day(openingDay(yearStart.value)),
    from: from.value,
  });
}
/** A saved value as the page writes it: a rate, or đồng. */
const valueOf = (f: StatementField, v: string) =>
  f.kind === 'dong' ? amt(v, 'VND') : num(v);
/** Where a value in force comes from, beside it. */
const markOf = (u: UsedStatementRate) =>
  u.fromYearBefore
    ? t('forms.vnd.fromYearBefore')
    : u.fromStatement
    ? t('forms.vnd.fromStatement', {
        start: day(u.fromStatement.fromDate),
        end: day(u.fromStatement.toDate),
      })
    : t('forms.vnd.savedOn', { date: day(u.savedOn) });
/**
 * Issue 111 C3, in Change: equity's field says what last year's statement
 * gives, worked out (typing saves another) or beside a saved figure.
 */
const extraOf = (f: StatementField) => {
  const u = f.saved;
  if (!props.changing || !u) return '';
  if (u.fromStatement)
    return t('forms.vnd.workedOutField', {
      start: day(u.fromStatement.fromDate),
      end: day(u.fromStatement.toDate),
      dong: amt(u.value, 'VND'),
    });
  return differs(u);
};
/** Product/UX 20 S3-2: the gap to last year's end, and which way. */
const differs = (u: UsedStatementRate) => {
  if (!u.workedOut) return '';
  const g = gapOf(u.value, u.workedOut);
  return t(g.above ? 'forms.vnd.workedOutAbove' : 'forms.vnd.workedOutBelow', {
    worked: amt(u.workedOut, 'VND'),
    gap: amt(g.gap, 'VND'),
  });
};

/* ---- what is typed ---- */

/**
 * The field's text: what is typed, else (changing) the value saved, as the
 * page writes it; untouched, it changes nothing, and emptied, it clears.
 */
const textOf = (f: StatementField) =>
  props.typed[f.key] ??
  (props.changing &&
  f.saved &&
  !f.saved.fromYearBefore &&
  !f.saved.fromStatement
    ? num(f.saved.value)
    : '');

const reads = computed(
  () =>
    new Map<string, FieldRead | null>(
      asked.value.map((f) => [
        f.key,
        readField(f, props.typed[f.key], session.lang),
      ])
    )
);
const tried = ref(false);
const left = reactive<Record<string, boolean>>({});
const says = (f: StatementField) => tried.value || !!left[f.key];
const refusal = ref<{ key: string; text: string } | null>(null);
const error = ref('');

function problemOf(f: StatementField): string {
  const r = reads.value.get(f.key);
  if (!r || 'value' in r || !says(f)) return '';
  if (r.problem === 'twoWays')
    return t(f.kind === 'dong' ? 'forms.vnd.r.twoWays' : 'rates.r.twoWays', {
      grouped: num(r.grouped ?? ''),
      plain: r.grouped ?? '',
      decimal: num(r.decimal ?? ''),
    });
  if (f.kind === 'dong')
    return t(`forms.vnd.r.${r.problem}`, { example: num('25000000000') });
  return t(`rates.r.${r.problem}`, {
    example: num('25432.5'),
    currency: from.value,
  });
}
const valueRead = (f: StatementField) => {
  const r = reads.value.get(f.key);
  return r && 'value' in r ? r.value : null;
};
/** S2-3: the figure read back, from these books. */
function resultOf(f: StatementField): string {
  const v = valueRead(f);
  if (v === null) return '';
  const back = readBack(f, v);
  if (!back) return t('forms.vnd.read.dong', { dong: amt(v, 'VND') });
  if ('implied' in back)
    return t('forms.vnd.read.implied', {
      dong: amt(v, 'VND'),
      usd: amt(f.usd, from.value),
      from: from.value,
      rate: num(back.implied),
    });
  return t('forms.vnd.read.rate', {
    rate: num(v),
    from: from.value,
    usd: amt(back.usd, from.value),
    dong: amt(back.vnd, 'VND'),
  });
}

/* ---- the doubt (S3-2) ---- */

/** The year's other rates, saved and typed, and the year before's. */
function othersOf(f: StatementField | null): string[] {
  const out: string[] = [];
  for (const g of all.value) {
    if (g === f || g.kind !== 'rate') continue;
    const typed = asked.value.includes(g) ? valueRead(g) : null;
    const v = typed ?? g.saved?.value;
    if (v) out.push(v);
  }
  return out;
}
/** The rate a field's value is, or implies (equity). */
function rateOf(f: StatementField): string | null {
  const v = valueRead(f);
  if (v === null) return null;
  if (f.kind === 'rate') return v;
  const back = readBack(f, v);
  return back && 'implied' in back ? back.implied.replace(/^-/, '') : null;
}
const sure = reactive<Record<string, string | undefined>>({});
const doubtful = (f: StatementField) => {
  const r = rateOf(f);
  return !!r && isDoubtful(r, othersOf(f));
};
const isSure = (f: StatementField) =>
  !!valueRead(f) && sure[f.key] === valueRead(f);
function setSure(f: StatementField, on: boolean) {
  sure[f.key] = on ? valueRead(f) ?? undefined : undefined;
}

function type(f: StatementField, text: string) {
  emit('type', f.key, text);
  error.value = '';
  if (refusal.value?.key === f.key) refusal.value = null;
}
/** S4: Enter moves to the next field; only Save saves. */
function enter(f: StatementField) {
  const i = asked.value.indexOf(f);
  const next = asked.value[i + 1];
  left[f.key] = true;
  if (next) void focus(id(next));
}

/* ---- the save ---- */

/** Changing: what differs from what's saved; an emptied value clears it. */
const changedReads = computed(() => {
  const out = new Map<string, FieldRead | null>();
  for (const f of asked.value) {
    const r = reads.value.get(f.key) ?? null;
    if (r && 'value' in r && r.value === f.saved?.value) continue;
    out.set(f.key, r);
  }
  return out;
});
const cleared = computed(
  () =>
    new Set(
      props.changing
        ? asked.value
            .filter(
              (f) =>
                f.saved &&
                !f.saved.fromStatement &&
                props.typed[f.key] !== undefined &&
                !props.typed[f.key].trim()
            )
            .map((f) => f.key)
        : []
    )
);
const after = computed(() => missingAfter(all.value, reads.value));
const sending = ref(false);

async function focus(target: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(target)?.focus();
}

/** The field a refusal names (vndStatementRates.spotRates[1]…). */
function refusedKey(err: unknown, body: VndStatementRatesBody): string | null {
  const field = (err as { details?: { field?: unknown } })?.details?.field;
  const m =
    typeof field === 'string'
      ? /^vndStatementRates\.(\w+)(?:\[(\d+)\])?/.exec(field)
      : null;
  if (!m) return null;
  if (m[1] === 'spotRates') {
    const at = body.spotRates?.[Number(m[2])];
    return at ? `spotRates|${at.date}` : null;
  }
  if (m[1] === 'equityAtStart') {
    const at = body.equityAtStart?.[Number(m[2])];
    return at ? `equityAtStart|${at.account}` : null;
  }
  return (YEAR_RATES as readonly string[]).includes(m[1]) ? `${m[1]}|` : null;
}

async function save() {
  tried.value = true;
  error.value = '';
  refusal.value = null;
  const bad = asked.value.find(
    (f) => problemOf(f) || (doubtful(f) && !isSure(f))
  );
  if (bad) return focus(id(bad));
  const body = bodyOf(
    props.view.fiscalYear,
    asked.value,
    changedReads.value,
    cleared.value
  );
  if (Object.keys(body).length === 1) {
    error.value = t(
      props.changing ? 'forms.vnd.nothingChanged' : 'forms.vnd.nothingTyped'
    );
    return focus('vnd-rates-error');
  }
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      vndStatementRates: body,
      ...ownerAct(session.name, NO_REASON_GIVEN),
    });
    tried.value = false;
    sending.value = false;
    emit('saved', out.vndStatementRatesRequest?.actionId ?? null);
  } catch (err) {
    sending.value = false;
    const text = handleError(err);
    const key = refusedKey(err, body);
    if (key && asked.value.some((f) => f.key === key)) {
      refusal.value = { key, text };
      const f = asked.value.find((x) => x.key === key)!;
      await focus(id(f));
    } else {
      error.value = text;
      await focus('vnd-rates-error');
    }
  }
}
defineExpose({ focusFirst: () => asked.value[0] && focus(id(asked.value[0])) });
</script>

<template>
  <section
    class="space-y-4 rounded border border-border p-3 sm:p-4"
    aria-labelledby="vnd-rates-title"
    data-test="vnd-rates"
  >
    <h2 id="vnd-rates-title" class="text-base font-semibold">
      <WholeText
        :text="
          t(changing ? 'forms.vnd.changeTitle' : 'forms.vnd.askTitle', {
            start: day(yearStart),
            end: day(yearEnd),
          })
        "
      />
    </h2>
    <p class="text-sm">
      {{ t(owner ? 'forms.vnd.askIntro' : 'forms.vnd.askOwner', { from }) }}
    </p>

    <!-- What is saved, read-only; the year before's marked (S3-1). -->
    <dl
      v-if="savedList.length || fromBefore.length || fromStatement.length"
      class="text-sm space-y-1"
      data-test="vnd-rates-saved"
    >
      <div
        v-for="f in [...savedList, ...fromBefore, ...fromStatement]"
        :key="f.key"
        class="flex flex-wrap gap-x-2"
        :data-test="`vnd-saved-${f.key}`"
      >
        <dt><WholeText :text="labelOf(f)" />:</dt>
        <dd class="tnum">
          {{ valueOf(f, f.saved!.value) }}
          <span class="text-text-muted"
            ><WholeText :text="markOf(f.saved!)"
          /></span>
        </dd>
        <!-- Issue 111 C3 (LEAD-OK-C3): a saved figure that differs from
             last year's end says so; nothing is refused. -->
        <dd
          v-if="f.saved!.workedOut"
          class="w-full tnum"
          :data-test="`vnd-worked-${f.key}`"
        >
          {{ differs(f.saved!) }}
        </dd>
      </div>
    </dl>

    <!-- Someone other than the owner: what's missing, as names (S4). -->
    <ul
      v-if="!owner"
      class="list-disc pl-6 text-sm"
      data-test="vnd-rates-missing"
    >
      <li v-for="f in all.filter((x) => x.missing)" :key="f.key">
        <WholeText :text="labelOf(f)" />
      </li>
    </ul>

    <div v-else class="space-y-3">
      <div
        v-for="f in asked"
        :key="f.key"
        class="space-y-1"
        :data-test="`vnd-field-${f.key}`"
      >
        <label :for="id(f)" class="block text-sm font-medium"
          ><WholeText :text="labelOf(f)"
        /></label>
        <p
          v-if="f.input === 'equityAtStart' && f.usd"
          class="text-sm text-text-muted tnum"
        >
          <WholeText
            :text="
              t('forms.vnd.equityBooks', {
                usd: amt(f.usd, from),
                from,
                date: day(yearStart),
              })
            "
          />
          <template v-if="f.saved && f.missing">
            {{ ' '
            }}{{
              t('forms.vnd.equityStale', {
                dong: amt(f.saved.value, 'VND'),
              })
            }}
          </template>
        </p>
        <!-- Issue 111 C3: where equity at the start comes from, or why not. -->
        <p
          v-if="
            f.input === 'equityAtStart' &&
            ((f.chainStops && f.key === firstStop) || extraOf(f))
          "
          class="text-sm text-text-muted tnum"
          :data-test="`vnd-chain-${f.key}`"
        >
          <WholeText
            :text="
              f.chainStops && f.key === firstStop
                ? t('forms.vnd.chainStops', {
                    start: day(f.chainStops.fromDate),
                    end: day(f.chainStops.toDate),
                  })
                : extraOf(f)
            "
          />
          <template
            v-if="f.chainStops && f.key === firstStop && openable(f.chainStops)"
            >{{ ' '
            }}<button
              type="button"
              class="link"
              data-test="vnd-chain-open"
              @click="emit('openYear', f.chainStops.fromDate)"
            >
              <WholeText
                :text="
                  t('forms.vnd.openYear', {
                    start: day(f.chainStops.fromDate),
                    end: day(f.chainStops.toDate),
                  })
                "
              /></button
          ></template>
        </p>
        <p
          v-if="f.input === 'spotRates' && f.usd"
          class="text-sm text-text-muted tnum"
        >
          <WholeText
            :text="
              t('forms.vnd.moved', { usd: amt(f.usd, from), date: day(f.date) })
            "
          />
        </p>
        <Input
          :id="id(f)"
          :model-value="textOf(f)"
          size="sm"
          class="tnum max-w-xs"
          :inputmode="f.kind === 'dong' ? 'numeric' : 'decimal'"
          autocomplete="off"
          maxlength="40"
          :aria-invalid="!!problemOf(f) || refusal?.key === f.key"
          :aria-describedby="id(f, 'said')"
          :data-test="`vnd-input-${f.key}`"
          @update:model-value="type(f, $event)"
          @blur="left[f.key] = true"
          @keydown.enter.prevent="enter(f)"
        />
        <div :id="id(f, 'said')" class="space-y-1 text-sm">
          <p
            v-if="resultOf(f)"
            class="tnum text-text-muted"
            :data-test="`vnd-read-${f.key}`"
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
            v-if="doubtful(f) && (says(f) || isSure(f))"
            class="space-y-1"
            :data-test="`vnd-doubt-${f.key}`"
          >
            <p class="text-status-warn-fg">
              {{ t('forms.vnd.doubt', { rate: num(rateOf(f) ?? '') }) }}
            </p>
            <label class="flex items-start gap-2">
              <input
                :id="id(f, 'sure')"
                type="checkbox"
                class="mt-1"
                :checked="isSure(f)"
                :data-test="`vnd-sure-${f.key}`"
                @change="
                  setSure(f, ($event.target as HTMLInputElement).checked)
                "
              />
              <span>{{ t('rates.sure') }}</span>
            </label>
          </div>
        </div>
      </div>

      <!-- Q3: the values replaced, only when asked. -->
      <details
        v-if="changing && view.saved.earlier.length"
        class="text-sm"
        data-test="vnd-rates-earlier"
      >
        <summary class="cursor-pointer">
          {{ t('forms.vnd.earlier') }}
        </summary>
        <ul class="mt-1 space-y-1">
          <li v-for="(e, i) in view.saved.earlier" :key="i" class="tnum">
            {{
              t('forms.vnd.earlierLine', {
                what: labelOf({
                  key: '',
                  input: e.input,
                  kind: e.input === 'equityAtStart' ? 'dong' : 'rate',
                  date: e.input === 'spotRates' ? e.key : undefined,
                  account: e.input === 'equityAtStart' ? e.key : undefined,
                  missing: false,
                }),
                value: e.value
                  ? e.input === 'equityAtStart'
                    ? amt(e.value, 'VND')
                    : num(e.value)
                  : t('forms.vnd.clearedValue'),
                date: day(e.savedOn),
              })
            }}
          </li>
        </ul>
      </details>

      <!-- S3-9: statements may be out with these rates. -->
      <Notice
        v-if="changing && view.saved.savedOn"
        level="note"
        data-test="vnd-rates-change-note"
        >{{
          t('forms.vnd.changeNote', { date: day(view.saved.savedOn) })
        }}</Notice
      >

      <Alert
        v-if="error"
        id="vnd-rates-error"
        tone="error"
        tabindex="-1"
        data-test="vnd-rates-error"
        >{{ error }}</Alert
      >
      <div class="flex flex-wrap items-center gap-2">
        <Button :loading="sending" data-test="vnd-rates-save" @click="save">{{
          t('forms.vnd.save')
        }}</Button>
        <Button
          v-if="changing"
          id="vnd-rates-cancel"
          variant="outline"
          data-test="vnd-rates-cancel"
          @click="emit('cancel')"
          >{{ t('forms.vnd.cancel') }}</Button
        >
        <span class="text-sm" data-test="vnd-rates-after">{{
          after
            ? tn('forms.vnd.stillMissing', after)
            : t('forms.vnd.nothingMissing')
        }}</span>
      </div>
    </div>
  </section>
</template>
