<script setup lang="ts">
/**
 * Issue 403: under a recorded return, what its [37] and [38] were for: what
 * they count for, or that nobody has said it yet. The owner says it here later,
 * and the figures stay as they were filed.
 */
import { computed, nextTick, reactive, ref } from 'vue';
import { periodName } from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { dongOf, type VatFiledPage } from '../lib/vatFiled';
import {
  dongText,
  emptyFor,
  keyOf,
  nameOfItem,
  sumsOf,
  toExplain,
  type AskedLine,
  type FiledCounted,
  type ForState,
} from '../lib/vatFiledFor';
import VatFiledCounted from './VatFiledCounted.vue';
import VatFiledFor from './VatFiledFor.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = defineProps<{ page: VatFiledPage; owner: boolean }>();
const emit = defineEmits<{ (e: 'saved'): void; (e: 'changed'): void }>();

const id = computed(() => `vat-filed-answers-${props.page.period}`);
const lines = computed(() => props.page.countedFor ?? []);
const items = computed(() =>
  (props.page.then?.canBe ?? []).filter((x) => !x.beside)
);
const open = ref<AskedLine | ''>('');
const state = reactive<ForState>(emptyFor());
const tried = ref(false);
const saving = ref(false);
const error = ref('');
const target = (x: FiledCounted) =>
  toExplain(x.line, dongOf(x.amount), props.page.then);
/** The names in the server's sentence, as the lists on this page have them. */
type Against = NonNullable<VatFiledPage['speaksAgainst']>[number];
const nameIn = ({ of, paper }: Against, key: string, name?: string) => {
  if (key === 'period' && name) return periodName(name, session.lang, t);
  return key === 'document' && paper
    ? nameOfItem({ of, period: '', way: 'favour', paper }, session.lang, t)
    : name;
};
const against = computed(() =>
  (props.page.speaksAgainst ?? []).map((x) =>
    x.say
      .map((s) => {
        const words = s.words[session.lang ] ?? s.words.en;
        return words.replace(/\{(\w+)\}/g, (m, k: string) =>
          s.amounts?.[k] ? dongText(dongOf(s.amounts[k])) : nameIn(x, k, s.names?.[k]) ?? m
        );
      })
      .join(' ')
  )
);

async function focusOn(selector: string) {
  await nextTick();
  if (typeof document === 'undefined') return;
  document
    .getElementById(id.value)
    ?.querySelector<HTMLElement>(selector)
    ?.focus();
}
async function begin(x: FiledCounted) {
  Object.assign(state, emptyFor());
  // What the owner said before, or what it counts for, is there to look at.
  for (const p of x.parts)
    state.amounts[keyOf(p)] = new Intl.NumberFormat(session.lang).format(
      dongOf(p.vat)
    );
  tried.value = false;
  error.value = '';
  open.value = x.line;
  await focusOn('input');
}
async function cancel() {
  open.value = '';
  await focusOn('button');
}
async function save(x: FiledCounted) {
  const { record, period } = props.page;
  if (saving.value || !record) return;
  tried.value = true;
  error.value = '';
  const sums = sumsOf(x.line, target(x), items.value, state);
  if (!sums.done || state.unknown) {
    if (!state.unknown) return focusOn('[aria-invalid=true], input');
    // Nothing is known, so there is nothing to save.
    if (!x.said) return cancel();
  }
  saving.value = true;
  try {
    await api.setApprovalSettings(token(), {
      vatAnswered: {
        period,
        record: record.record,
        answers: { [x.line]: state.unknown ? null : sums.parts },
      },
      ...ownerAct(session.name, t('vatFiled.reason')),
    });
    open.value = '';
    emit('saved');
  } catch (err) {
    const reason = (err as { details?: { reason?: string } }).details?.reason;
    error.value = handleError(err);
    if (reason === 'ANSWER_NOT_KNOWN') emit('changed');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div
    v-if="lines.length || against.length"
    :id="id"
    class="space-y-4 border-t border-border pt-3"
    data-test="vat-filed-answers"
  >
    <Alert
      v-for="(a, i) in against"
      :key="i"
      tone="warn"
      data-test="vat-filed-against"
      >{{ a }}</Alert
    >
    <template v-for="x in lines" :key="x.line">
      <form
        v-if="open === x.line"
        class="space-y-3"
        novalidate
        data-test="vat-filed-answer-form"
        @submit.prevent="save(x)"
      >
        <VatFiledFor
          :id="`${id}-${x.line}`"
          :line="x.line"
          :target="target(x)"
          :items="items"
          :state="state"
          :tried="tried"
        />
        <Alert v-if="error" tone="error" data-test="vat-filed-answer-error">{{
          error
        }}</Alert>
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="saving"
            data-test="vat-filed-answer-save"
            >{{ t('vatFiled.for.save') }}</Button
          >
          <Button
            type="button"
            variant="outline"
            data-test="vat-filed-answer-cancel"
            @click="cancel"
            >{{ t('householdTax.cancel') }}</Button
          >
        </div>
      </form>
      <div
        v-else-if="dongOf(x.open) > 0n"
        class="space-y-2 text-sm"
        data-test="vat-filed-unsaid"
      >
        <p class="tabular-nums">
          {{
            t('vatFiled.for.unsaid', {
              line: `[${x.line}]`,
              amount: dongText(dongOf(x.open)),
            })
          }}
        </p>
        <Button
          v-if="owner"
          variant="outline"
          size="sm"
          data-test="vat-filed-answer-open"
          @click="begin(x)"
          >{{ t('vatFiled.for.say') }}</Button
        >
      </div>
      <VatFiledCounted
        v-else-if="x.parts.length"
        :line="x.line"
        :parts="x.parts"
        :items="items"
        :owner="owner"
        @change="begin(x)"
      />
    </template>
  </div>
</template>
