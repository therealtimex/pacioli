<script setup lang="ts">
/**
 * issue 111 (task vn11; Product/UX 3, S3-6): the VND rates recorded, one row
 * per day, currency, rate and source (the agent records per document, so a
 * day can have several). Change says how many documents it changes; the
 * earlier rate stays in each document's history.
 */
import { computed, nextTick, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { NO_REASON_GIVEN } from '../lib/fctTerms';
import { amt, day, num } from '../lib/format';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import {
  docKey,
  newEdit,
  inDong,
  isFar,
  meanwhileOf,
  SOURCE_MAX,
  typedRate,
} from '../lib/vndRates';
import type { RateEdit, RecordedGroup } from '../lib/vndRates';
import { periodName } from '../lib/carLimit';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import VndRateDocs from './VndRateDocs.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  groups: RecordedGroup[];
  booksCurrency: string;
  owner: boolean;
  /** Held by the page: it outlives this list. */
  edit: RateEdit;
}>();
const emit = defineEmits<{
  (e: 'saved', out: { count: number; actionId: string | null }): void;
}>();

const STEP = 25;
const limit = ref(STEP);
/** The row being changed, when this period has it. */
const open = computed(() =>
  props.groups.some((g) => g.key === props.edit.group?.key)
    ? props.edit.group
    : null
);
const form = computed(() => props.edit);
const tried = ref(false);
const sending = ref(false);
const error = ref('');

const read = computed(() => {
  const text = form.value.rate.trim();
  if (!text) return null;
  // Not touched (only the source changes): the rate as recorded. Written
  // out, "170.123" alone could be read two ways.
  return open.value && text === num(open.value.rate)
    ? { rate: open.value.rate }
    : typedRate(text, session.lang);
});
const rate = computed(() =>
  read.value && 'rate' in read.value ? read.value.rate : null
);
const far = computed(
  () => !!open.value && !!rate.value && isFar(rate.value, open.value.rate)
);
/** Issue 470: the recorded returns whose VAT the new rate would change. */
const filedPeriods = computed(() => [
  ...new Set(
    (open.value?.docs ?? []).flatMap((d) =>
      d.filed && rate.value && Number(d.filed.rate) !== Number(rate.value)
        ? [d.filed.period]
        : []
    )
  ),
]);
const filedNames = computed(() =>
  filedPeriods.value.map((p) => periodName(p, session.lang, t)).join(', ')
);
const result = computed(() => {
  const d = open.value?.docs.find((x) => Number(x.amount));
  return d && rate.value
    ? t('rates.result', {
        rate: num(rate.value),
        amount: `${amt(d.amount, d.currency)} ${d.currency}`,
        dong: amt(inDong(d.amount, rate.value), 'VND'),
      })
    : '';
});
const problem = computed(() => {
  if (!tried.value) return '';
  if (!read.value) return t('rates.r.empty');
  if ('rate' in read.value) return '';
  return read.value.problem === 'twoWays'
    ? t('rates.r.twoWays', {
        grouped: num(read.value.grouped),
        plain: read.value.grouped,
        decimal: num(read.value.decimal),
      })
    : t(`rates.r.${read.value.problem}`, {
        example: num('25432.5'),
        currency: open.value?.currency ?? '',
      });
});

async function focus(target: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(target)?.focus();
}
const openerId = (g: RecordedGroup) =>
  `rates-change-${g.key.replace(/[^\w-]/g, '_')}`;
function start(g: RecordedGroup) {
  Object.assign(props.edit, {
    group: { ...g, docs: g.docs.map((d) => ({ ...d })) },
    rate: num(g.rate),
    source: g.source,
    why: '',
    sure: false,
  });
  tried.value = false;
  error.value = '';
  void focus('rates-new-rate');
}
async function cancel() {
  const g = open.value;
  Object.assign(props.edit, newEdit());
  if (g) await focus(openerId(g));
}
function typed(v: string) {
  form.value.rate = v;
  form.value.sure = false;
}
async function save() {
  const g = open.value;
  if (!g || sending.value) return;
  tried.value = true;
  error.value = '';
  if (!rate.value) return focus('rates-new-rate');
  if (far.value && !form.value.sure) return focus('rates-new-sure');
  if (!form.value.source.trim()) return focus('rates-new-source');
  sending.value = true;
  let failed = false;
  try {
    const out = await api.setApprovalSettings(token(), {
      vndRates: {
        rates: g.docs.map((d) => ({
          referenceType: d.referenceType,
          referenceName: d.referenceName,
          rate: rate.value as string,
          source: form.value.source.trim(),
          seen: d.name,
        })),
      },
      ...ownerAct(session.name, form.value.why.trim() || NO_REASON_GIVEN),
    });
    Object.assign(props.edit, newEdit());
    emit('saved', {
      count: out.vndRatesRequest?.recorded ?? 0,
      actionId: out.vndRatesRequest?.actionId ?? null,
    });
  } catch (err) {
    const other = meanwhileOf(err);
    failed = true;
    if (other) {
      // Said here, with what was typed kept: saving again replaces it.
      for (const o of other)
        for (const d of g.docs)
          if (docKey(d) === docKey(o)) d.name = o.name ?? '';
      error.value = t('rates.r.meanwhileAgain', {
        document: other[0].referenceName,
        rate: other[0].rate ? num(other[0].rate) : '',
        source: other[0].source ?? '',
        who: other[0].recordedBy ?? '',
      });
    } else error.value = handleError(err);
  } finally {
    sending.value = false;
  }
  if (failed) await focus('rates-new-error');
}
</script>

