<script setup lang="ts">
/**
 * Task vn12 (issue 116): what an opening entry shares with another live one,
 * on its approval page and its batch's, so the same balances don't go in
 * twice. The server's facts (agent-tools/openings.ts), read when the page
 * is: nothing signed, and Approve stays. Stock has its own line, since it
 * may also have been received item by item.
 *
 * Product/UX ask 2: what to do comes before the list, which shows five
 * accounts, then all; the entries named are links; and a note, not a box,
 * when nothing in this entry itself is in question.
 */
import { computed, ref } from 'vue';
import { amt, day } from '../lib/format';
import { focusAfter } from '../lib/focusHeading';
import { t } from '../lib/session';
import type { OpeningBeside } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

/** Five accounts, then all; one or two left over are shown, not hidden. */
const SHOWN = 5;
const LEFT_OVER = 2;

const props = defineProps<{
  beside: OpeningBeside;
  currency: string | null;
  /** In a batch: the opening entry it is about. */
  name?: string;
  /** Someone who only reads isn't told what to do before approving. */
  reader?: boolean;
}>();

const side = (value: string) => {
  const credit = value.startsWith('-');
  return t(credit ? 'openingBeside.credit' : 'openingBeside.debit', {
    amount: amt(credit ? value.slice(1) : value, props.currency),
  });
};
const others = computed(() =>
  props.beside.others
    .map((o) =>
      t(o.submitted ? 'openingBeside.posted' : 'openingBeside.draft', {
        name: o.name,
        date: day(o.date),
      })
    )
    .join('; ')
);
/** Something in this entry itself may be in the books twice. */
const mine = computed(() => {
  const { both, stock } = props.beside;
  return both.length > 0 || stock?.why === 'openings' || !!stock?.here;
});
const title = computed(() =>
  t(
    props.beside.others.length
      ? 'openingBeside.title'
      : 'openingBeside.stockTitle'
  )
);
const JOURNAL = 'JournalEntry';
/** Every document the sentences name. */
const documents = computed(() => {
  const { others, stock } = props.beside;
  return [
    ...others.map((o) => ({ schemaName: JOURNAL, name: o.name })),
    ...(stock?.why === 'receipts'
      ? stock.receipts.map((name) => ({ schemaName: 'StockMovement', name }))
      : []),
  ];
});
const stockLine = computed(() => {
  const { stock } = props.beside;
  if (!stock) return '';
  return stock.why === 'openings'
    ? t('openingBeside.stockInBoth', { entries: stock.entries.join(', ') })
    : t('openingBeside.stockReceived', {
        value: amt(stock.value, props.currency),
        receipts: stock.receipts.join(', '),
      });
});
const all = ref(false);
const both = computed(() =>
  all.value || props.beside.both.length <= SHOWN + LEFT_OVER
    ? props.beside.both
    : props.beside.both.slice(0, SHOWN)
);
/** A batch may show several of these: each row's id is its own. */
const rowId = (n: number) =>
  `opening-beside-${(props.name ?? 'one').replace(/[^\w-]/g, '_')}-${n}`;
/** To the first row that wasn't on screen. */
async function showAll() {
  all.value = true;
  await focusAfter(`#${rowId(SHOWN)}`);
}
</script>

<template>
  <!-- Nothing in this entry is in question: a note. -->
  <Notice v-if="!mine" level="note" data-test="opening-beside">
    <template v-if="name">{{ name }}: </template
    ><LinkedText
      :text="t('openingBeside.others', { entries: others })"
      :documents="documents"
      data-test="opening-beside-others"
    />{{ ' '
    }}<span data-test="opening-beside-none">{{ t('openingBeside.none') }}</span
    ><template v-if="stockLine"
      >{{ ' '
      }}<LinkedText
        :text="stockLine"
        :documents="documents"
        data-test="opening-beside-stock"
    /></template>
  </Notice>
  <Notice
    v-else
    level="attention"
    :title="name ? `${name}: ${title}` : title"
    data-test="opening-beside"
  >
    <p
      v-if="beside.others.length"
      class="break-words"
      data-test="opening-beside-others"
    >
      <LinkedText
        :text="t('openingBeside.others', { entries: others })"
        :documents="documents"
      />
    </p>
    <!-- What to do follows what it is about: the accounts in both, else the
         stock. -->
    <template v-if="beside.both.length">
      <p v-if="!reader" data-test="opening-beside-step">
        {{ t('openingBeside.step') }}
      </p>
      <p>{{ t('openingBeside.both') }}</p>
      <ul class="list-disc pl-5" data-test="opening-beside-both">
        <li
          v-for="(b, n) in both"
          :id="rowId(n)"
          :key="`${b.entry} ${b.account} ${b.party}`"
          class="break-words"
        >
          {{
            t('openingBeside.row', {
              account: b.party ? `${b.account}, ${b.party}` : b.account,
              here: side(b.here),
              there: side(b.there),
              entry: b.entry,
            })
          }}
        </li>
      </ul>
      <Button
        v-if="both.length < beside.both.length"
        variant="outline"
        size="sm"
        data-test="opening-beside-all"
        @click="showAll"
        >{{
          t('close.rates.showAll', { count: String(beside.both.length) })
        }}</Button
      >
    </template>
    <p v-else-if="beside.others.length" data-test="opening-beside-none">
      {{ t('openingBeside.none') }}
    </p>
    <p v-if="stockLine" class="break-words" data-test="opening-beside-stock">
      <LinkedText :text="stockLine" :documents="documents" />
    </p>
    <p v-if="!reader && !beside.both.length" data-test="opening-beside-step">
      {{ t('openingBeside.step') }}
    </p>
  </Notice>
</template>
