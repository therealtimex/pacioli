<script setup lang="ts">
/**
 * Issue 293: purchases of 5 million đồng or more that weren't paid by bank,
 * beside 01/GTGT (their VAT) or 03/TNDN (their cost). They change no figure:
 * the owner gives the list to the accountant. What the books can't tell is
 * apart, and never added up.
 */
import { computed, onMounted, ref } from 'vue';
import { focusAfter } from '../lib/focusHeading';
import { amt, day } from '../lib/format';
import {
  hasNotByBank,
  inTimeWords,
  reasonCounts,
  rowWords,
  toCheckParts,
  unnamedWords,
} from '../lib/notByBank';
import { t } from '../lib/session';
import type { NotByBank, NotByBankRow } from '../lib/view';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** One period's, or a year's and the year before's. */
  views: NotByBank[];
  of: 'vat' | 'cost';
  /** Starts with the bills shown. */
  opened?: boolean;
  /** From Home: opens on the bills to pay by bank. */
  toPay?: boolean;
  /** A household's costs: it deducts no VAT. */
  household?: boolean;
}>();
/**
 * Above 01/GTGT the bills are folded, or the form's figures are a screen away
 * (Product/UX). Beside the costs the list is under the form: open.
 */
const open = ref(props.opened || props.toPay || props.of === 'cost');
onMounted(() => {
  if (props.toPay && props.views.some((v) => v.inTime))
    void focusAfter('[data-test=not-by-bank-in-time]');
});
const year = (v: NotByBank) => v.from.slice(0, 4);
const groups = computed(() =>
  props.views.flatMap((v, k) => {
    const key = props.of === 'vat' ? 'vat' : k ? 'costBefore' : 'cost';
    const params = (total: string) => ({
      amount: amt(total, 'VND'),
      year: year(v),
      next: String(Number(year(v)) + 1),
    });
    const { rows, undated } = toCheckParts(v);
    const late = v.inTime?.rows.find((r) => r.reason === 'pastDue');
    // Apart, so that the bills to pay are as many as on Home's card.
    const toPay = v.inTime?.rows.filter((r) => !r.maybePaid) ?? [];
    const maybe = v.inTime?.rows.filter((r) => r.maybePaid) ?? [];
    const out: {
      id: string;
      title: string;
      rows: NotByBankRow[];
      note?: string;
    }[] = [
      {
        id: `inTime${k}`,
        title: t('notByBank.inTime', {
          ...params(v.inTime?.total ?? '0'),
          count: String(toPay.length),
        }),
        rows: toPay,
        ...(late?.payBy
          ? { note: t('notByBank.lateNote', { last: day(late.payBy) }) }
          : {}),
      },
      {
        id: `maybePaid${k}`,
        title: t('notByBank.maybePaidTitle', { count: String(maybe.length) }),
        rows: maybe,
      },
      {
        id: `off${k}`,
        title: t(`notByBank.off.${key}`, params(v.off.total)),
        rows: v.off.rows,
      },
      {
        id: `back${k}`,
        title: t('notByBank.back', params(v.back.total)),
        rows: v.back.rows,
      },
      {
        id: `check${k}`,
        title: t(
          props.of === 'vat' ? 'notByBank.toCheck' : 'notByBank.toCheckYear',
          params('0')
        ),
        rows,
      },
      {
        id: `undated${k}`,
        title: t('notByBank.undated', { count: String(undated.length) }),
        rows: undated,
      },
    ];
    return out.filter((g) => g.rows.length);
  })
);
/** Cash that names no bill: by supplier, and never added up. */
const unnamed = computed(() => props.views.flatMap((v) => v.namesNoBill ?? []));
const documents = (r: NotByBankRow) => [
  { schemaName: 'PurchaseInvoice', name: r.bill },
  ...(r.drafts ?? []),
];
const words = (r: NotByBankRow) =>
  [rowWords(r, t), ...inTimeWords(r, props.views[0].to, t)].join(' ');
const money = (r: NotByBankRow) => amt(r[props.of] ?? '0', 'VND');
</script>

<template>
  <Notice v-if="views[0]?.unread" level="note" data-test="not-by-bank-unread">{{
    t('notByBank.unread')
  }}</Notice>
  <Notice
    v-else-if="views.some(hasNotByBank)"
    level="attention"
    data-test="not-by-bank"
  >
    <template #title
      ><span tabindex="-1" data-test="not-by-bank-heading">{{
        t('notByBank.title')
      }}</span></template
    >
    <p>{{ t('notByBank.unchanged') }}</p>
    <template v-if="of === 'vat'">
      <ul v-if="!open" class="mt-2 space-y-1" data-test="not-by-bank-sums">
        <li v-for="g in groups" :key="g.id">
          <span class="font-semibold">{{ g.title }}</span>
          <template v-if="!g.id.startsWith('undated')"
            ><br />{{ reasonCounts(g.rows, t) }}</template
          >
        </li>
        <li v-if="unnamed.length" class="font-semibold">
          {{ t('notByBank.namesNoBill', { count: String(unnamed.length) }) }}
        </li>
      </ul>
      <button
        type="button"
        class="link mt-2"
        :aria-expanded="open"
        data-test="not-by-bank-toggle"
        @click="open = !open"
      >
        {{ t(open ? 'notByBank.hide' : 'notByBank.show') }}
      </button>
    </template>
    <template v-if="open">
      <section v-for="g in groups" :key="g.id" class="mt-3" :data-group="g.id">
        <component
          :is="g.id.startsWith('undated') ? 'details' : 'div'"
          class="space-y-1"
        >
          <component
            :is="g.id.startsWith('undated') ? 'summary' : 'p'"
            class="font-semibold"
            :tabindex="g.id.startsWith('inTime') ? -1 : undefined"
            :data-test="
              g.id.startsWith('inTime') ? 'not-by-bank-in-time' : undefined
            "
            >{{ g.title }}</component
          >
          <p v-if="g.note" data-test="not-by-bank-late">{{ g.note }}</p>
          <FirstFive :items="g.rows">
            <template #default="{ item }">
              <LinkedText :text="words(item)" :documents="documents(item)" />
              {{ ' '
              }}<span class="whitespace-nowrap" data-test="amount">{{
                t(of === 'vat' ? 'notByBank.itsVat' : 'notByBank.itsCost', {
                  amount: money(item),
                })
              }}</span>
            </template>
          </FirstFive>
        </component>
      </section>
      <section
        v-if="unnamed.length"
        class="mt-3 space-y-1"
        data-group="names-no-bill"
      >
        <p class="font-semibold">
          {{ t('notByBank.namesNoBill', { count: String(unnamed.length) }) }}
        </p>
        <FirstFive :items="unnamed">
          <template #default="{ item }">
            <LinkedText
              :text="unnamedWords(item, t)"
              :documents="item.paidBy"
            />
          </template>
        </FirstFive>
      </section>
      <p v-if="of === 'cost' && !household" class="mt-3 text-sm">
        {{ t('notByBank.lostVat') }}
      </p>
      <p class="mt-3 text-sm">
        {{ t(household ? 'notByBank.limitsHousehold' : 'notByBank.limits') }}
      </p>
    </template>
  </Notice>
</template>