<template>
  <div class="space-y-3">
    <ul class="border-t border-border-subtle" data-test="rates-recorded">
      <li
        v-for="g in groups.slice(0, limit)"
        :key="g.key"
        class="space-y-2 border-b border-border-subtle py-2"
        data-test="rates-group"
      >
        <div class="gap-x-4 space-y-1 lg:flex lg:space-y-0">
          <h3
            class="
              tnum
              w-24
              flex-shrink-0
              whitespace-nowrap
              text-sm
              font-medium
            "
          >
            {{ day(g.date) }}
          </h3>
          <div class="space-y-1 text-sm lg:w-80 lg:flex-shrink-0">
            <p class="tnum font-medium">
              {{
                t('rates.perUnit', { rate: num(g.rate), currency: g.currency })
              }}
            </p>
            <p class="wrap-anywhere text-text-muted">
              <WholeText :text="g.source" />
            </p>
            <Button
              v-if="owner && open?.key !== g.key"
              :id="openerId(g)"
              variant="outline"
              size="sm"
              :disabled="open !== null"
              :aria-label="
                t('rates.changeFor', { date: day(g.date), rate: num(g.rate) })
              "
              data-test="rates-change"
              @click="start(g)"
              >{{ t('rates.setup.change') }}</Button
            >
          </div>
          <VndRateDocs
            class="lg:flex-1"
            :docs="g.docs"
            :books-currency="booksCurrency"
          />
        </div>
        <form
          v-if="open?.key === g.key"
          class="max-w-prose space-y-3"
          data-test="rates-change-form"
          @submit.prevent="save"
        >
          <p class="text-sm font-medium" data-test="rates-change-count">
            {{ tn('rates.changes', g.docs.length) }}
          </p>
          <div class="space-y-1">
            <Label for="rates-new-rate">{{
              t('rates.new', { currency: g.currency })
            }}</Label>
            <Input
              id="rates-new-rate"
              :model-value="form.rate"
              class="tnum"
              inputmode="decimal"
              autocomplete="off"
              maxlength="40"
              :aria-invalid="!!problem"
              aria-describedby="rates-new-said"
              data-test="rates-new-rate"
              @update:model-value="typed"
            />
            <div id="rates-new-said" class="space-y-1 text-sm">
              <p v-if="result" class="tnum text-text-muted">{{ result }}</p>
              <FieldError v-if="problem" field="rate">{{ problem }}</FieldError>
              <template v-if="far">
                <p class="text-status-warn-fg">
                  <WholeText
                    :text="
                      t('rates.doubt.far', {
                        rate: num(g.rate),
                        date: day(g.date),
                        currency: g.currency,
                      })
                    "
                  />
                </p>
                <label class="flex items-start gap-2">
                  <input
                    id="rates-new-sure"
                    v-model="form.sure"
                    type="checkbox"
                    class="mt-1"
                    data-test="rates-new-sure"
                  />
                  <span>{{ t('rates.sure') }}</span>
                </label>
              </template>
            </div>
          </div>
          <div class="space-y-1">
            <Label for="rates-new-source">{{ t('rates.source.day') }}</Label>
            <Input
              id="rates-new-source"
              v-model="form.source"
              autocomplete="off"
              :maxlength="SOURCE_MAX"
              :aria-invalid="tried && !form.source.trim()"
              data-test="rates-new-source"
            />
            <FieldError v-if="tried && !form.source.trim()" field="source">{{
              t('rates.r.source')
            }}</FieldError>
          </div>
          <div class="space-y-1">
            <Label for="rates-why">{{ t('rates.why') }}</Label>
            <Input
              id="rates-why"
              v-model="form.why"
              autocomplete="off"
              maxlength="500"
              data-test="rates-why"
            />
            <HelpText>{{ t('rates.why.help') }}</HelpText>
          </div>
          <Alert v-if="filedPeriods.length" tone="warn" data-test="rates-filed">
            <p class="font-medium">{{ t('rates.filed.title') }}</p>
            <p>
              <WholeText
                :text="
                  open.docs.length === 1
                    ? t('rates.filed.single', { period: filedNames })
                    : tn('rates.filed.body', open.docs.length, {
                        period: filedNames,
                      })
                "
              />
            </p>
          </Alert>
          <Alert
            v-if="error"
            id="rates-new-error"
            tone="error"
            tabindex="-1"
            data-test="rates-change-error"
            ><WholeText :text="error"
          /></Alert>
          <div class="flex flex-wrap gap-2">
            <Button
              type="submit"
              :loading="sending"
              data-test="rates-change-save"
              >{{ t('rates.save') }}</Button
            >
            <Button
              variant="outline"
              :disabled="sending"
              data-test="rates-change-cancel"
              @click="cancel"
              >{{ t('decide.cancel') }}</Button
            >
          </div>
        </form>
      </li>
    </ul>
    <Button
      v-if="groups.length > limit"
      variant="outline"
      size="sm"
      data-test="rates-recorded-more"
      @click="limit += STEP"
      >{{
        t('rates.moreRows', {
          count: String(Math.min(STEP, groups.length - limit)),
        })
      }}</Button
    >
  </div>
</template>
