<script setup lang="ts">
/**
 * Task lp1 (issue 180): money a till paid back by bank, transfer or card for
 * a return that was then discarded. The cash count can't show it and the
 * books don't hold it, so it has to be recorded. Shown on the till session's
 * page, before and after it ends, at the close and to the approver.
 * Issue 192: and each discarded return that gave back too much, cash too: it
 * is made again, once, and nothing more is handed over. What is still to be
 * done comes first, in amber; once only a bank's rest may be missing it is a
 * plain note, as Pacioli can't tell when that is recorded. The match is by
 * goods, so a return made again is always named, cash too.
 */
import { computed, h, type FunctionalComponent } from 'vue';
import { RouterLink } from 'vue-router';
import { madeAgainCash, methodLabel, type OutsideBooks } from '../../lib/till';
import { session, t } from '../../lib/session';
import { amt } from '../../lib/format';
import Alert from '../ui/Alert.vue';

const props = defineProps<{ rows: OutsideBooks[]; currency: string | null }>();

const settled = (r: OutsideBooks) => !!r.madeAgain && !r.otherWay;
/** Cash made again: nothing is left to do, one line says by which return. */
const done = computed(() => props.rows.filter((r) => r.cash && settled(r)));
const open = computed(() => {
  const rows = props.rows.filter((r) => !(r.cash && settled(r)));
  return [...rows.filter((r) => !settled(r)), ...rows.filter(settled)];
});

/** Which return made it again; its number is a link for who may open it. */
const MadeAgain: FunctionalComponent<{ r: OutsideBooks }> = ({ r }) => {
  const name = r.madeAgain ?? '';
  const key = r.otherWay
    ? 'otherWay'
    : r.cash || !Number(r.tooMuch)
    ? 'cashAgain'
    : 'madeAgain';
  const [before, after = ''] = t(`till.outsideBooks.${key}`, {
    invoice: r.invoice,
    over: amt(r.tooMuch, props.currency),
    again: '\u0001',
  }).split('\u0001');
  const to = {
    name: 'document',
    params: { schemaName: 'SalesInvoice', name },
  };
  return [
    before,
    session.role === 'cashier'
      ? name
      : h(RouterLink, { class: 'link', to }, () => name),
    after,
  ];
};
MadeAgain.props = ['r'];
</script>

<template>
  <div v-if="rows.length" class="space-y-2" data-test="till-outside-books">
    <Alert v-if="open.length" :tone="open.every(settled) ? 'info' : 'warn'">
      <div class="space-y-3">
        <p v-for="r in open" :key="`${r.invoice} ${r.method}`" class="tnum">
          {{
            t(r.cash ? 'till.outsideBooks.cash' : 'till.outsideBooks', {
              amount: amt(r.amount, currency),
              method: methodLabel(r.method),
              sale: r.returnAgainst,
              invoice: r.invoice,
            })
          }}
          <span v-if="r.madeAgain" :class="r.otherWay ? 'font-bold' : ''"
            ><MadeAgain :r="r"
          /></span>
          <span v-else-if="r.givesNow" class="font-bold">{{
            t(
              `till.outsideBooks.againStale${
                madeAgainCash(r.amount, r.givesNow).more ? '' : 'Nothing'
              }${r.cash ? 'Cash' : ''}`,
              {
                method: methodLabel(r.method),
                amount: amt(r.amount, currency),
                now: amt(r.givesNow, currency),
                more: amt(
                  madeAgainCash(r.amount, r.givesNow).more ?? '0',
                  currency
                ),
              }
            )
          }}</span>
          <span v-else-if="r.tooMuch" class="font-bold">{{
            t(
              `till.outsideBooks.again${r.positive ? 'Positive' : ''}${
                r.cash ? 'Cash' : ''
              }`,
              {
                method: methodLabel(r.method),
                amount: amt(r.amount, currency),
              }
            )
          }}</span>
          {{ ' ' }}
          <span v-if="!r.madeAgain && r.givesNow && r.cash">{{
            t('till.outsideBooks.staleOverCash', {
              over: amt(madeAgainCash(r.amount, r.givesNow).over, currency),
            })
          }}</span>
          <span
            v-else-if="
              !r.madeAgain && (r.cash ? !r.positive : Number(r.tooMuch))
            "
          >
            {{
              t(`till.outsideBooks.over${r.cash ? 'Cash' : ''}`, {
                over: amt(r.tooMuch, currency),
              })
            }}</span
          >
        </p>
      </div>
      <p v-if="rows.some((r) => !r.tooMuch)" class="font-bold mt-1">
        {{ t('till.outsideBooks.record') }}
      </p>
    </Alert>
    <p
      v-for="r in done"
      :key="r.invoice"
      class="text-sm text-text-muted tnum"
      data-test="till-outside-again"
    >
      <MadeAgain :r="r" />
    </p>
  </div>
</template>
