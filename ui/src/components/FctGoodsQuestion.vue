<script setup lang="ts">
/**
 * issue 382: are this contractor's goods and services priced separately? The
 * owner's, in place under the contractor on the Foreign contractors page, as
 * FctTermsForm is.
 *
 * - One question for all their bills. "Nobody has said" stays a choice, so
 *   that an answer can be taken back.
 * - A bill can have an answer of its own. Its lines with VAT on imports are
 *   goods by themselves; the owner ticks other imported goods.
 * - A yes contradicts the corporate tax for values that aren't split: the
 *   choice is off and says why. With rates that are seldom for services, the
 *   owner says that they have checked them.
 * - Save sends one request for each answer that changed, the contractor's
 *   first. If one is refused, those before it are saved and said to be; Save
 *   again sends the rest.
 */
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { amt, day } from '../lib/format';
import {
  billPick,
  billWithoutGoods,
  goodsBodies,
  isUnsplit,
  pickOf,
  ratesInDoubt,
  type BillPick,
  type ContractorGoods,
  type GoodsBill,
  type GoodsPick,
} from '../lib/fctGoods';
import {
  monthRuns,
  NO_REASON_GIVEN,
  rateWords,
  runWords,
  type FctContractor,
} from '../lib/fctTerms';
import { errorWords } from '../lib/pageState';
import { reportState } from '../lib/reportPage';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Notice from './ui/Notice.vue';
import StateBlock from './ui/StateBlock.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{ contractor: FctContractor; idBase: string }>();
const emit = defineEmits<{
  (
    e: 'saved',
    out: { party: string; changed: boolean; actionId: string | null }
  ): void;
  /** `saved`: some answers were, before one was refused. */
  (e: 'cancel', saved: boolean): void;
}>();

const id = (part: string) => `${props.idBase}-goods-${part}`;
const now = ref<FctContractor>(props.contractor);
const pick = ref<GoodsPick>(pickOf(props.contractor.goods?.apart));
const bills = ref<GoodsBill[]>([]);
const picks = reactive<Record<string, BillPick>>({});
const sure = ref(false);
const issue = ref<{ at: string; words: string } | null>(null);
const error = ref('');
const sending = ref(false);
const savedSome = ref(false);

// It fills in the answers below, so nothing but this form reads it again.
const view = useLoad(async () => {
  const out = await api.view<{ contractorGoods: ContractorGoods }>(
    token(),
    'contractor-goods',
    { party: props.contractor.party }
  );
  bills.value = out.contractorGoods.bills;
  for (const b of bills.value) picks[b.bill] = billPick(b);
  return out.contractorGoods;
}, undefined, { stays: true });
const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);

const unsplit = computed(() => isUnsplit(now.value));
const anyYes = computed(
  () =>
    pick.value === 'yes' ||
    bills.value.some((b) => picks[b.bill]?.apart === 'yes')
);
const askRates = computed(() => ratesInDoubt(now.value) && anyYes.value);
const ratesNow = computed(() =>
  [
    now.value.terms.vatGroup
      ? `${t('fctTerms.col.vat')}: ${rateWords(
          'vat',
          now.value.terms.vatGroup,
          now.value.vatPercent,
          session.lang,
          t
        )}`
      : '',
    now.value.terms.citLine
      ? `${t('fctTerms.col.cit')}: ${rateWords(
          'cit',
          now.value.terms.citLine,
          now.value.citPercent,
          session.lang,
          t
        )}`
      : '',
  ]
    .filter(Boolean)
    .join('; ')
);
const bodies = () =>
  goodsBodies(now.value, pick.value, bills.value, picks, sure.value);
const changes = computed(() => bodies().length > 0);
const months = computed(() =>
  monthRuns(now.value.returnMonths)
    .map((r) => runWords(r, session.lang, t))
    .join(', ')
);

const ALL = [
  ['yes', 'fctTerms.f.yes'],
  ['no', 'fctTerms.f.no'],
  ['', 'fctGoods.unsaid'],
] as const;
const ONE = [
  ['', 'fctGoods.asOthers'],
  ['yes', 'fctTerms.f.yes'],
  ['no', 'fctTerms.f.no'],
] as const;
const billId = (b: string, part: string) =>
  id(`${encodeURIComponent(b).replace(/%/g, '_')}-${part}`);
function tick(bill: string, line: string, on: boolean) {
  const its = picks[bill];
  its.goods = on ? [...its.goods, line] : its.goods.filter((l) => l !== line);
}
const lineWords = (l: GoodsBill['lines'][number]) =>
  l.description && l.description !== l.item
    ? `${l.item}: ${l.description}`
    : l.item;

async function focus(target: string) {
  await nextTick();
  if (typeof document === 'undefined') return;
  const el = document.getElementById(target);
  // An answer inside a closed bill can't take the focus.
  const closed = el?.closest('details');
  if (closed) closed.open = true;
  el?.focus();
}

