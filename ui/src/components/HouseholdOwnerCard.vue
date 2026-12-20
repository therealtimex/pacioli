<script setup lang="ts">
/**
 * issue 138 (task vn9 piece 2, Product/UX vn9 ask 1): the owner's money on
 * the Household page, just before the returns it changes, over the returns
 * card's year (S2-1: on 1 January it still asks about the year whose
 * settlement is due).
 *
 * - What the owner put in and took out, by kind; none of it a cost or sale.
 * - "Is this your own money?": entries booked as costs, and apart from them
 *   entries booked as sales, whose descriptions suggest it. Each takes one
 *   of two answers, outlined alike (S4-1): the owner's or a named
 *   approver's; a viewer reads them. An answer moves nothing in the books:
 *   the agent corrects the entry and the owner approves that.
 * - An answered row keeps its place, with its answer and Undo, until the
 *   page is opened again (S3-2). Focus goes to the next unanswered row, not
 *   its button, so a second Enter answers nothing.
 * - A saved answer shows on its row before the page is read again; when that
 *   fails, the row says so, with Try again (ask 2 S3-2). A failed save
 *   gives focus back to the button pressed, "Show all" to the first row it
 *   shows, and Undo under "Answered" to the row in the list (ask 2 S3-1).
 * - The tax line is for all of a group's entries together, with their
 *   number; costs and sales never netted (they move it opposite ways).
 */
