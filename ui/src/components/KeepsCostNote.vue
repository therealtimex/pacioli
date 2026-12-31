<script setup lang="ts">
/**
 * Issue 281: on the request to cancel a stock document, the later documents
 * that keep a cost that counted it, and why each stays. Read live, not part
 * of what is signed. It says what the difference does by itself and what must
 * not be done about it; it never stops an approval.
 * `folds`: beside a warning of its own (issue 440), what asks for nothing is
 * one press away; on paper it stands open.
 */
import { computed, ref } from 'vue';
import { documentTypeName } from '../lib/docTypes';
import { amt, day, zonedDay } from '../lib/format';
import { openOnPaper } from '../lib/openOnPaper';
import { t } from '../lib/session';
import type { CostsOff, KeepsCostRow } from '../lib/view';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const SHOWN = 5;
const props = defineProps<{
  rows: KeepsCostRow[];
  /** How many there are, when the rows are only the first of them. */
  count?: number;
  /** What the costs of all of them are off by, when it is known. */
  off?: CostsOff;
  schemaName: string;
  name: string;
  currency: string | null;
  /** When it was cancelled: the rows are what was said then. */
  cancelledAt?: string | null;
  folds?: boolean;
}>();
const all = ref(false);
const named = (schemaName: string, name: string) =>
  `${documentTypeName(t, schemaName)} ${name}`;
/** `by` is "<schema> <name>". */
const byName = (by: string) => {
  const at = by.indexOf(' ');
  return named(by.slice(0, at), by.slice(at + 1));
};
/** No reason is said where the server doesn't name the one that stays. */
const why = (r: KeepsCostRow) =>
  (r.why === 'USED_BY' || r.why === 'CAME_THROUGH') && !r.by
    ? ''
    : t(`keepsCost.why.${r.why}`, {
        invoices: (r.invoices ?? []).join(', '),
        date: day(r.lockDate),
        by: r.by ? byName(r.by) : '',
      });
const isLow = (off: string) => off.startsWith('-');
const money = (m: string) => amt(m.replace(/^-/, ''), props.currency);
/** What it would have cost without the cancelled document, where it says. */
const without = (r: KeepsCostRow) => {
  if (r.why !== 'GOODS_WENT_OUT' || !r.went) return '';
  const { costWithout, off } = r;
  const known = costWithout !== undefined && off !== undefined;
  const same = known && !Number(off);
  const key = !known ? 'unknown' : same ? 'same' : isLow(off) ? 'low' : 'high';
  const amount = t(`keepsCost.without.${key}`, {
    doc: props.name,
    right: known ? money(costWithout) : '',
    diff: known ? money(off) : '',
  });
  return r.went === 'MOVED' || r.went === 'MADE'
    ? `${amount} ${t(`keepsCost.went.${r.went}`)}`
    : amount;
};
/** The sums, and what the stock left is off by; of a year that is over too. */
const sums = computed(() => {
  const { sold, used, earlier = [] } = props.off ?? {};
  const one = sold && used ? undefined : sold ?? used;
  const way = (m: string) => (isLow(m) ? 'low' : 'high');
  return [
    ...(sold ? [t(`keepsCost.sold.${way(sold)}`, { sum: money(sold) })] : []),
    ...(used ? [t(`keepsCost.used.${way(used)}`, { sum: money(used) })] : []),
    ...(one
      ? [
          t(`keepsCost.stock.${way(one)}`),
          t(`keepsCost.later.${sold ? 'sold' : 'used'}`),
        ]
      : [t('keepsCost.evensOut')]),
    ...earlier.flatMap((y) => [
      ...(['sold', 'used'] as const).flatMap((k) =>
        y[k] === undefined
          ? []
          : [t(`keepsCost.earlier.${k}`, { sum: money(y[k]!), year: y.year })]
      ),
      ...(y.sold ?? y.used
        ? []
        : [t('keepsCost.earlier.some', { year: y.year })]),
      t('keepsCost.earlier.ask', { year: y.year }),
    ]),
  ];
});
/** The cancelled document only took goods out: nothing to do again. */
const quiet = computed(() =>
  props.rows.every((r) => r.why === 'GOODS_WENT_OUT')
);
const isFolded = computed(() => !!props.folds && quiet.value);
const fold = openOnPaper();
const lead = computed(() =>
  t(
    quiet.value
      ? 'keepsCost.wentOut'
      : props.cancelledAt
      ? 'keepsCost.cameInDone'
      : 'keepsCost.cameIn',
    { doc: named(props.schemaName, props.name) }
  )
);
const shown = computed(() =>
  (all.value ? props.rows : props.rows.slice(0, SHOWN)).map((r) => ({
    key: r.schemaName + r.name,
    text: `${t('keepsCost.row', {
      doc: named(r.schemaName, r.name),
      cost: amt(r.cost, props.currency),
    })} ${[without(r), quiet.value ? '' : why(r)]
      .filter(Boolean)
      .join(' ')}`.trim(),
  }))
);
const total = computed(() => props.count ?? props.rows.length);
/** Those the server didn't send: nothing here can show them. */
const unsent = computed(() => total.value - props.rows.length);
</script>

<template>
  <section v-if="rows.length" data-test="keeps-cost">
    <component
      :is="isFolded ? 'details' : 'div'"
      ref="fold"
      :data-test="isFolded ? 'keeps-cost-fold' : undefined"
    >
      <summary v-if="isFolded" class="mb-2 cursor-pointer text-sm">
        {{ t('keepsCost.title') }}
      </summary>
      <!-- Nothing to do for these: the quiet level (Product/UX, issue 281). -->
      <Notice v-if="quiet" level="note"><WholeText :text="lead" /></Notice>
      <component
        :is="quiet ? 'div' : Notice"
        :level="quiet ? undefined : 'attention'"
        :class="quiet ? 'mt-1 ml-5 text-sm text-text-muted' : ''"
      >
        <div class="space-y-2">
          <template v-if="!quiet">
            <h3 class="font-semibold break-words">
              {{ t('keepsCost.title') }}
            </h3>
            <p class="break-words"><WholeText :text="lead" /></p>
          </template>
          <ul class="list-disc pl-5 space-y-1">
            <li
              v-for="r in shown"
              :key="r.key"
              class="break-words"
              data-test="keeps-cost-row"
            >
              <WholeText :text="r.text" />
            </li>
          </ul>
          <Button
            v-if="!all && rows.length > SHOWN"
            variant="link"
            size="sm"
            data-test="keeps-cost-all"
            @click="all = true"
            >{{ t('keepsCost.showAll', { count: rows.length }) }}</Button
          >
          <p v-if="unsent > 0" data-test="keeps-cost-more">
            {{ t('keepsCost.more', { count: unsent, total }) }}
          </p>
          <p v-if="cancelledAt" class="break-words" data-test="keeps-cost-then">
            <WholeText
              :text="
                t('keepsCost.asThen', {
                  doc: named(schemaName, name),
                  date: zonedDay(cancelledAt),
                })
              "
            />
          </p>
          <p class="break-words" data-test="keeps-cost-sums">
            <WholeText :text="sums.join(' ')" />
          </p>
          <p class="break-words">
            <!-- What went out comes back with the cancel: some are left. -->
            {{ quiet ? '' : t('keepsCost.noneLeft') }}
            {{ t('keepsCost.noJournal') }}
          </p>
          <p class="break-words">{{ t('keepsCost.yearEnd') }}</p>
        </div>
      </component>
    </component>
  </section>
</template>
