<script setup lang="ts">
/**
 * Issue 265 (task co1 round 2 step 5): the amounts of a cooperative's year
 * that need a side, by account. The owner says what each was for; only the
 * purposes the server takes for a line are offered, and none is chosen for
 * them. Rows left at "Choose" aren't sent. A cost account can instead be
 * shared as management costs are. Without `owner`, the list alone.
 */
import { computed, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import { documentTypeName } from '../lib/docTypes';
import {
  choiceIssue,
  lineKey,
  linesByAccount,
  listInForce,
  marksOf,
  namesOf,
  noChoice,
  sideWords,
  type LineChoice,
  type LineGroup,
  type SplitAnswerView,
  type SplitQuestionLineView,
  type SplitQuestionsView,
  type SplitSaved,
  type SplitWrite,
} from '../lib/splitQuestions';
import SplitRecord from './SplitRecord.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = defineProps<{
  questions: Pick<SplitQuestionsView, 'lines' | 'shareable' | 'members'>;
  answers: readonly SplitAnswerView[];
  fiscalYear: string;
  currency: string | null;
  owner: boolean;
}>();
const emit = defineEmits<{ (e: 'saved', answer: SplitSaved): void }>();

/** Above this many rows, each account's are folded, with count and sum. */
const OPEN_UP_TO = 20;

const money = (v: string) => amt(v, props.currency);
const groups = computed(() => linesByAccount(props.questions.lines));
const folded = computed(() => props.questions.lines.length > OPEN_UP_TO);

/** By line, so what was chosen stays while another block is recorded. */
const chosen = reactive<Record<string, LineChoice>>({});
const choice = (l: SplitQuestionLineView): LineChoice =>
  (chosen[lineKey(l)] ??= noChoice());
const tried = ref(false);

const sidesOf = (l: SplitQuestionLineView) =>
  l.lines.length ? l.purposes.map((p) => p.purpose) : l.accountSides;
const picked = computed(() =>
  props.questions.lines.filter((l) => chosen[lineKey(l)]?.side)
);
const issue = (l: SplitQuestionLineView) =>
  tried.value ? choiceIssue(l, choice(l)) : null;

/** One choice for an account's rows: what each of them may be, unnamed. */
const common = (g: LineGroup) =>
  g.lines.length < 2
    ? []
    : sidesOf(g.lines[0]).filter((s) =>
        g.lines.every((l) => sidesOf(l).includes(s))
      );
function setAll(g: LineGroup, side: string) {
  for (const l of g.lines) setSide(l, side);
}
function setSide(l: SplitQuestionLineView, side: string) {
  Object.assign(choice(l), { ...noChoice(), side });
}

/** An account to share as management costs are, asked before it is sent. */
const sharing = ref('');

function write(): SplitWrite | null {
  if (!picked.value.length) return null;
  if (picked.value.some((l) => choiceIssue(l, choice(l)))) return null;
  const marks = picked.value.flatMap((l) => marksOf(l, choice(l)));
  const whole = new Map(
    picked.value
      .filter((l) => !l.lines.length)
      .map((l) => [l.account, choice(l).side])
  );
  return {
    ...(marks.length ? { cooperativePurposes: marks } : {}),
    ...(whole.size
      ? listWith([...whole].map(([account, side]) => ({ account, side })))
      : {}),
  };
}
const listWith = (add: { account: string; side: string }[]): SplitWrite => ({
  cooperativeYear: {
    fiscalYear: props.fiscalYear,
    kind: 'cost-list',
    items: [...listInForce(props.answers), ...add],
  },
});
function saved(answer: SplitSaved) {
  for (const l of picked.value) delete chosen[lineKey(l)];
  tried.value = false;
  sharing.value = '';
  emit('saved', answer);
}
const fieldId = (l: SplitQuestionLineView, part: string) =>
  `split-line-${props.questions.lines.indexOf(l)}-${part}`;
/** Income given to others: its costs' marks may be wrong too. */
const checkCosts = computed(() =>
  picked.value.some(
    (l) => choice(l).side === 'others' && !l.amount.startsWith('-')
  )
);
</script>

