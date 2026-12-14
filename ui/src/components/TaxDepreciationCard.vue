<script setup lang="ts">
/**
 * issue 143 (task set4; Product/UX PRODUCTUX-1): "Tax depreciation for
 * {year}" on the Form 1120 and Form 1120-S pages, above the sheet. It says
 * which figure line 20 (or 14) uses: the owner's saved one, one from the
 * link (this view only), or none (the books' depreciation).
 *
 * - The owner: Set (nothing saved) or Change opens the form in the card.
 *   With a figure saved, Change offers "A figure from Form 4562" or "The
 *   books' depreciation (nothing saved)", one Save for both (Q3: clearing
 *   is a choice, not a dialog). POST /api/approvals/settings
 *   `taxDepreciation`, one approver action.
 * - A named approver or viewer: the status, and a one-off figure for this
 *   view (the address), as before.
 * - Focus (S3-2): Set/Change → the first empty field; Cancel or Esc → back
 *   to Set/Change; Save → the notice; a refusal → its field; "Use the saved
 *   figure" / "Use the books' depreciation" → the status line.
 */
import { computed, nextTick, ref, watch } from 'vue';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import type { TaxDepreciationFrom } from '../lib/form1120';
import { taxDepreciationOf } from '../lib/form1120';
import { ApiError } from '../lib/api';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{
  year: string;
  /** "20" on Form 1120, "14" on Form 1120-S. */
  line: '20' | '14';
  /** The figure the sheet uses (given or saved), or null. */
  figure: string | null;
  from: TaxDepreciationFrom;
  currency: string;
  /** The owner's sign-in: Set / Change. */
  owner?: boolean;
  /** Form 1120-S: saving changes later years' AAA (lead, plan Q2). */
  sCorp?: boolean;
}>();
const emit = defineEmits<{
  /** Saved or cleared: the page drops the link's figure and reads again. */
  (e: 'saved'): void;
  /** Drop the link's figure (the saved one, or the books', is used). */
  (e: 'use-saved'): void;
  /** A one-off figure for this view (the address), or null for none. */
  (e: 'show', amount: string | null): void;
}>();

const P = 'tax-dep';
const money = (v: string) => amt(v, props.currency);
const saved = computed(() => props.from.saved);
const fromLink = computed(() => props.from.from === 'argument');

/** The status line: the figure first (S4-1), the source and day under it. */
const status = computed(() => {
  const y = props.year;
  const line = props.line;
  if (props.from.from === 'saved' && saved.value)
    return t('taxDep.saved', {
      line,
      year: y,
      amount: money(saved.value.amount),
    });
  if (fromLink.value && props.figure !== null)
    return t('taxDep.fromLink', { line, amount: money(props.figure) });
  return t('taxDep.none', { line, year: y });
});
const statusMore = computed(() => {
  if (props.from.from === 'saved' && saved.value)
    return t('taxDep.savedFrom', {
      source: saved.value.source,
      date: saved.value.savedOn ? day(saved.value.savedOn) : '',
    });
  if (fromLink.value)
    return saved.value
      ? t('taxDep.fromLinkSaved', {
          year: props.year,
          amount: money(saved.value.amount),
        })
      : t('taxDep.fromLinkNone', { year: props.year });
  return '';
});

/* ---- the owner's form ---- */
const open = ref(false);
const choice = ref<'figure' | 'books'>('figure');
const amount = ref('');
const source = ref('');
const issue = ref<{ field: 'amount' | 'source'; words: string } | null>(null);
const error = ref('');
const notice = ref('');
const sending = ref(false);

async function focus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}

async function start() {
  issue.value = null;
  error.value = '';
  notice.value = '';
  choice.value = 'figure';
  // Q4: the link's figure prefills the amount, with the source empty.
  amount.value =
    fromLink.value && props.figure !== null
      ? props.figure
      : saved.value?.amount ?? '';
  source.value = fromLink.value ? '' : saved.value?.source ?? '';
  open.value = true;
  // S3-2: the first empty field; both filled (Change): the amount.
  await focus(amount.value && !source.value ? `${P}-source` : `${P}-amount`);
}
async function cancel() {
  open.value = false;
  issue.value = null;
  error.value = '';
  await focus(`${P}-open`);
}

