<script setup lang="ts">
/**
 * Issue 265 (task co1 round 2 step 5; Product/UX PRODUCTUX-5): what the
 * owner still has to say before a cooperative's year can be split, in the
 * place of the figures. First a summary of the four questions with their
 * amounts, and one of them open at a time, agreements first; any can be
 * opened, and each is recorded by itself. A closed question keeps what was
 * typed (hidden, not removed). Under the summary, quietly, that the year can't be
 * separated. Nothing is chosen for the owner; an answer the books have
 * moved away from comes back filled in, to look at again. Without `owner`,
 * the questions alone.
 */
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import {
  SPLIT_BLOCKS,
  blockAmount,
  inField,
  partsBy,
  statementOf,
  taxSum,
  typedIn,
  typedWhole,
  type SplitAnswerView,
  type SplitBlock,
  type SplitQuestionsView,
  type SplitSaved,
  type SplitWrite,
} from '../lib/splitQuestions';
import SplitQuestionLines from './SplitQuestionLines.vue';
import SplitRecord from './SplitRecord.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  questions: SplitQuestionsView;
  answers: readonly SplitAnswerView[];
  fiscalYear: string;
  currency: string | null;
  owner: boolean;
}>();
const emit = defineEmits<{ (e: 'saved', answer: SplitSaved): void }>();

const money = (v: string) => amt(v, props.currency);
const blocks = computed(() =>
  SPLIT_BLOCKS.filter((b) => props.questions.open.includes(b))
);
/** The block that is open; null: the owner closed it. */
const open = ref<SplitBlock | null>(blocks.value[0] ?? null);
const blockId = (b: SplitBlock) => `split-${b}`;
/** Recorded here: the page reads the year again, then the keyboard goes to
 * the question it was in, or to the next one when that is answered. */
let recorded = false;
function saved(answer: SplitSaved) {
  recorded = true;
  emit('saved', answer);
}
watch(
  () => props.questions,
  async (now, was) => {
    const left = SPLIT_BLOCKS.filter((b) => now.open.includes(b));
    if (open.value && !left.includes(open.value)) {
      const at = SPLIT_BLOCKS.indexOf(open.value);
      open.value =
        left.find((b) => SPLIT_BLOCKS.indexOf(b) > at) ?? left[0] ?? null;
    } else if (!was.open.length) open.value = left[0] ?? null;
    if (!recorded) return;
    recorded = false;
    await nextTick();
    if (open.value && typeof document !== 'undefined')
      document.getElementById(`${blockId(open.value)}-toggle`)?.focus();
  }
);

/* ---- 1. agreements ---- */
type Agreed = { kind: string; began: string; ended: string; tried: boolean };
/** A member can be asked about twice: a sale of another year may decide. */
type Asked = SplitQuestionsView['agreements'][number];
const keyOf = (a: Asked) => `${a.fiscalYear} ${a.party}`;
const agreed = reactive<Record<string, Agreed>>({});
const agreedOf = (a: Asked): Agreed =>
  (agreed[keyOf(a)] ??= { kind: '', began: '', ended: '', tried: false });
const endsBefore = (a: Agreed) => !!a.ended && !!a.began && a.ended < a.began;
function writeAgreement(a: Asked): SplitWrite | null {
  const { party, fiscalYear } = a;
  const { kind, began, ended } = agreedOf(a);
  if (kind === 'none') return { noMemberAgreement: { party, fiscalYear } };
  if (kind !== 'written' || !began || endsBefore(agreedOf(a))) return null;
  return { memberAgreement: { party, began, ended: ended || null } };
}
function savedAgreement(a: Asked, answer: SplitSaved) {
  delete agreed[keyOf(a)];
  saved(answer);
}

/* ---- 3. management costs ---- */
const tried = reactive({ management: false, tax: false });
const basis = reactive({ a: '', b: '', words: '' });
const typedBasis = computed(() => ({
  a: typedWhole(basis.a, session.lang),
  b: typedWhole(basis.b, session.lang),
}));
const shares = computed(() =>
  partsBy(
    props.questions.management?.amount ?? '0',
    typedBasis.value.a,
    typedBasis.value.b
  )
);
function writeBasis(): SplitWrite | null {
  const { a, b } = typedBasis.value;
  if (!shares.value || !a || !b || !basis.words.trim()) return null;
  return {
    cooperativeYear: {
      fiscalYear: props.fiscalYear,
      kind: 'management-basis',
      basis: { numerator: a, denominator: b, words: basis.words.trim() },
    },
  };
}