<template>
  <div class="space-y-4" data-test="split-lines">
    <component
      :is="folded ? 'details' : 'section'"
      v-for="(g, i) in groups"
      :key="g.account"
      class="space-y-2"
      data-test="split-account"
      :data-account="g.account"
    >
      <component
        :is="folded ? 'summary' : 'h4'"
        class="font-medium wrap-anywhere"
      >
        {{
          t('dist.q.lines.account', {
            account: g.account,
            count: g.lines.length,
            amount: money(g.amount),
          })
        }}
      </component>
      <div v-if="owner && common(g).length" class="max-w-md space-y-1">
        <Label :for="`split-all-${i}`">{{ t('dist.q.lines.all') }}</Label>
        <Select
          :id="`split-all-${i}`"
          model-value=""
          data-test="split-all"
          @update:model-value="(v) => setAll(g, String(v))"
        >
          <option value="">{{ t('dist.q.choose') }}</option>
          <option v-for="s in common(g)" :key="s" :value="s">
            {{ sideWords(s, t) }}
          </option>
        </Select>
      </div>
      <ul class="space-y-3">
        <li
          v-for="l in g.lines"
          :key="lineKey(l)"
          class="space-y-2 border-t border-border pt-2"
          data-test="split-line"
          :data-why="l.why"
        >
          <p class="flex flex-wrap justify-between gap-x-4 text-sm">
            <span class="wrap-anywhere"
              >{{ l.date ? day(l.date) : '' }}
              {{ documentTypeName(t, l.documentType) }}
              <RouterLink
                class="link"
                :to="{
                  name: 'document',
                  params: { schemaName: l.documentType, name: l.document },
                }"
                >{{ l.document }}</RouterLink
              ><template v-if="l.party"> · {{ l.party }}</template></span
            >
            <span class="tnum whitespace-nowrap">{{ money(l.amount) }}</span>
          </p>
          <p class="text-sm text-text-muted">
            {{ t(`dist.q.why.${l.why}`) }}
            <template v-if="l.returned">{{
              t('dist.q.lines.returned', { name: l.returned })
            }}</template>
          </p>
          <template v-if="owner">
            <p v-if="!sidesOf(l).length" class="text-sm" data-test="split-none">
              {{ t('dist.q.lines.none') }}
            </p>
            <div v-else class="grid max-w-md gap-2">
              <div class="space-y-1">
                <Label :for="fieldId(l, 'side')">{{
                  t('dist.q.lines.what', { name: l.document })
                }}</Label>
                <Select
                  :id="fieldId(l, 'side')"
                  :model-value="choice(l).side"
                  data-test="split-side"
                  @update:model-value="(v) => setSide(l, String(v))"
                >
                  <option value="">{{ t('dist.q.choose') }}</option>
                  <option v-for="s in sidesOf(l)" :key="s" :value="s">
                    {{ sideWords(s, t) }}
                  </option>
                </Select>
                <p v-if="!l.lines.length" class="text-sm">
                  {{ t('dist.q.lines.whole', { account: l.account }) }}
                </p>
              </div>
              <div
                v-if="namesOf(l, choice(l).side).length > 1"
                class="space-y-1"
              >
                <Label :for="fieldId(l, 'as')">{{
                  t('dist.q.lines.as')
                }}</Label>
                <Select
                  :id="fieldId(l, 'as')"
                  v-model="choice(l).as"
                  :aria-invalid="issue(l) === 'as' ? true : undefined"
                  data-test="split-as"
                >
                  <option value="">{{ t('dist.q.choose') }}</option>
                  <option value="member">{{ t('dist.q.lines.member') }}</option>
                  <option value="household">
                    {{ t('dist.q.lines.household') }}
                  </option>
                </Select>
                <FieldError v-if="issue(l) === 'as'" field="splitAs">{{
                  t('dist.q.missing')
                }}</FieldError>
              </div>
              <div v-if="namesOf(l, choice(l).side).length" class="space-y-1">
                <Label :for="fieldId(l, 'who')">{{
                  t(
                    choice(l).as === 'household' ||
                      `${namesOf(l, choice(l).side)}` === 'household'
                      ? 'dist.q.lines.household'
                      : 'dist.q.lines.member'
                  )
                }}</Label>
                <Select
                  :id="fieldId(l, 'who')"
                  v-model="choice(l).who"
                  :aria-invalid="issue(l) === 'who' ? true : undefined"
                  data-test="split-who"
                >
                  <option value="">{{ t('dist.q.choose') }}</option>
                  <option v-for="m in questions.members" :key="m" :value="m">
                    {{ m }}
                  </option>
                </Select>
                <FieldError v-if="issue(l) === 'who'" field="splitWho">{{
                  t('dist.q.missing')
                }}</FieldError>
              </div>
            </div>
          </template>
        </li>
      </ul>
      <template v-if="owner && questions.shareable.includes(g.account)">
        <Button
          v-if="sharing !== g.account"
          variant="ghost"
          size="sm"
          data-test="split-share"
          @click="sharing = g.account"
          >{{ t('dist.q.share.open') }}</Button
        >
        <div v-else class="space-y-2">
          <p class="max-w-prose text-sm">
            {{ t('dist.q.share.what', { account: g.account }) }}
          </p>
          <SplitRecord
            :id="`split-share-${i}`"
            cancel
            :write="() => listWith([{ account: g.account, side: 'shared' }])"
            @cancel="sharing = ''"
            @saved="saved"
          />
        </div>
      </template>
    </component>

    <template v-if="owner && questions.lines.some((l) => sidesOf(l).length)">
      <p v-if="checkCosts" class="max-w-prose text-sm" data-test="split-costs">
        {{ t('dist.q.costsToo') }}
      </p>
      <FieldError v-if="tried && !picked.length" field="splitLines">{{
        t('dist.q.lines.missing')
      }}</FieldError>
      <SplitRecord
        id="split-lines"
        :label="t('dist.q.lines.record', { count: picked.length })"
        :write="write"
        @tried="tried = true"
        @saved="saved"
      />
    </template>
  </div>
</template>
