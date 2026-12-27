<script setup lang="ts">
/**
 * Issue 403: the filed [24a] doesn't always tell which customs slips were in
 * it. The owner says it here, slip by slip, with the record of that return. An
 * empty field is no answer, and 0 says that none of the slip was in it: no
 * amount is filled in from the books.
 */
import { computed, nextTick, reactive, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import {
  besideFiled,
  dongOf,
  typedDong,
  type FiledLine,
  type FiledSlip,
  type VatFiledPage,
} from '../lib/vatFiled';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

const props = defineProps<{ page: VatFiledPage; owner: boolean }>();
const emit = defineEmits<{
  (e: 'saved'): void;
  /** The books or another record changed meanwhile: read it all again. */
  (e: 'changed'): void;
}>();

const money = (n: bigint) => `${amt(String(n), 'VND')} đồng`;
const fmt = (n: bigint) => new Intl.NumberFormat(session.lang).format(n);
const id = (k: number | string) => `vat-filed-slip-${props.page.period}-${k}`;

const slips = computed(() => props.page.slips ?? []);
const waiting = computed(() => slips.value.some((s) => s.answer === null));
const open = ref(false);
const tried = ref(false);
const saving = ref(false);
const error = ref('');
const text = reactive<Record<string, string>>({});

const filed = computed(() => dongOf(props.page.record?.figures['24a']));
const typed = (s: FiledSlip) => typedDong(text[s.slip] ?? '');
const given = computed(() =>
  slips.value.reduce((n, s) => n + (typed(s) ?? 0n), 0n)
);
const wrong = computed(() => {
  const out: Record<string, string> = {};
  const has = slips.value.filter((s) => (text[s.slip] ?? '').trim());
  for (const s of has) {
    const n = typed(s);
    if (n === null) out[s.slip] = t('householdTax.amountBad');
    else if (n > dongOf(s.atMost))
      out[s.slip] = t('vatFiled.slips.tooMuch', {
        amount: money(dongOf(s.atMost)),
      });
  }
  if (Object.keys(out).length) return out;
  const last = has.filter((s) => typed(s)).pop();
  return last && given.value > filed.value
    ? { [last.slip]: t('vatFiled.slips.above') }
    : out;
});
const right = computed(() => !Object.keys(wrong.value).length);
const unanswered = computed(
  () => slips.value.filter((s) => !(text[s.slip] ?? '').trim()).length
);
/** Nothing is known, so there is nothing to save. */
const nothing = computed(
  () =>
    unanswered.value === slips.value.length &&
    slips.value.every((s) => s.answer === null)
);
const answerOf = (s: FiledSlip) =>
  s.answer === null
    ? t('vatFiled.slips.needs')
    : dongOf(s.answer) === 0n
    ? t('vatFiled.slips.none')
    : t('vatFiled.slips.answer', { amount: money(dongOf(s.answer)) });

async function focusOn(selector: string) {
  await nextTick();
  if (typeof document === 'undefined') return;
  document
    .getElementById(id('all'))
    ?.querySelector<HTMLElement>(selector)
    ?.focus();
}
async function begin() {
  for (const s of slips.value)
    text[s.slip] = s.answer === null ? '' : fmt(dongOf(s.answer));
  tried.value = false;
  error.value = '';
  open.value = true;
  await focusOn('input');
}
async function cancel() {
  open.value = false;
  await focusOn('button');
}
async function save() {
  const { record, then, period } = props.page;
  if (saving.value || !record) return;
  tried.value = true;
  error.value = '';
  if (!right.value) return focusOn('[aria-invalid=true]');
  if (nothing.value) {
    error.value = t('vatFiled.slips.nothing');
    return focusOn('input');
  }
  saving.value = true;
  try {
    const own =
      then &&
      besideFiled(
        then.net,
        Object.fromEntries(
          Object.entries(record.figures).map(([l, v]) => [l, dongOf(v)])
        ) as Partial<Record<FiledLine, bigint>>
      );
    await api.setApprovalSettings(token(), {
      vatFiled: {
        period,
        // The same figures, with what they are made of.
        kind: 'corrected',
        record: record.record,
        filedOn: record.filedOn,
        figures: record.figures,
        ...(own
          ? { shown: { '40': String(own['40']), '43': String(own['43']) } }
          : {}),
        slips: slips.value.map((s) => {
          const n = typed(s);
          return { slip: s.slip, vat: n === null ? null : String(n) };
        }),
      },
      ...ownerAct(session.name, t('vatFiled.reason')),
    });
    open.value = false;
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
</script>

<template>
  <component
    :is="open ? 'form' : 'div'"
    v-if="slips.length"
    :id="id('all')"
    class="space-y-3 border-t border-border pt-3"
    novalidate
    data-test="vat-filed-slips"
    @submit.prevent="save"
  >
    <h3 class="text-sm font-semibold">{{ t('vatFiled.slips.title') }}</h3>
    <p v-if="open || waiting" class="text-sm" data-test="vat-filed-slips-ask">
      {{ t('vatFiled.slips.ask') }}
    </p>
    <HelpText v-if="open" :id="id('help')">{{
      t('vatFiled.slips.empty')
    }}</HelpText>
    <ul class="space-y-4">
      <li
        v-for="(s, k) in slips"
        :key="s.slip"
        class="grid items-start gap-x-4 gap-y-2 text-sm sm:grid-cols-2"
        data-test="vat-filed-slip"
      >
        <div class="min-w-0 space-y-1">
          <p class="wrap-anywhere font-medium">
            {{ t('customs.slip', { no: s.slipNo }) }} ·
            <!-- Not while something is typed: it would be lost. -->
            <template v-if="open">{{
              t('customs.back', { name: s.declaration })
            }}</template>
            <router-link
              v-else
              class="link"
              :to="{
                name: 'customs-declaration',
                params: { name: s.declaration },
              }"
              data-test="vat-filed-slip-link"
              >{{ t('customs.back', { name: s.declaration }) }}</router-link
            >
          </p>
          <p class="tabular-nums text-text-muted">
            {{
              t('vatFiled.slips.paid', {
                date: day(s.day),
                amount: money(dongOf(s.vat)),
              })
            }}
          </p>
          <p
            v-if="dongOf(s.elsewhere) > 0n"
            class="tabular-nums text-text-muted"
            data-test="vat-filed-slip-elsewhere"
          >
            {{
              t('vatFiled.slips.elsewhere', {
                amount: money(dongOf(s.elsewhere)),
              })
            }}
          </p>
        </div>
        <div v-if="open" class="min-w-0 space-y-1">
          <Label :for="id(k)">{{ t('vatFiled.slips.field') }}</Label>
          <Input
            :id="id(k)"
            v-model="text[s.slip]"
            inputmode="numeric"
            autocomplete="off"
            :aria-invalid="tried && wrong[s.slip] ? 'true' : undefined"
            :aria-describedby="id('help')"
            data-test="vat-filed-slip-amount"
          />
          <FieldError v-if="tried && wrong[s.slip]" field="vatFiled">{{
            wrong[s.slip]
          }}</FieldError>
        </div>
        <p
          v-else
          class="tabular-nums"
          :class="s.answer === null ? 'font-medium' : ''"
          data-test="vat-filed-slip-answer"
        >
          {{ answerOf(s) }}
        </p>
      </li>
    </ul>
    <template v-if="open">
      <dl
        class="grid max-w-md grid-cols-2 gap-x-4 gap-y-1 text-sm tabular-nums"
        data-test="vat-filed-slips-sums"
      >
        <dt>{{ t('vatFiled.slips.filed') }}</dt>
        <dd class="text-right">{{ money(filed) }}</dd>
        <dt>{{ t('vatFiled.slips.given') }}</dt>
        <dd class="text-right">
          {{ right ? money(given) : t('vatFiled.slips.unclear') }}
        </dd>
        <dt>{{ t('vatFiled.slips.rest') }}</dt>
        <dd class="text-right">
          {{ right ? money(filed - given) : t('vatFiled.slips.unclear') }}
        </dd>
        <dt>{{ t('vatFiled.slips.unanswered') }}</dt>
        <dd class="text-right">{{ unanswered }}</dd>
      </dl>
      <Alert v-if="error" tone="error" data-test="vat-filed-slips-error">{{
        error
      }}</Alert>
      <div class="flex flex-wrap gap-2">
        <Button
          type="submit"
          :loading="saving"
          data-test="vat-filed-slips-save"
          >{{ t('vatFiled.slips.save') }}</Button
        >
        <Button
          type="button"
          variant="outline"
          data-test="vat-filed-slips-cancel"
          @click="cancel"
          >{{ t('householdTax.cancel') }}</Button
        >
      </div>
    </template>
    <Button
      v-else-if="owner"
      variant="outline"
      size="sm"
      data-test="vat-filed-slips-open"
      @click="begin"
      >{{
        t(waiting ? 'vatFiled.slips.open' : 'vatFiled.slips.change')
      }}</Button
    >
  </component>
</template>
