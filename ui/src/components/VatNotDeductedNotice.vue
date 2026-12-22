<script setup lang="ts">
/**
 * Issue 287: a draft puts VAT on account 133 in a company that can't deduct
 * it (agent-tools/vatNotDeducted.ts). Display only: Approve stays.
 *
 * Who can't deduct and what the draft does, then the one way out that works
 * for this draft, then what comes first when its goods are in stock already.
 *
 * In a batch it is one notice for all its documents (Product/UX, S2): the
 * reason once with their total, then each way out once, with its documents.
 */
import { computed, ref } from 'vue';
import { focusAfter } from '../lib/focusHeading';
import { amt } from '../lib/format';
import { sumUnits, unitsToString } from '../lib/money';
import { t } from '../lib/session';
import type { VatNotDeducted } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

/** Ten documents, then all; one or two left over are shown, not hidden. */
const SHOWN = 10;
const LEFT_OVER = 2;

type Named = VatNotDeducted & { schemaName?: string; name?: string };
const props = defineProps<{
  /** One on an approval or a draft; a batch's, each with its document. */
  notes: Named[];
  currency: string | null;
  /** On the draft's own page nothing is there to reject. */
  context: 'approval' | 'batch' | 'draft';
  /** The request's: only a waiting one can be rejected. */
  status?: string;
}>();

const waiting = computed(
  () => props.context !== 'draft' && props.status === 'pending'
);
/** An approved journal entry: nothing can change or discard it. */
const held = (n: Named) => props.status === 'approved' && n.way === 'entry';
const many = computed(() => props.notes.length > 1);
const amount = (notes: Named[]) =>
  amt(
    notes.length === 1
      ? notes[0].amount
      : unitsToString(sumUnits(notes.map((n) => n.amount))),
    props.currency
  );
/** By who can't deduct: one, unless the tax group changes between dates. */
const reasons = computed(() => {
  const by = new Map<string, Named[]>();
  for (const n of props.notes) {
    const k = `${n.who} ${n.group ?? ''} ${String(n.incomeTax)}`;
    by.set(k, [...(by.get(k) ?? []), n]);
  }
  return [...by.entries()].map(([key, notes]) => ({
    key,
    text: [
      t(`vatNotDeducted.who.${notes[0].who}`, {
        group: String(notes[0].group ?? ''),
      }),
      notes.length > 1
        ? t('vatNotDeducted.putsMany', {
            count: String(notes.length),
            amount: amount(notes),
          })
        : t('vatNotDeducted.puts', { amount: amount(notes) }),
      ...(notes[0].incomeTax ? [t('vatNotDeducted.incomeTax')] : []),
    ].join(' '),
  }));
});

const received = (n: Named) =>
  t(
    n.receiptsToCheck
      ? 'vatNotDeducted.receiptsToCheck'
      : 'vatNotDeducted.receipts',
    { names: n.receipts.join(', ') }
  );
const receipts = (n: Named) =>
  n.receipts.map((name) => ({ schemaName: 'PurchaseReceipt', name }));
const template = (n: Named) =>
  n.template ? t('vatNotDeducted.template', { name: n.template }) : '';
/** What is said of one document beside its number, in a batch. */
const beside = (n: Named) =>
  [n.receipts.length ? received(n) : '', template(n)].filter(Boolean).join(' ');