/* ---- 4. income tax ---- */
const PARTS = ['members', 'others', 'fund'] as const;
const tax = reactive({ members: '', others: '', fund: '' });
const typedTax = computed(() =>
  PARTS.map((p) => typedIn(props.currency, tax[p], session.lang))
);
const taxNow = computed(() =>
  taxSum(typedTax.value, props.questions.tax?.amount ?? '0')
);
function writeTax(): SplitWrite | null {
  const [members, others, fund] = typedTax.value;
  if (!taxNow.value.fits || !members || !others || !fund) return null;
  return {
    cooperativeYear: {
      fiscalYear: props.fiscalYear,
      kind: 'tax',
      tax: { members, others, fund },
    },
  };
}

/* ---- an earlier answer the books have moved away from ---- */
const before = (kind: string) => {
  const a = statementOf(props.answers, kind);
  return a?.moved && a.value ? { ...a, value: a.value } : null;
};
const oldBasis = computed(() => before('management-basis'));
const oldTax = computed(() => before('tax'));
const typedAny = (of: Record<string, string>) =>
  Object.values(of).some((v) => v);
watch(
  [oldBasis, oldTax],
  () => {
    const field = (v: unknown) => inField(String(v ?? ''), session.lang);
    const b = oldBasis.value?.value;
    if (b && !typedAny(basis))
      Object.assign(basis, {
        a: field(b.numerator),
        b: field(b.denominator),
        words: String(b.words ?? ''),
      });
    const x = oldTax.value?.value;
    if (x && !typedAny(tax))
      Object.assign(tax, {
        members: field(x.members),
        others: field(x.others),
        fund: field(x.fund),
      });
  },
  { immediate: true }
);

/* ---- the year can't be separated ---- */
const notSeparable = ref(false);
const writeNotSeparable = (): SplitWrite => ({
  cooperativeYear: { fiscalYear: props.fiscalYear, kind: 'not-separable' },
});
</script>

