<script setup lang="ts">
/**
 * issue 105 piece 105-7 (task f105; Product/UX PRODUCTUX-2 S2-1): "Form
 * 990-PF: figures from your preparer", under Minimum distribution. The
 * figures the books don't hold for the year: last year's carry-in (a
 * foundation's first year in Pacioli only), other assets (line 1c) and debt
 * for investments (line 2), each shown only when the year needs it or has
 * it. The owner records each on the approver surface (POST
 * /api/approvals/settings `form990pfFigure`: one approver action each);
 * anyone else reads. No figure to show: no card.
 */
import { computed, nextTick, reactive, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { amt as formatAmt } from '../lib/format';
import {
  amountOf,
  figureIssue,
  figuresShown,
  list,
  recordedWords,
  foundationRefusal,
  refusalWords,
} from '../lib/foundation';
import type { DistributionView, FigureKind } from '../lib/foundation';
import { ApiError } from '../lib/api';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  distribution: DistributionView;
  /** The owner's sign-in: the fields. */
  owner?: boolean;
  /** The signed-in name, for "Recorded by you". */
  me?: string | null;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

const year = computed(() => props.distribution.fiscalYear);
const last = computed(() => String(Number(year.value) - 1));
const shown = computed(() => figuresShown(props.distribution));
/** The five years whose extra distributions the form carries, oldest first. */
const excessYears = computed(() =>
  [5, 4, 3, 2, 1].map((n) => String(Number(year.value) - n))
);
/** The carry-in comes from Pacioli's own last year: one line, no field. */
const fromBooks = computed(() => !props.distribution.stated.openingRecordable);

const labelOf = (k: FigureKind) =>
  k === 'opening'
    ? t('foundation.figures.opening', { year: year.value, last: last.value })
    : k === 'otherAssets'
    ? t('foundation.figures.otherAssets')
    : t('foundation.figures.debt');
const statedOf = (k: FigureKind) => props.distribution.stated[k];
const hintOf = (k: FigureKind) => {
  const accounts =
    k === 'otherAssets'
      ? props.distribution.otherAssetAccounts
      : k === 'acquisitionDebt'
      ? props.distribution.debtAccounts
      : [];
  if (!accounts.length) return '';
  return tn(
    k === 'otherAssets'
      ? 'foundation.figures.otherAssetsHint'
      : 'foundation.figures.debtHint',
    accounts.length,
    { accounts: list(accounts, session.lang) }
  );
};

/** Each figure's fields: prefilled with what's recorded. */
const form = reactive(
  Object.fromEntries(
    (['opening', 'otherAssets', 'acquisitionDebt'] as FigureKind[]).map((k) => {
      const s = props.distribution.stated[k];
      return [
        k,
        {
          amount: s?.amount ?? '',
          source: s?.source ?? '',
          excess: Object.fromEntries(
            [5, 4, 3, 2, 1].map((n) => {
              const y = String(Number(props.distribution.fiscalYear) - n);
              return [y, s?.excess.find((e) => e.year === y)?.amount ?? ''];
            })
          ) as Record<string, string>,
        },
      ];
    })
  ) as Record<
    FigureKind,
    { amount: string; source: string; excess: Record<string, string> }
  >
);
const issue = ref<{
  kind: FigureKind;
  field: string;
  words: string;
} | null>(null);
const error = ref<{ kind: FigureKind; words: string } | null>(null);
const sending = ref<FigureKind | null>(null);
const notice = ref('');
/**
 * PRODUCTUX-3 S3-4: a recorded figure shows its line and "Change this
 * figure"; the form opens only on that button (a figure not yet recorded
 * keeps its form open).
 */
const editing = ref<FigureKind[]>([]);
const formOpen = (k: FigureKind) => !statedOf(k) || editing.value.includes(k);

const id = (k: FigureKind, f: string) => `foundation-figure-${k}-${f}`;
const at = (k: FigureKind, f: string) =>
  issue.value?.kind === k && issue.value.field === f;
const issueId = (k: FigureKind) => `foundation-figure-${k}-issue`;
async function focus(elementId: string) {
  await nextTick();
  if (typeof document !== 'undefined')
    document.getElementById(elementId)?.focus();
}

/** The form, prefilled with what's recorded. */
function fill(k: FigureKind) {
  const s = statedOf(k);
  form[k].amount = s?.amount ?? '';
  form[k].source = s?.source ?? '';
  for (const y of excessYears.value)
    form[k].excess[y] = s?.excess.find((e) => e.year === y)?.amount ?? '';
}
async function change(k: FigureKind) {
  fill(k);
  issue.value = null;
  error.value = null;
  notice.value = '';
  editing.value = [...editing.value, k];
  await focus(id(k, 'amount'));
}
async function cancel(k: FigureKind) {
  if (!statedOf(k)) return;
  editing.value = editing.value.filter((x) => x !== k);
  if (issue.value?.kind === k) issue.value = null;
  if (error.value?.kind === k) error.value = null;
  await focus(id(k, 'change'));
}
/** The source's example: the carry-in is from last year's return. */
const sourceExample = (k: FigureKind) =>
  t('foundation.figures.sourceExample', {
    year: k === 'opening' ? last.value : year.value,
  });

async function record(k: FigureKind) {
  issue.value = null;
  error.value = null;
  notice.value = '';
  const f = form[k];
  const own = figureIssue(f.amount, f.source, t);
  if (own) {
    issue.value = { kind: k, ...own };
    await focus(id(k, own.field));
    return;
  }
  const excess: { fromYear: string; amount: string }[] = [];
  if (k === 'opening')
    for (const y of excessYears.value) {
      const v = f.excess[y].trim();
      if (!v) continue;
      const a = amountOf(v);
      if (a === null || a === '-') {
        issue.value = {
          kind: k,
          field: `excess-${y}`,
          words: t(
            a === '-'
              ? 'foundation.figures.belowZero'
              : 'foundation.figures.needAmount'
          ),
        };
        await focus(id(k, `excess-${y}`));
        return;
      }
      excess.push({ fromYear: y, amount: a });
    }
  const amount = amountOf(f.amount) ?? f.amount.trim();
  sending.value = k;
  try {
    await api.setApprovalSettings(token(), {
      form990pfFigure: {
        fiscalYear: year.value,
        kind: k,
        amount,
        ...(k === 'opening' ? { excess } : {}),
        source: f.source.trim(),
      },
      ...ownerAct(session.name, t('foundation.figures.reason')),
    });
    notice.value = t('foundation.figures.saved', {
      year: year.value,
      label:
        k === 'opening'
          ? t('foundation.figures.undistributed', { last: last.value })
          : labelOf(k),
      amount: formatAmt(amount),
    });
    editing.value = editing.value.filter((x) => x !== k);
    emit('saved');
    await focus('foundation-figures-notice');
  } catch (err) {
    const mapped =
      err instanceof ApiError
        ? refusalWords(err.details as Record<string, unknown>, t, {})
        : null;
    if (mapped) {
      const field = mapped.field === 'value' ? 'amount' : 'source';
      issue.value = { kind: k, field, words: mapped.words };
      await focus(id(k, field));
    } else
      error.value = {
        kind: k,
        // task set3 P3b (G3 S10e item 3): the year's refusals in words.
        words:
          (err instanceof ApiError
            ? foundationRefusal(err.details as Record<string, unknown>, t, {
                year: year.value,
              })
            : null) ?? handleError(err),
      };
  } finally {
    sending.value = null;
  }
}
</script>

<template>
  <Card
    v-if="shown.length"
    class="p-4 sm:p-6 space-y-3"
    data-test="foundation-figures"
  >
    <h2 class="text-lg font-semibold">{{ t('foundation.figures.title') }}</h2>
    <p class="text-sm text-[var(--color-text-muted)]">
      {{ t('foundation.figures.lead', { year }) }}
    </p>
    <p v-if="!owner" class="text-sm" data-test="foundation-figures-owner">
      {{ t('foundation.figures.ownerRecords') }}
    </p>
    <Alert
      v-if="notice"
      id="foundation-figures-notice"
      tone="ok"
      tabindex="-1"
      data-test="foundation-figures-notice"
      >{{ notice }}</Alert
    >
    <p
      v-if="fromBooks"
      class="text-sm"
      data-test="foundation-figures-from-books"
    >
      {{ labelOf('opening') }}:
      {{ t('foundation.figures.fromBooks', { last }) }}
    </p>
    <ul class="divide-y divide-[var(--color-border)]">
      <li
        v-for="k in shown"
        :key="k"
        class="py-3 space-y-2"
        :data-test="`foundation-figure-${k}`"
      >
        <p class="font-medium">{{ labelOf(k) }}</p>
        <p v-if="hintOf(k)" class="text-sm text-[var(--color-text-muted)]">
          {{ hintOf(k) }}
        </p>
        <p
          v-if="statedOf(k)"
          class="text-sm tabular-nums break-words"
          data-test="foundation-figure-recorded"
        >
          {{
            t('foundation.figures.recorded', {
              amount: formatAmt(statedOf(k)!.amount),
              by: recordedWords(statedOf(k)!, me, t),
            })
          }}
        </p>
        <ul
          v-if="statedOf(k)?.excess.length"
          class="text-sm tabular-nums text-[var(--color-text-muted)]"
        >
          <li v-for="e in statedOf(k)!.excess" :key="e.year">
            {{ t('foundation.figures.excessYear', { year: e.year }) }}:
            {{ formatAmt(e.amount) }}
          </li>
        </ul>
        <Button
          v-if="owner && !formOpen(k)"
          :id="id(k, 'change')"
          variant="outline"
          size="sm"
          class="w-full sm:w-auto"
          :data-test="`foundation-figure-change-${k}`"
          @click="change(k)"
          >{{ t('foundation.figures.change') }}</Button
        >
        <form
          v-if="owner && formOpen(k)"
          class="space-y-2"
          novalidate
          :data-test="`foundation-figure-form-${k}`"
          @submit.prevent="record(k)"
          @keydown.esc.prevent="cancel(k)"
        >
          <div class="grid gap-2 sm:grid-cols-2">
            <div class="space-y-1">
              <Label :for="id(k, 'amount')">{{
                k === 'opening'
                  ? t('foundation.figures.undistributed', { last })
                  : t('foundation.figures.amount')
              }}</Label>
              <Input
                :id="id(k, 'amount')"
                v-model="form[k].amount"
                inputmode="decimal"
                autocomplete="off"
                :aria-invalid="at(k, 'amount') || undefined"
                :aria-describedby="at(k, 'amount') ? issueId(k) : undefined"
                data-test="foundation-figure-amount"
              />
            </div>
            <div class="space-y-1">
              <Label :for="id(k, 'source')">{{
                t('foundation.figures.source')
              }}</Label>
              <Input
                :id="id(k, 'source')"
                v-model="form[k].source"
                :placeholder="sourceExample(k)"
                autocomplete="off"
                :aria-invalid="at(k, 'source') || undefined"
                :aria-describedby="at(k, 'source') ? issueId(k) : undefined"
                data-test="foundation-figure-source"
              />
            </div>
          </div>
          <fieldset v-if="k === 'opening'" class="space-y-2">
            <legend class="text-sm font-medium">
              {{ t('foundation.figures.excess') }}
            </legend>
            <div class="grid gap-2 grid-cols-2 sm:grid-cols-5">
              <div v-for="y in excessYears" :key="y" class="space-y-1 min-w-0">
                <Label :for="id(k, `excess-${y}`)">{{
                  t('foundation.figures.excessYear', { year: y })
                }}</Label>
                <Input
                  :id="id(k, `excess-${y}`)"
                  v-model="form[k].excess[y]"
                  inputmode="decimal"
                  autocomplete="off"
                  :aria-invalid="at(k, `excess-${y}`) || undefined"
                  :aria-describedby="
                    at(k, `excess-${y}`) ? issueId(k) : undefined
                  "
                  :data-test="`foundation-figure-excess-${y}`"
                />
              </div>
            </div>
          </fieldset>
          <Alert
            v-if="issue?.kind === k"
            :id="issueId(k)"
            tone="error"
            data-test="foundation-figure-issue"
            >{{ issue.words }}</Alert
          >
          <Alert
            v-if="error?.kind === k"
            tone="error"
            data-test="foundation-figure-error"
            >{{ error.words }}</Alert
          >
          <div class="flex flex-col gap-2 sm:flex-row">
            <Button
              type="submit"
              variant="outline"
              class="w-full sm:w-auto"
              :loading="sending === k"
              :data-test="`foundation-figure-save-${k}`"
              >{{ t('foundation.figures.confirm') }}</Button
            >
            <Button
              v-if="statedOf(k)"
              type="button"
              variant="outline"
              class="w-full sm:w-auto"
              :disabled="sending === k"
              :data-test="`foundation-figure-cancel-${k}`"
              @click="cancel(k)"
              >{{ t('foundation.values.cancel') }}</Button
            >
          </div>
        </form>
      </li>
    </ul>
  </Card>
</template>