const all = ref(false);
/** The documents shown, each way out with its own. */
const steps = computed(() => {
  const by = new Map<string, { way: string; goods: boolean; notes: Named[] }>();
  for (const n of props.notes) {
    // Another account than an expense: the entry's words fit it too. But a
    // bill can be discarded, and an approved entry can only post first.
    const way = held(n) ? 'held' : n.way === 'posting' ? 'entry' : n.way;
    const k = `${way} ${String(n.goods)}`;
    const step = by.get(k) ?? { way, goods: n.goods, notes: [] };
    step.notes.push(n);
    by.set(k, step);
  }
  const whole = all.value || props.notes.length <= SHOWN + LEFT_OVER;
  let room = whole ? props.notes.length : SHOWN;
  // The bills to change first: the batch stops there (finance-architect).
  const ordered = [...by.entries()].sort(
    ([, a], [, b]) => Number(a.way === 'held') - Number(b.way === 'held')
  );
  return ordered.map(([key, s]) => {
    // Every way out shows a document of its own, however many come before.
    const notes = s.notes.slice(0, Math.max(1, room));
    room -= notes.length;
    // In a batch of several the batch is rejected once, above the ways.
    const where = waiting.value && !many.value ? 'reject' : 'draft';
    return {
      key,
      way: s.way,
      goods: s.goods,
      notes,
      hidden: s.notes.length - notes.length,
      text: [
        t(
          s.way === 'held'
            ? 'vatNotDeducted.approvedEntry'
            : `vatNotDeducted.${where}.${s.way}`
        ),
        ...(s.way === 'change' || s.way === 'again'
          ? [t('vatNotDeducted.ownTax')]
          : []),
      ].join(' '),
    };
  });
});
const hidden = computed(() => steps.value.reduce((a, s) => a + s.hidden, 0));
const rowId = (n: Named) =>
  `vat-not-deducted-${(n.name ?? '').replace(/[^\w-]/g, '_')}`;
/** To the first document that wasn't on screen. */
async function showAll() {
  const before = new Set(steps.value.flatMap((s) => s.notes));
  all.value = true;
  const first = steps.value.flatMap((s) => s.notes).find((n) => !before.has(n));
  if (first) await focusAfter(`#${rowId(first)}`);
}
</script>

<template>
  <Notice
    level="attention"
    :title="t('vatNotDeducted.title')"
    data-test="vat-not-deducted"
  >
    <p
      v-for="r in reasons"
      :key="r.key"
      class="break-words"
      data-test="vat-not-deducted-said"
    >
      {{ r.text }}
    </p>
    <p
      v-if="status === 'approved' && !notes.every(held)"
      class="mt-2 break-words"
      data-test="vat-not-deducted-approved"
    >
      {{ t('vatNotDeducted.approved') }}
    </p>
    <p v-if="many" class="mt-2 break-words" data-test="vat-not-deducted-each">
      {{ t(waiting ? 'vatNotDeducted.each' : 'vatNotDeducted.eachListed') }}
    </p>
    <template v-for="s in steps" :key="s.key">
      <p
        class="mt-2 break-words"
        :data-way="s.way"
        data-test="vat-not-deducted-do"
      >
        {{ s.text }}
      </p>
      <p
        v-if="s.goods"
        class="mt-2 break-words"
        data-test="vat-not-deducted-goods"
      >
        {{ t('vatNotDeducted.goods')
        }}<template v-if="!many && s.notes[0]?.receipts.length"
          >{{ ' '
          }}<LinkedText
            :text="received(s.notes[0])"
            :documents="receipts(s.notes[0])"
        /></template>
      </p>
      <!-- Which documents: a batch's, by number. -->
      <ul
        v-if="context === 'batch' && s.notes.length"
        class="mt-1 list-disc pl-5"
        data-test="vat-not-deducted-documents"
      >
        <li
          v-for="n in s.notes"
          :id="rowId(n)"
          :key="`${n.schemaName}/${n.name}`"
          tabindex="-1"
          class="break-words"
        >
          <LinkedText
            :text="many && beside(n) ? `${n.name}. ${beside(n)}` : n.name ?? ''"
            :documents="[
              { schemaName: n.schemaName ?? '', name: n.name ?? '' },
              ...receipts(n),
            ]"
          />
        </li>
      </ul>
    </template>
    <p
      v-if="!many && notes[0]?.template"
      class="mt-2 break-words"
      data-test="vat-not-deducted-template"
    >
      {{ template(notes[0]) }}
    </p>
    <Button
      v-if="hidden"
      class="mt-2"
      variant="outline"
      size="sm"
      data-test="vat-not-deducted-all"
      @click="showAll"
      >{{ t('close.rates.showAll', { count: String(notes.length) }) }}</Button
    >
  </Notice>
</template>