async function save() {
  if (sending.value) return;
  issue.value = null;
  error.value = '';
  const none = billWithoutGoods(bills.value, picks);
  if (none) {
    issue.value = { at: none, words: t('fctGoods.r.noGoods') };
    return focus(billId(none, 'issue'));
  }
  if (askRates.value && !sure.value) {
    issue.value = { at: 'rates', words: t('fctGoods.r.rates') };
    return focus(id('sure'));
  }
  const todo = bodies();
  if (!todo.length)
    return emit('saved', {
      party: now.value.party,
      changed: savedSome.value,
      actionId: null,
    });
  sending.value = true;
  let failed = false;
  let last: string | null = null;
  try {
    for (const body of todo) {
      const out = await api.setApprovalSettings(token(), {
        goodsPricedApart: body,
        ...ownerAct(session.name, NO_REASON_GIVEN),
      });
      last = out.goodsPricedApartRequest?.actionId ?? last;
      savedSome.value = true;
      // What is saved isn't sent again.
      if (!body.bill)
        now.value = {
          ...now.value,
          goods: {
            savedOn: null,
            bills: 0,
            unanswered: 0,
            ...now.value.goods,
            apart: body.apart,
          },
        };
      else
        bills.value = bills.value.map((b) =>
          b.bill === body.bill
            ? {
                ...b,
                apart: body.apart,
                lines: b.lines.map((l) => ({
                  ...l,
                  named: body.goods?.includes(l.name) ?? false,
                })),
              }
            : b
        );
    }
  } catch (err) {
    failed = true;
    error.value = savedSome.value
      ? t('fctGoods.r.partly', { error: handleError(err) })
      : handleError(err);
  } finally {
    sending.value = false;
  }
  if (failed) return focus(id('save'));
  emit('saved', { party: now.value.party, changed: true, actionId: last });
}

onMounted(async () => {
  await focus(id(`all-${pick.value || 'unsaid'}`));
  await view.load();
});
</script>