const SOURCE_MAX = 140;
async function save() {
  issue.value = null;
  error.value = '';
  const clearing = choice.value === 'books';
  const a = clearing ? null : taxDepreciationOf(amount.value);
  if (!clearing && a === null) {
    issue.value = { field: 'amount', words: t('taxDep.needAmount') };
    await focus(`${P}-amount`);
    return;
  }
  const src = source.value.trim();
  if (!clearing && !src) {
    issue.value = {
      field: 'source',
      words: t('taxDep.needSource', { year: props.year }),
    };
    await focus(`${P}-source`);
    return;
  }
  if (!clearing && src.length > SOURCE_MAX) {
    issue.value = { field: 'source', words: t('taxDep.sourceTooLong') };
    await focus(`${P}-source`);
    return;
  }
  const before = saved.value;
  sending.value = true;
  try {
    const out = await api.setApprovalSettings(token(), {
      taxDepreciation: {
        taxYear: props.year,
        amount: clearing ? null : a,
        ...(clearing ? {} : { source: src }),
      },
      ...ownerAct(session.name, t('taxDep.reason', { year: props.year })),
    });
    const r = out.taxDepreciationRequest;
    notice.value = !r?.changed
      ? t('taxDep.sameNotice', { year: props.year })
      : clearing && before
      ? t('taxDep.clearedNotice', {
          line: props.line,
          year: props.year,
          amount: money(before.amount),
          source: before.source,
        })
      : t('taxDep.savedNotice', {
          year: props.year,
          amount: money(r.saved?.amount ?? a ?? '0'),
        });
    open.value = false;
    emit('saved');
    await focus(`${P}-notice`);
  } catch (err) {
    const reason =
      err instanceof ApiError
        ? String(
            (err.details as Record<string, unknown> | undefined)?.reason ?? ''
          )
        : '';
    if (reason === 'TAX_DEPRECIATION_NOT_AN_AMOUNT') {
      issue.value = { field: 'amount', words: t('taxDep.needAmount') };
      await focus(`${P}-amount`);
    } else if (reason === 'TAX_DEPRECIATION_NO_SOURCE') {
      issue.value = {
        field: 'source',
        words: t('taxDep.needSource', { year: props.year }),
      };
      await focus(`${P}-source`);
    } else if (reason === 'TAX_DEPRECIATION_SOURCE_TOO_LONG') {
      issue.value = { field: 'source', words: t('taxDep.sourceTooLong') };
      await focus(`${P}-source`);
    } else error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}

/**
 * PRODUCTUX-2 S3-2: a notice is about the card's own last save. Another
 * year, or a figure from a link, is a new reading: the notice goes. (After
 * a save the page reads the saved figure or the books', never a link's.)
 */
watch(
  () => [props.year, props.from.from] as const,
  ([year, from], [wasYear]) => {
    if (year !== wasYear || from === 'argument') notice.value = '';
  }
);

async function useSaved() {
  notice.value = '';
  emit('use-saved');
  await focus(`${P}-status`);
}

/* ---- a named approver or viewer: a figure for this view ---- */
const viewText = ref(fromLink.value ? props.figure ?? '' : '');
watch(
  () => [props.from.from, props.figure],
  () => (viewText.value = fromLink.value ? props.figure ?? '' : '')
);
const badView = computed(
  () =>
    viewText.value.trim() !== '' && taxDepreciationOf(viewText.value) === null
);
function show() {
  if (badView.value) return;
  emit('show', taxDepreciationOf(viewText.value));
}
const at = (f: 'amount' | 'source') => issue.value?.field === f;
</script>

<template>
  <Card class="p-4 sm:p-6 space-y-3" data-test="tax-dep">
    <h2 class="text-lg font-semibold">
      {{ t('taxDep.title', { year }) }}
    </h2>
    <Alert
      v-if="notice"
      :id="`${P}-notice`"
      tone="ok"
      tabindex="-1"
      data-test="tax-dep-notice"
      >{{ notice }}</Alert
    >
    <div
      :id="`${P}-status`"
      tabindex="-1"
      class="space-y-1 outline-none"
      data-test="tax-dep-status"
    >
      <p class="text-sm tabular-nums" data-test="tax-dep-line">{{ status }}</p>
      <p
        v-if="statusMore"
        class="text-sm text-text-muted break-words"
        data-test="tax-dep-more"
      >
        {{ statusMore }}
      </p>
    </div>

    <div v-if="!open" class="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      <Button
        v-if="fromLink"
        variant="outline"
        size="sm"
        class="w-full sm:w-auto"
        data-test="tax-dep-use-saved"
        @click="useSaved"
        >{{
          saved ? t('taxDep.useSaved') : t('f1120.useBooksDepreciation')
        }}</Button
      >
      <Button
        v-if="owner"
        :id="`${P}-open`"
        variant="outline"
        size="sm"
        class="w-full sm:w-auto"
        data-test="tax-dep-open"
        @click="start"
        >{{ saved ? t('taxDep.change') : t('taxDep.set') }}</Button
      >
    </div>

    <form
      v-if="owner && open"
      class="space-y-3"
      novalidate
      data-test="tax-dep-form"
      @submit.prevent="save"
      @keydown.esc.prevent="cancel"
    >
      <fieldset v-if="saved" class="space-y-2">
        <legend class="text-sm font-medium">
          {{ t('taxDep.choose', { line }) }}
        </legend>
        <label class="radio break-words">
          <input
            type="radio"
            name="tax-dep-choice"
            value="figure"
            :checked="choice === 'figure'"
            autocomplete="off"
            data-test="tax-dep-choice-figure"
            @change="choice = 'figure'"
          />
          <span class="min-w-0 flex-1">{{ t('taxDep.choiceFigure') }}</span>
        </label>
        <label class="radio break-words">
          <input
            type="radio"
            name="tax-dep-choice"
            value="books"
            :checked="choice === 'books'"
            autocomplete="off"
            data-test="tax-dep-choice-books"
            @change="choice = 'books'"
          />
          <span class="min-w-0 flex-1">{{ t('taxDep.choiceBooks') }}</span>
        </label>
      </fieldset>
      <div v-if="choice === 'figure'" class="grid gap-3 sm:grid-cols-2">
        <div class="space-y-1">
          <Label :for="`${P}-amount`">{{ t('taxDep.amount') }}</Label>
          <Input
            :id="`${P}-amount`"
            v-model="amount"
            inputmode="decimal"
            autocomplete="off"
            :aria-invalid="at('amount') || undefined"
            :aria-describedby="at('amount') ? `${P}-issue` : `${P}-amount-help`"
            data-test="tax-dep-amount"
          />
          <HelpText :id="`${P}-amount-help`">{{
            t('taxDep.amountHelp')
          }}</HelpText>
          <!-- PRODUCTUX-2 S3-3: each refusal at its own field. -->
          <FieldError
            v-if="issue && at('amount')"
            :id="`${P}-issue`"
            field="amount"
            data-test="tax-dep-issue"
            >{{ issue.words }}</FieldError
          >
        </div>
        <div class="space-y-1">
          <Label :for="`${P}-source`">{{ t('taxDep.source') }}</Label>
          <Input
            :id="`${P}-source`"
            v-model="source"
            :placeholder="t('taxDep.sourceExample', { year })"
            autocomplete="off"
            :aria-invalid="at('source') || undefined"
            :aria-describedby="at('source') ? `${P}-issue` : undefined"
            data-test="tax-dep-source"
          />
          <FieldError
            v-if="issue && at('source')"
            :id="`${P}-issue`"
            field="source"
            data-test="tax-dep-issue"
            >{{ issue.words }}</FieldError
          >
        </div>
      </div>
      <p v-if="sCorp" class="text-sm" data-test="tax-dep-aaa">
        {{ t('taxDep.aaa', { year }) }}
      </p>
      <Alert v-if="error" tone="error" data-test="tax-dep-error">{{
        error
      }}</Alert>
      <div class="flex flex-col gap-2 sm:flex-row">
        <Button
          type="submit"
          variant="outline"
          class="w-full sm:w-auto"
          :loading="sending"
          data-test="tax-dep-save"
          >{{ t('taxDep.save') }}</Button
        >
        <Button
          type="button"
          variant="outline"
          class="w-full sm:w-auto"
          :disabled="sending"
          data-test="tax-dep-cancel"
          @click="cancel"
          >{{ t('taxDep.cancel') }}</Button
        >
      </div>
    </form>

    <form
      v-if="!owner"
      class="space-y-2"
      novalidate
      data-test="tax-dep-view-form"
      @submit.prevent="show"
    >
      <div class="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div class="space-y-1">
          <Label :for="`${P}-view`">{{ t('taxDep.forThisView') }}</Label>
          <Input
            :id="`${P}-view`"
            v-model="viewText"
            inputmode="decimal"
            size="sm"
            autocomplete="off"
            :aria-invalid="badView || undefined"
            :aria-describedby="badView ? `${P}-view-bad` : `${P}-view-help`"
            data-test="tax-dep-view"
          />
        </div>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          class="w-full sm:w-auto"
          :disabled="badView"
          data-test="tax-dep-show"
          >{{ t('taxDep.show') }}</Button
        >
      </div>
      <HelpText :id="`${P}-view-help`">{{ t('taxDep.amountHelp') }}</HelpText>
      <Alert
        v-if="badView"
        :id="`${P}-view-bad`"
        tone="error"
        data-test="tax-dep-view-bad"
        >{{ t('f1120.badDepreciation') }}</Alert
      >
      <p class="text-sm" data-test="tax-dep-not-owner">
        {{ t('taxDep.notOwner') }}
      </p>
    </form>
  </Card>
</template>
