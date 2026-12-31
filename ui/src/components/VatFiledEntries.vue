<script setup lang="ts">
/**
 * Issue 470: under a recorded return, each journal entry that Pacioli asks
 * about, and the owner's answer that nothing more is needed. It changes no
 * figure and no return; taking it back only opens the question again.
 */
import { computed, nextTick, reactive, ref } from 'vue';
import { periodName } from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { zonedDay } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { dongOf, type FiledEntry, type VatFiledPage } from '../lib/vatFiled';
import { dongText } from '../lib/vatFiledFor';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Textarea from './ui/Textarea.vue';

/** As the server asks for it. */
const REASON_AT_LEAST = 10;
const props = defineProps<{ page: VatFiledPage; owner: boolean }>();
const emit = defineEmits<{ (e: 'saved'): void; (e: 'changed'): void }>();

const id = computed(() => `vat-filed-entries-${props.page.period}`);
const entries = computed(() => props.page.entries ?? []);
const open = ref('');
const state = reactive({ say: '', nothingToDo: false, reason: '' });
const tried = ref(false);
const saving = ref('');
const error = ref('');
const name = (p: string) => periodName(p, session.lang, t);
const missing = computed(() => ({
  say: !state.say,
  nothingToDo: state.say === 'never' && !state.nothingToDo,
  reason: state.reason.trim().length < REASON_AT_LEAST,
}));
const statement = (x: FiledEntry, say: string) =>
  say === 'never'
    ? t('vatFiled.entry.never', { entry: x.name, period: name(x.period) })
    : t('vatFiled.entry.checked');