<template>
  <form
    class="space-y-4"
    novalidate
    :aria-labelledby="id('title')"
    data-test="fct-goods"
    @submit.prevent="save"
    @keydown.esc.prevent="emit('cancel', savedSome)"
  >
    <h3 :id="id('title')" class="font-semibold wrap-anywhere">
      {{ t('fctGoods.title', { party: contractor.party }) }}
    </h3>
    <div class="space-y-1 text-sm">
      <p>
        {{ t('fctGoods.yesMeans')
        }}<template v-if="now.terms.treatyCitReliefPercent"
          >{{ ' ' }}{{ t('fctGoods.relief') }}</template
        >
      </p>
      <p>{{ t('fctGoods.noMeans') }}</p>
      <p class="text-text-muted">{{ t('fctGoods.border') }}</p>
    </div>
    <Notice v-if="unsplit" level="attention" data-test="fct-goods-unsplit">{{
      t('fctGoods.unsplit')
    }}</Notice>

    <fieldset class="space-y-2" data-test="fct-goods-all">
      <legend class="text-sm font-medium">{{ t('fctGoods.all') }}</legend>
      <label v-for="[v, key] in ALL" :key="v" class="radio break-words">
        <input
          :id="id(`all-${v || 'unsaid'}`)"
          type="radio"
          :name="id('all')"
          :value="v"
          :checked="pick === v"
          :disabled="v === 'yes' && unsplit"
          autocomplete="off"
          :data-test="`fct-goods-all-${v || 'unsaid'}`"
          @change="pick = v"
        />
        <span class="min-w-0 flex-1">{{ t(key) }}</span>
      </label>
    </fieldset>

    <section class="space-y-2" :aria-labelledby="id('bills')">
      <h4 :id="id('bills')" class="text-sm font-medium">
        {{ t('fctGoods.bills') }}
      </h4>
      <p class="text-sm text-text-muted">{{ t('fctGoods.billsHelp') }}</p>
      <StateBlock
        :state="block"
        :rows="2"
        :error="errorWords(view.error.value)"
        retry-focus="block"
        @retry="view.load()"
      >
        <p
          v-if="!bills.length"
          class="text-sm text-text-muted"
          data-test="fct-goods-no-bills"
        >
          {{ t('fctGoods.noBills') }}
        </p>
        <details
          v-for="b in bills"
          :key="b.bill"
          class="mt-2 rounded-md border border-border px-3"
          :open="b.apart !== null"
          :data-test="`fct-goods-bill-${b.bill}`"
        >
          <summary class="cursor-pointer py-3 text-sm wrap-anywhere">
            <span class="font-medium">{{ b.bill }}</span
            >{{ ' ' }}{{ day(b.date) }}, {{ amt(b.total, b.currency) }}
            {{ b.currency
            }}<template v-if="b.lines.some((l) => l.imported)"
              >. {{ t('fctGoods.hasImported') }}</template
            >
          </summary>
          <fieldset v-if="picks[b.bill]" class="min-w-0 space-y-2 pb-3">
            <legend class="sr-only">
              {{ t('fctGoods.billFor', { bill: b.bill }) }}
            </legend>
            <label v-for="[v, key] in ONE" :key="v" class="radio break-words">
              <input
                :id="billId(b.bill, v || 'others')"
                type="radio"
                :name="billId(b.bill, 'apart')"
                :value="v"
                :checked="picks[b.bill].apart === v"
                :disabled="v === 'yes' && unsplit"
                autocomplete="off"
                :data-test="`fct-goods-${b.bill}-${v || 'others'}`"
                @change="picks[b.bill].apart = v"
              />
              <span class="min-w-0 flex-1">{{ t(key) }}</span>
            </label>
            <fieldset
              v-if="picks[b.bill].apart === 'yes'"
              class="min-w-0 space-y-2"
              :aria-describedby="
                issue?.at === b.bill ? billId(b.bill, 'issue') : undefined
              "
            >
              <legend class="text-sm font-medium">
                {{ t('fctGoods.lines') }}
              </legend>
              <p class="text-sm text-text-muted">
                {{ t('fctGoods.linesHelp') }}
              </p>
              <label
                v-for="l in b.lines"
                :key="l.name"
                class="radio break-words"
              >
                <input
                  type="checkbox"
                  :checked="l.imported || picks[b.bill].goods.includes(l.name)"
                  :disabled="l.imported"
                  autocomplete="off"
                  :data-test="`fct-goods-line-${l.name}`"
                  @change="
                    tick(
                      b.bill,
                      l.name,
                      ($event.target as HTMLInputElement).checked
                    )
                  "
                />
                <span class="min-w-0 flex-1 wrap-anywhere">
                  <WholeText :text="lineWords(l)" />
                  <span class="block text-text-muted"
                    >{{ amt(l.amount, b.currency) }} {{ b.currency
                    }}<template v-if="l.imported"
                      >. {{ t('fctGoods.lineImported') }}</template
                    ></span
                  >
                </span>
              </label>
              <FieldError
                v-if="issue?.at === b.bill"
                :id="billId(b.bill, 'issue')"
                tabindex="-1"
                field="goods"
                data-test="fct-goods-none"
                >{{ issue.words }}</FieldError
              >
            </fieldset>
          </fieldset>
        </details>
        <p
          v-if="view.data.value?.more"
          class="mt-2 text-sm text-text-muted"
          data-test="fct-goods-more"
        >
          {{ t('fctGoods.more', { count: String(view.data.value.more) }) }}
        </p>
      </StateBlock>
    </section>

    <div v-if="askRates" class="space-y-1" data-test="fct-goods-rates">
      <p class="text-sm">{{ t('fctGoods.rates', { rates: ratesNow }) }}</p>
      <label class="radio break-words">
        <input
          :id="id('sure')"
          type="checkbox"
          :checked="sure"
          :aria-describedby="issue?.at === 'rates' ? id('rates') : undefined"
          autocomplete="off"
          data-test="fct-goods-sure"
          @change="sure = ($event.target as HTMLInputElement).checked"
        />
        <span class="min-w-0 flex-1">{{ t('fctGoods.sure') }}</span>
      </label>
      <FieldError
        v-if="issue?.at === 'rates'"
        :id="id('rates')"
        field="ratesAreForServices"
        data-test="fct-goods-rates-issue"
        >{{ issue.words }}</FieldError
      >
    </div>

    <div role="status">
      <Notice
        v-if="changes && months"
        level="attention"
        data-test="fct-goods-months"
      >
        <p>{{ t('fctTerms.months.change', { months }) }}</p>
        <p>{{ t('fctTerms.months.filed') }}</p>
      </Notice>
    </div>
    <p class="text-sm text-text-muted">{{ t('fctTerms.f.posted') }}</p>
    <Alert v-if="error" tone="error" data-test="fct-goods-error">{{
      error
    }}</Alert>
    <div class="flex flex-col gap-2 sm:flex-row">
      <Button
        :id="id('save')"
        type="submit"
        variant="outline"
        class="w-full sm:w-auto"
        :loading="sending"
        data-test="fct-goods-save"
        >{{ t('fctTerms.f.save') }}</Button
      >
      <Button
        type="button"
        variant="outline"
        class="w-full sm:w-auto"
        :disabled="sending"
        data-test="fct-goods-cancel"
        @click="emit('cancel', savedSome)"
        >{{ t('fctTerms.f.cancel') }}</Button
      >
    </div>
  </form>
</template>