<template>
  <Card class="space-y-4 p-4" data-test="split-questions">
    <div class="space-y-1">
      <h2 class="font-semibold">
        {{ t('dist.q.title', { year: fiscalYear }) }}
      </h2>
      <p role="status" data-test="split-count">
        {{ t('dist.q.count', { count: blocks.length }) }}
      </p>
      <p v-if="!owner" class="text-sm" data-test="split-owner-only">
        {{ t('dist.q.ownerOnly') }}
      </p>
    </div>

    <div class="divide-y divide-border border-y border-border">
      <section
        v-for="b in blocks"
        :key="b"
        class="py-2"
        data-test="split-block"
        :data-block="b"
      >
        <h3>
          <button
            :id="`${blockId(b)}-toggle`"
            type="button"
            class="
              flex
              w-full
              flex-wrap
              justify-between
              gap-x-4
              py-1
              text-left
              font-medium
            "
            :aria-expanded="open === b ? 'true' : 'false'"
            :aria-controls="blockId(b)"
            data-test="split-toggle"
            @click="open = open === b ? null : b"
          >
            <span class="link">{{
              t(`dist.q.block.${b}`, {
                count:
                  b === 'agreements'
                    ? questions.agreements.length
                    : questions.lines.length,
              })
            }}</span>
            <span
              v-if="blockAmount(questions, b) !== null"
              class="tnum whitespace-nowrap"
              >{{ money(blockAmount(questions, b) ?? '') }}</span
            >
          </button>
        </h3>

        <div
          :hidden="open !== b"
          :id="blockId(b)"
          class="space-y-4 pb-2 pt-2"
          :data-test="blockId(b)"
        >
          <template v-if="b === 'agreements'">
            <p class="max-w-prose text-sm">{{ t('dist.q.agreements.why') }}</p>
            <p v-if="owner" class="max-w-prose text-sm">
              {{ t('dist.q.agreements.only') }}
            </p>
            <section
              v-for="(a, i) in questions.agreements"
              :key="keyOf(a)"
              class="space-y-2 border-t border-border pt-3"
              data-test="split-agreement"
              :data-party="a.party"
            >
              <h4 class="font-medium wrap-anywhere">
                <RouterLink class="link" to="/members">{{
                  a.party
                }}</RouterLink>
              </h4>
              <details class="text-sm">
                <summary>
                  {{
                    t('dist.q.agreements.business', {
                      count: a.documents.length,
                      amount: money(a.amount),
                      first: day(a.first),
                      last: day(a.last),
                    })
                  }}
                </summary>
                <ul class="space-y-1 pt-1">
                  <li
                    v-for="x in a.documents"
                    :key="`${x.schemaName} ${x.name} ${x.by?.name ?? ''}`"
                    class="flex flex-wrap justify-between gap-x-4"
                  >
                    <span
                      >{{ day(x.date) }}
                      <RouterLink
                        class="link"
                        :to="{
                          name: 'document',
                          params: { schemaName: x.schemaName, name: x.name },
                        }"
                        >{{ x.name }}</RouterLink
                      ><template v-if="x.by"
                        >:
                        {{
                          t('dist.q.agreements.by', {
                            name: x.by.name,
                            date: day(x.by.date),
                          })
                        }}</template
                      ></span
                    >
                    <span class="tnum">{{ money(x.amount) }}</span>
                  </li>
                </ul>
              </details>
              <template v-if="owner">
                <div class="max-w-md space-y-1">
                  <Label :for="`split-agreed-${i}`">{{
                    t(
                      a.fiscalYear === fiscalYear
                        ? 'dist.q.agreements.kind'
                        : 'dist.q.agreements.kindIn',
                      { name: a.party, year: a.fiscalYear }
                    )
                  }}</Label>
                  <Select
                    :id="`split-agreed-${i}`"
                    v-model="agreedOf(a).kind"
                    data-test="split-agreed"
                  >
                    <option value="">{{ t('dist.q.choose') }}</option>
                    <option value="written">
                      {{ t('dist.q.agreements.written') }}
                    </option>
                    <option value="none">
                      {{ t('dist.q.agreements.none', { year: a.fiscalYear }) }}
                    </option>
                  </Select>
                </div>
                <div
                  v-if="agreedOf(a).kind === 'written'"
                  class="grid max-w-md gap-3 sm:grid-cols-2"
                >
                  <div class="space-y-1">
                    <Label :for="`split-began-${i}`">{{
                      t('dist.q.agreements.began')
                    }}</Label>
                    <DateField
                      :id="`split-began-${i}`"
                      v-model="agreedOf(a).began"
                      blank-when-invalid
                      :error="
                        agreedOf(a).tried && !agreedOf(a).began
                          ? t('dist.q.missing')
                          : null
                      "
                      data-test="split-began"
                    />
                  </div>
                  <div class="space-y-1">
                    <Label :for="`split-ended-${i}`">{{
                      t('dist.q.agreements.ended')
                    }}</Label>
                    <DateField
                      :id="`split-ended-${i}`"
                      v-model="agreedOf(a).ended"
                      optional
                      :error="
                        endsBefore(agreedOf(a))
                          ? t('dist.q.agreements.order')
                          : null
                      "
                      data-test="split-ended"
                    />
                  </div>
                </div>
                <p
                  v-else-if="agreedOf(a).kind === 'none'"
                  class="max-w-prose text-sm"
                  data-test="split-nothing"
                >
                  {{
                    t('dist.q.agreements.noneWhat', {
                      name: a.party,
                      year: a.fiscalYear,
                    })
                  }}
                  {{ t('dist.q.costsToo') }}
                </p>
                <SplitRecord
                  v-if="agreedOf(a).kind"
                  :id="`split-agree-${i}`"
                  :write="() => writeAgreement(a)"
                  @tried="agreedOf(a).tried = true"
                  @saved="(x) => savedAgreement(a, x)"
                />
              </template>
            </section>
          </template>

          <SplitQuestionLines
            v-else-if="b === 'lines'"
            :questions="questions"
            :answers="answers"
            :fiscal-year="fiscalYear"
            :currency="currency"
            :owner="owner"
            @saved="saved"
          />

          <template v-else-if="b === 'management'">
            <p v-if="oldBasis" class="text-sm" data-test="split-moved">
              {{ t('dist.q.moved', { date: day(oldBasis.at.slice(0, 10)) }) }}
            </p>
            <p class="max-w-prose text-sm">{{ t('dist.q.management.why') }}</p>
            <template v-if="owner">
              <div class="grid max-w-md gap-3 sm:grid-cols-2">
                <div class="space-y-1">
                  <Label for="split-basis-a">{{
                    t('dist.q.management.part')
                  }}</Label>
                  <Input
                    id="split-basis-a"
                    v-model="basis.a"
                    inputmode="numeric"
                    autocomplete="off"
                    data-test="split-basis-a"
                  />
                </div>
                <div class="space-y-1">
                  <Label for="split-basis-b">{{
                    t('dist.q.management.whole')
                  }}</Label>
                  <Input
                    id="split-basis-b"
                    v-model="basis.b"
                    inputmode="numeric"
                    autocomplete="off"
                    data-test="split-basis-b"
                  />
                </div>
              </div>
              <p class="text-sm text-text-muted">
                {{
                  t('dist.q.management.revenue', {
                    amount: money(questions.management?.revenue ?? '0'),
                  })
                }}
              </p>
              <p
                v-if="shares"
                role="status"
                class="tnum text-sm"
                data-test="split-shares"
              >
                {{
                  t('dist.q.management.shares', {
                    members: money(shares.members),
                    others: money(shares.others),
                  })
                }}
              </p>
              <FieldError v-else-if="tried.management" field="splitBasis">{{
                t('dist.q.management.bad')
              }}</FieldError>
              <div class="max-w-md space-y-1">
                <Label for="split-basis-words">{{
                  t('dist.q.management.words')
                }}</Label>
                <Input
                  id="split-basis-words"
                  v-model="basis.words"
                  autocomplete="off"
                  data-test="split-basis-words"
                />
                <FieldError
                  v-if="tried.management && !basis.words.trim()"
                  field="splitBasisWords"
                  >{{ t('dist.q.missing') }}</FieldError
                >
              </div>
              <SplitRecord
                id="split-basis"
                :write="writeBasis"
                @tried="tried.management = true"
                @saved="saved"
              />
            </template>
          </template>

          <template v-else>
            <p v-if="oldTax" class="text-sm" data-test="split-moved">
              {{ t('dist.q.moved', { date: day(oldTax.at.slice(0, 10)) }) }}
            </p>
            <p class="max-w-prose text-sm">{{ t('dist.q.tax.why') }}</p>
            <template v-if="owner">
              <div class="grid max-w-2xl gap-3 sm:grid-cols-3">
                <div v-for="(p, i) in PARTS" :key="p" class="space-y-1">
                  <Label :for="`split-tax-${p}`">{{
                    t(`dist.q.tax.${p}`)
                  }}</Label>
                  <Input
                    :id="`split-tax-${p}`"
                    v-model="tax[p]"
                    autocomplete="off"
                    :aria-invalid="
                      tried.tax && typedTax[i] === null ? true : undefined
                    "
                    aria-describedby="split-tax-sum"
                    :data-test="`split-tax-${p}`"
                  />
                  <FieldError
                    v-if="tried.tax && typedTax[i] === null"
                    :field="`splitTax-${p}`"
                    >{{ t('dist.q.tax.bad') }}</FieldError
                  >
                </div>
              </div>
              <p
                id="split-tax-sum"
                role="status"
                class="tnum text-sm"
                data-test="split-tax-sum"
              >
                {{
                  t(taxNow.fits ? 'dist.q.tax.fits' : 'dist.q.tax.sum', {
                    sum: money(taxNow.sum),
                    tax: money(questions.tax?.amount ?? '0'),
                  })
                }}
              </p>
              <SplitRecord
                id="split-tax"
                :write="writeTax"
                @tried="tried.tax = true"
                @saved="saved"
              />
            </template>
          </template>
        </div>
      </section>
    </div>

    <template v-if="owner && !statementOf(answers, 'not-separable')">
      <Button
        v-if="!notSeparable"
        variant="ghost"
        size="sm"
        data-test="split-not-separable"
        @click="notSeparable = true"
        >{{ t('dist.q.notSeparable.open') }}</Button
      >
      <div v-else class="space-y-3" data-test="split-not-separable-ask">
        <p class="max-w-prose text-sm">{{ t('dist.q.notSeparable.what') }}</p>
        <SplitRecord
          id="split-whole"
          cancel
          :label="t('dist.q.notSeparable.record')"
          :write="writeNotSeparable"
          @cancel="notSeparable = false"
          @saved="saved"
        />
      </div>
    </template>
  </Card>
</template>