const asked = (x: FiledEntry) =>
  x.say.map((s) =>
    (s.words[session.lang] ?? s.words.en).replace(
      /\{(\w+)\}/g,
      (m, k: string) => {
        const its = s.names?.[k];
        return k === 'period' && its ? name(its) : its ?? m;
      }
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
async function begin(x: FiledEntry) {
  Object.assign(state, { say: '', nothingToDo: false, reason: '' });
  tried.value = false;
  error.value = '';
  open.value = x.of;
  await focusOn('input');
}
/** What was confirmed was confirmed for the other answer. */
function choose(say: string) {
  Object.assign(state, { say, nothingToDo: false });
  tried.value = false;
}
async function cancel() {
  open.value = '';
  error.value = '';
  await focusOn('button');
}
async function send(x: FiledEntry, say: string, reason: string) {
  if (saving.value) return;
  saving.value = x.of;
  error.value = '';
  try {
    await api.setApprovalSettings(token(), {
      vatAnswered: {
        period: x.period,
        reviewed: {
          ...{ of: x.of, say, shown: x.shown },
          ...(say === 'open' ? {} : { nothingToDo: true }),
        },
      },
      ...ownerAct(session.name, reason),
    });
    open.value = '';
    emit('saved');
  } catch (err) {
    const why = (err as { details?: { reason?: string } }).details?.reason;
    error.value = handleError(err);
    if (why === 'ENTRY_CHANGED') emit('changed');
  } finally {
    saving.value = '';
  }
}
async function save(x: FiledEntry) {
  tried.value = true;
  if (Object.values(missing.value).some(Boolean))
    return focusOn('[aria-invalid=true]');
  await send(x, state.say, state.reason);
}
</script>

<template>
  <div
    v-if="entries.length"
    :id="id"
    class="space-y-4 border-t border-border pt-3"
    data-test="vat-filed-entries"
  >
    <Alert
      v-if="error && !open"
      tone="error"
      data-test="vat-filed-entry-error"
      >{{ error }}</Alert
    >
    <section
      v-for="(x, i) in entries"
      :key="x.of"
      class="space-y-2 text-sm"
      :aria-labelledby="`${id}-${i}`"
      data-test="vat-filed-entry"
      :data-of="x.of"
    >
      <h3 :id="`${id}-${i}`" class="font-medium">
        {{ t('vatFiled.entry.title', { entry: x.name }) }}
      </h3>
      <p v-for="(s, k) in asked(x)" :key="k" data-test="vat-filed-entry-asked">
        {{ s }}
      </p>
      <ul v-if="x.on.length" class="space-y-1" data-test="vat-filed-entry-on">
        <li v-for="(o, k) in x.on" :key="k" class="tabular-nums">
          {{
            t('vatFiled.entry.on', {
              line: o.line,
              period: name(o.period),
              amount: dongText(dongOf(o.amount)),
            })
          }}
        </li>
      </ul>

      <template v-if="x.answer">
        <p v-if="x.answer.say === 'never'" data-test="vat-filed-entry-never">
          {{ statement(x, 'never') }}
        </p>
        <p data-test="vat-filed-entry-checked">
          {{ statement(x, 'checked') }}
        </p>
        <p class="whitespace-pre-line" data-test="vat-filed-entry-reason">
          {{ x.answer.reason }}
        </p>
        <p class="text-text-muted" data-test="vat-filed-entry-by">
          {{
            t('vatFiled.entry.by', {
              who: x.answer.by,
              date: zonedDay(x.answer.at),
            })
          }}
        </p>
        <Button
          v-if="owner"
          variant="outline"
          size="sm"
          :loading="saving === x.of"
          data-test="vat-filed-entry-take-back"
          @click="send(x, 'open', t('vatFiled.reason'))"
          >{{ t('vatFiled.entry.takeBack') }}</Button
        >
      </template>

      <form
        v-else-if="open === x.of"
        class="space-y-3"
        novalidate
        data-test="vat-filed-entry-form"
        @submit.prevent="save(x)"
      >
        <p data-test="vat-filed-entry-before">
          {{ t(x.canNever ? 'vatFiled.entry.either' : 'vatFiled.entry.only') }}
        </p>
        <fieldset class="space-y-6">
          <legend class="sr-only">
            {{ t('vatFiled.entry.title', { entry: x.name }) }}
          </legend>
          <div
            v-for="s in x.canNever ? ['never', 'checked'] : ['checked']"
            :key="s"
            class="space-y-3"
            :data-test="`vat-filed-entry-choice-${s}`"
          >
            <label class="flex items-start gap-2">
              <input
                type="radio"
                :name="`${id}-say`"
                class="mt-1"
                :value="s"
                :checked="state.say === s"
                :aria-invalid="tried && missing.say ? 'true' : undefined"
                :data-test="`vat-filed-entry-say-${s}`"
                @change="choose(s)"
              />
              <span>{{ statement(x, s) }}</span>
            </label>
            <div v-if="state.say === s" class="space-y-3 pl-6">
              <div v-if="s === 'never'" class="space-y-1">
                <p
                  :id="`${id}-also`"
                  class="text-text-muted"
                  data-test="vat-filed-entry-also"
                >
                  {{ t('vatFiled.entry.also') }}
                </p>
                <label class="flex items-start gap-2">
                  <input
                    type="checkbox"
                    class="mt-1"
                    :checked="state.nothingToDo"
                    :aria-describedby="`${id}-also`"
                    :aria-invalid="
                      tried && missing.nothingToDo ? 'true' : undefined
                    "
                    data-test="vat-filed-entry-nothing"
                    @change="
                      state.nothingToDo = (
                        $event.target as HTMLInputElement
                      ).checked
                    "
                  />
                  <span>{{ statement(x, 'checked') }}</span>
                </label>
                <FieldError
                  v-if="tried && missing.nothingToDo"
                  field="nothingToDo"
                  >{{ t('vatFiled.entry.confirm') }}</FieldError
                >
              </div>
              <div>
                <Label :for="`${id}-reason`">{{
                  t('vatFiled.entry.why')
                }}</Label>
                <Textarea
                  :id="`${id}-reason`"
                  v-model="state.reason"
                  class="w-full"
                  maxlength="2000"
                  :aria-invalid="tried && missing.reason ? 'true' : undefined"
                  data-test="vat-filed-entry-why"
                />
                <FieldError v-if="tried && missing.reason" field="reason">{{
                  t('vatFiled.entry.reasonShort', { count: REASON_AT_LEAST })
                }}</FieldError>
              </div>
            </div>
          </div>
          <FieldError v-if="tried && missing.say" field="say">{{
            t('vatFiled.entry.choose')
          }}</FieldError>
        </fieldset>
        <HelpText data-test="vat-filed-entry-effect">{{
          t('vatFiled.entry.effect')
        }}</HelpText>
        <Alert v-if="error" tone="error" data-test="vat-filed-entry-error">{{
          error
        }}</Alert>
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            :loading="saving === x.of"
            data-test="vat-filed-entry-save"
            >{{ t('vatFiled.for.save') }}</Button
          >
          <Button
            type="button"
            variant="outline"
            data-test="vat-filed-entry-cancel"
            @click="cancel"
            >{{ t('householdTax.cancel') }}</Button
          >
        </div>
      </form>
      <Button
        v-else-if="owner"
        variant="outline"
        size="sm"
        data-test="vat-filed-entry-open"
        @click="begin(x)"
        >{{ t('vatFiled.entry.answer', { entry: x.name }) }}</Button
      >
    </section>
  </div>
</template>