import { computed, nextTick, ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { amt, day } from '../lib/format';
import { errorWords } from '../lib/pageState';
import { focusAfterIfStill } from '../lib/focusHeading';
import { wordsIn } from '../lib/household';
import { referenceLink } from '../lib/views';
import {
  OWNER_ROWS_FIRST,
  ownerRowKey,
  ownerRows,
  withSaved,
} from '../lib/householdOwner';
import type {
  OwnerAnswer,
  OwnerMoneyCard,
  OwnerMoneyRow,
  OwnerMoneySide,
  SavedAnswers,
} from '../lib/householdOwner';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';

const props = withDefaults(
  defineProps<{
    card: OwnerMoneyCard;
    /** The owner or a named approver: may answer. */
    canAnswer?: boolean;
    /** The owner's own sign-in: "It's mine", else "The owner's". */
    isOwner?: boolean;
    busy?: boolean;
    /** The figures couldn't be read again after an answer, in words. */
    failed?: string;
  }>(),
  { canAnswer: false, isOwner: false, busy: false, failed: '' }
);
const emit = defineEmits<{
  (e: 'answered'): void;
  (e: 'retry'): void;
}>();

const CARD = '[data-test="household-owner-card"]';
const money = (v: string) => amt(v, 'VND');
const zero = (v: string) => Number(v) === 0;

const KINDS = ['takenOut', 'personalSpending', 'ownerPay', 'unstated'] as const;
const kinds = computed(() =>
  KINDS.filter((k) => !zero(props.card.takenOut.byKind[k]))
);
const recorded = computed(
  () => !zero(props.card.putIn.total) || !zero(props.card.takenOut.total)
);
const soFar = computed(() => !props.card.to.endsWith('-12-31'));

/** The rows shown since this card was opened for its year, by group. */
const kept = ref<Record<OwnerMoneySide, string[]>>({ costs: [], revenue: [] });
const all = ref<Record<OwnerMoneySide, boolean>>({
  costs: false,
  revenue: false,
});
/** Answers saved here, until the page is read again. */
const saved = ref<SavedAnswers>({});
const shownCard = computed(() => withSaved(props.card, saved.value));
/** A row: one entry can be asked about as a cost and as a sale. */
const rowAt = (side: OwnerMoneySide, r: OwnerMoneyRow) =>
  `${side}-${ownerRowKey(r)}`;
/** The row answered last: where a failed reread is said. */
const lastSaved = ref('');
watch(
  () => props.card,
  () => (saved.value = {})
);
watch(
  shownCard,
  (card, before) => {
    if (card.year !== before?.year) {
      kept.value = { costs: [], revenue: [] };
      all.value = { costs: false, revenue: false };
    }
    for (const side of ['costs', 'revenue'] as const)
      kept.value[side] = ownerRows(card, side, kept.value[side]).map(
        ownerRowKey
      );
  },
  { immediate: true }
);
const groups = computed(() =>
  (['costs', 'revenue'] as const)
    .map((side) => {
      const rows = ownerRows(shownCard.value, side, kept.value[side]);
      const open = props.card.toCheck[side];
      return {
        side,
        rows,
        shown: all.value[side] ? rows : rows.slice(0, OWNER_ROWS_FIRST),
        count: open.documents.length,
        effect: open.effect,
      };
    })
    .filter((g) => g.rows.length)
);
/** Answered "the business's" before this visit. */
const answered = computed(() =>
  shownCard.value.toCheck.answered.filter(
    (r) => !kept.value[r.side].includes(ownerRowKey(r))
  )
);
const unanswered = computed(() => shownCard.value.toCheck.unanswered);
/** The failed reread, at the row answered last if it is on screen. */
const failedAt = computed(() =>
  props.failed &&
  groups.value.some((g) =>
    g.shown.some((r) => rowAt(g.side, r) === lastSaved.value)
  )
    ? lastSaved.value
    : ''
);

const named = (r: OwnerMoneyRow) => r.description || r.referenceName;
const answerWords = (a: OwnerAnswer) =>
  t(
    a === 'business'
      ? 'ownerMoney.business'
      : props.isOwner
      ? 'ownerMoney.mine'
      : 'ownerMoney.owners'
  );
const answerLabel = (a: OwnerAnswer, r: OwnerMoneyRow) =>
  t('ownerMoney.answerLabel', {
    answer: answerWords(a),
    entry: named(r),
    amount: money(r.amount),
  });
const effectWords = (g: { count: number; effect: OwnerMoneyEffect }) => {
  if (!g.effect) return t('ownerMoney.effectNone');
  const one = g.count === 1;
  const key = zero(g.effect.difference)
    ? one
      ? 'ownerMoney.sameIfThis'
      : 'ownerMoney.sameIfAll'
    : one
    ? 'ownerMoney.taxIfThis'
    : 'ownerMoney.taxIfAll';
  return t(key, {
    year: props.card.year,
    count: g.count,
    now: money(g.effect.pitAsBooked),
    then: money(g.effect.pitIfAllOwners),
  });
};
type OwnerMoneyEffect = OwnerMoneyCard['toCheck']['costs']['effect'];

/** The error box pushed the focused row down: keep it in view. */
watch(failedAt, async (at) => {
  if (!at || typeof document === 'undefined') return;
  await nextTick();
  // After the move to the next row, which is a turn later.
  setTimeout(() => {
    const row = document.activeElement?.closest?.(
      `${CARD} [data-test="household-owner-row"]`
    );
    row?.scrollIntoView?.({ block: 'nearest' });
  }, 0);
});

/** The row being saved, the row whose answer failed, and what was said. */
const saving = ref('');
const rowError = ref<{ key: string; words: string } | null>(null);
const said = ref('');
const rowId = (side: OwnerMoneySide, r: OwnerMoneyRow) =>
  `household-owner-${rowAt(side, r).replace(/[^A-Za-z0-9-]/g, '_')}`;

/** Where focus goes after an answer: the next unanswered row on screen. */
function nextAfter(side: OwnerMoneySide, row: OwnerMoneyRow): string {
  const key = ownerRowKey(row);
  const shown = groups.value.flatMap((g) =>
    g.shown.map((r) => ({ r, side: g.side }))
  );
  const i = shown.findIndex((x) => x.side === side && ownerRowKey(x.r) === key);
  const next = [...shown.slice(i + 1), ...shown.slice(0, Math.max(i, 0))].find(
    ({ r }) => !r.answer && ownerRowKey(r) !== key
  );
  if (next) return `#${rowId(next.side, next.r)}`;
  const more = groups.value.find((g) => g.rows.length > g.shown.length);
  return more ? `#household-owner-all-${more.side}` : '#household-owner-ask';
}

async function send(
  side: OwnerMoneySide,
  row: OwnerMoneyRow,
  answer: OwnerAnswer | 'undone'
) {
  if (saving.value) return;
  const key = ownerRowKey(row);
  saving.value = key;
  rowError.value = null;
  said.value = '';
  try {
    await api.householdOwnerAnswer(token(), {
      schemaName: row.referenceType,
      name: row.referenceName,
      answer,
      approverId: session.name,
      approverKind: 'human',
      reason: t('ownerMoney.reason'),
    });
  } catch (err) {
    rowError.value = {
      key: rowAt(side, row),
      words: t('ownerMoney.notSaved', { why: errorWords(handleError(err)) }),
    };
  } finally {
    saving.value = '';
  }
  if (rowError.value) {
    await nextTick();
    const button =
      answer === 'undone'
        ? '[data-test="household-owner-undo"]'
        : `[data-answer="${answer}"]`;
    void focusAfterIfStill(`#${rowId(side, row)} button${button}`, CARD);
    return;
  }
  lastSaved.value = rowAt(side, row);
  saved.value = {
    ...saved.value,
    [key]: answer === 'undone' ? null : { answer, by: session.name, at: null },
  };
  said.value =
    answer === 'undone'
      ? t('ownerMoney.saidUndone', { entry: named(row) })
      : t('ownerMoney.said', {
          entry: named(row),
          answer: answerWords(answer),
        });
  if (answer === 'undone')
    for (const g of groups.value)
      if (g.rows.findIndex((r) => ownerRowKey(r) === key) >= OWNER_ROWS_FIRST)
        all.value[g.side] = true;
  const to =
    answer === 'undone' ? `#${rowId(side, row)}` : nextAfter(side, row);
  emit('answered');
  await nextTick();
  void focusAfterIfStill(to, CARD);
}

/** Show all: focus on the first row it adds. */
async function showAll(g: { side: OwnerMoneySide; rows: OwnerMoneyRow[] }) {
  all.value[g.side] = true;
  await nextTick();
  void focusAfterIfStill(`#${rowId(g.side, g.rows[OWNER_ROWS_FIRST])}`, CARD);
}
</script>

<template>
  <Card
    class="p-4 space-y-3"
    data-test="household-owner-card"
    :data-year="card.year"
    :aria-busy="busy ? 'true' : undefined"
  >
    <h2
      id="household-owner-heading"
      class="text-lg font-semibold"
      data-test="household-owner-heading"
    >
      {{ t('ownerMoney.title', { year: card.year }) }}
    </h2>
    <p v-if="soFar" class="text-sm text-text-muted">
      {{ t('ownerMoney.soFar', { day: day(card.to) }) }}
    </p>

    <template v-if="recorded">
      <div class="grid max-w-3xl gap-4 sm:grid-cols-2">
        <div>
          <h3 class="text-sm text-text-muted">{{ t('ownerMoney.putIn') }}</h3>
          <p
            class="text-lg font-semibold tabular-nums"
            data-test="household-owner-in"
          >
            {{ money(card.putIn.total) }}
          </p>
        </div>
        <div>
          <h3 class="text-sm text-text-muted">
            {{ t('ownerMoney.takenOut') }}
          </h3>
          <p
            class="text-lg font-semibold tabular-nums"
            data-test="household-owner-out"
          >
            {{ money(card.takenOut.total) }}
          </p>
          <dl v-if="kinds.length" class="text-sm">
            <div
              v-for="k in kinds"
              :key="k"
              class="flex flex-wrap justify-between gap-x-4"
              data-test="household-owner-kind"
              :data-kind="k"
            >
              <dt>{{ t(`ownerMoney.kind.${k}`) }}</dt>
              <dd class="tabular-nums">
                {{ money(card.takenOut.byKind[k]) }}
              </dd>
            </div>
          </dl>
        </div>
      </div>
      <p class="text-sm text-text-muted">{{ t('ownerMoney.notCost') }}</p>
    </template>
    <p v-else class="text-text-muted" data-test="household-owner-none">
      {{ t('ownerMoney.none', { year: card.year }) }}
    </p>

    <section
      v-if="groups.length"
      class="max-w-3xl space-y-3"
      aria-labelledby="household-owner-ask"
      data-test="household-owner-ask"
    >
      <h3 id="household-owner-ask" class="font-semibold">
        {{ t(isOwner ? 'ownerMoney.askOwner' : 'ownerMoney.askOther')
        }}<template v-if="unanswered">
          {{ ' '
          }}<Badge variant="warning" data-test="household-owner-unanswered">{{
            t('ownerMoney.unanswered', { count: unanswered })
          }}</Badge></template
        >
      </h3>
      <div
        v-for="g in groups"
        :key="g.side"
        class="space-y-2 pb-3"
        data-test="household-owner-group"
        :data-side="g.side"
      >
        <p class="text-sm">
          {{
            t(
              g.side === 'costs'
                ? 'ownerMoney.costsIntro'
                : 'ownerMoney.salesIntro'
            )
          }}
        </p>
        <ul class="divide-y divide-border border-y border-border">
          <li
            v-for="r in g.shown"
            :id="rowId(g.side, r)"
            :key="ownerRowKey(r)"
            tabindex="-1"
            class="py-3 space-y-2"
            data-test="household-owner-row"
            :data-entry="r.referenceName"
            :data-answer="r.answer?.answer"
            :aria-busy="saving === ownerRowKey(r) ? 'true' : undefined"
          >
            <div class="flex flex-wrap items-baseline justify-between gap-x-4">
              <span class="text-sm text-text-muted tabular-nums">{{
                day(r.date)
              }}</span>
              <span class="font-medium tabular-nums">{{
                money(r.amount)
              }}</span>
            </div>
            <!-- From 768 px the buttons sit on the description's line (ask 2 S4-1). -->
            <div
              class="
                space-y-2
                md:flex md:items-start md:justify-between md:gap-4 md:space-y-0
              "
            >
              <p class="min-w-0 break-words">
                <router-link
                  class="link"
                  :to="referenceLink(r.referenceType, r.referenceName) ?? ''"
                  data-test="household-owner-entry"
                  >{{ named(r) }}</router-link
                >
              </p>
              <div
                v-if="canAnswer && !r.correction && !r.answer"
                class="flex flex-shrink-0 flex-wrap gap-2"
                data-test="household-owner-answers"
              >
                <Button
                  v-for="a in (['owner', 'business'] as const)"
                  :key="a"
                  variant="outline"
                  size="sm"
                  :disabled="saving === ownerRowKey(r)"
                  :aria-label="answerLabel(a, r)"
                  data-test="household-owner-answer"
                  :data-answer="a"
                  @click="send(g.side, r, a)"
                  >{{ answerWords(a) }}</Button
                >
              </div>
            </div>
            <p v-if="r.correction" class="text-sm">
              {{
                t(
                  r.correction.status === 'approved'
                    ? 'ownerMoney.correctionApproved'
                    : 'ownerMoney.correctionWaiting'
                )
              }}{{ ' '
              }}<router-link
                class="link"
                :to="{ name: 'detail', params: { id: r.correction.approval } }"
                data-test="household-owner-correction"
                >{{ t('ownerMoney.correctionOpen') }}</router-link
              >
            </p>
            <template v-else-if="r.answer">
              <p class="text-sm" data-test="household-owner-said">
                {{
                  t(
                    r.answer.answer === 'owner'
                      ? 'ownerMoney.isOwners'
                      : 'ownerMoney.isBusiness',
                    { by: r.answer.by }
                  )
                }}
              </p>
              <Button
                v-if="canAnswer"
                variant="outline"
                size="sm"
                :disabled="saving === ownerRowKey(r)"
                :aria-label="t('ownerMoney.undoLabel', { entry: named(r) })"
                data-test="household-owner-undo"
                @click="send(g.side, r, 'undone')"
                >{{ t('ownerMoney.undo') }}</Button
              >
            </template>
            <Alert
              v-if="rowError?.key === rowAt(g.side, r)"
              tone="error"
              data-test="household-owner-row-error"
              >{{ rowError.words }}</Alert
            >
            <Alert
              v-if="failedAt === rowAt(g.side, r)"
              tone="error"
              data-test="household-card-failed"
            >
              <p>{{ t('ownerMoney.notRead', { why: failed }) }}</p>
              <Button
                class="ui-state-retry"
                variant="outline"
                size="sm"
                data-test="household-card-retry"
                @click="emit('retry')"
                >{{ t('app.retry') }}</Button
              >
            </Alert>
          </li>
        </ul>
        <Button
          v-if="g.rows.length > g.shown.length"
          :id="`household-owner-all-${g.side}`"
          variant="ghost"
          size="sm"
          data-test="household-owner-all"
          @click="showAll(g)"
          >{{ t('ownerMoney.showAll', { count: g.rows.length }) }}</Button
        >
        <p
          v-if="g.count && !failed"
          class="text-sm"
          data-test="household-owner-effect"
        >
          {{ effectWords(g) }}
        </p>
      </div>
      <Alert
        v-if="failed && !failedAt"
        tone="error"
        data-test="household-card-failed"
      >
        <p>{{ failed }}</p>
        <Button
          class="ui-state-retry"
          variant="outline"
          size="sm"
          data-test="household-card-retry"
          @click="emit('retry')"
          >{{ t('app.retry') }}</Button
        >
      </Alert>
    </section>
    <p class="text-xs text-text-muted">
      {{ wordsIn(card.toCheck.limit, session.lang) }}
    </p>

    <details v-if="answered.length" data-test="household-owner-answered">
      <summary class="cursor-pointer text-sm">
        {{ t('ownerMoney.answered', { count: answered.length }) }}
      </summary>
      <ul class="divide-y divide-border">
        <li
          v-for="r in answered"
          :id="rowId(r.side, r)"
          :key="rowAt(r.side, r)"
          tabindex="-1"
          class="py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"
          data-test="household-owner-answered-row"
          :data-entry="r.referenceName"
        >
          <span class="text-text-muted tabular-nums">{{ day(r.date) }}</span>
          <router-link
            class="link break-words"
            :to="referenceLink(r.referenceType, r.referenceName) ?? ''"
            >{{ named(r) }}</router-link
          >
          <span class="tabular-nums">{{ money(r.amount) }}</span>
          <Button
            v-if="canAnswer && !r.correction"
            variant="outline"
            size="sm"
            :disabled="saving === ownerRowKey(r)"
            :aria-label="t('ownerMoney.undoLabel', { entry: named(r) })"
            data-test="household-owner-undo"
            @click="send(r.side, r, 'undone')"
            >{{ t('ownerMoney.undo') }}</Button
          >
          <Alert v-if="rowError?.key === rowAt(r.side, r)" tone="error">{{
            rowError.words
          }}</Alert>
        </li>
      </ul>
    </details>
    <p class="sr-only" role="status" data-test="household-owner-status">
      {{ said }}
    </p>
  </Card>
</template>
