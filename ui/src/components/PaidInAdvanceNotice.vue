<script setup lang="ts">
/**
 * Issue 319: costs paid in advance, on an approval, a batch or a draft.
 * Display only: Approve stays.
 *
 * - A bill's line on such an account: it isn't a cost until its months are
 *   posted (agent-tools/prepaidLine.ts).
 * - A month's entry: which month it is, what it spreads and onto which
 *   account, and who approved the bill, with the agent's reason marked as the
 *   agent's (agent-tools/allocationMonth.ts). The schedule itself has no
 *   approval, so the owner compares its months here.
 *
 * - An invoice's line for income in advance, the same way; in Vietnam also
 *   what the customer hasn't paid, and tax that goes by revenue
 *   (agent-tools/deferredLine.ts, deferredTax.ts).
 * - A return of an invoice or a bill whose months are booked already: how much
 *   (agent-tools/returnedMonths.ts). At Month end, how to take them back.
 *   Or whose income or cost a linked entry's schedule goes on spreading, with
 *   what to do first (agent-tools/linkedSchedules.ts); above the decision a
 *   short reminder jumps here (lib/stillSpread.ts).
 *
 * Quiet, unless a month has an amount of an earlier year, its bill is spread
 * more than once, there is something to ask the accountant about income, or
 * months are to be taken back.
 */
import { computed } from 'vue';
import { serverWords } from '../lib/assets';
import { when } from '../lib/format';
import { session, t } from '../lib/session';
import type {
  AllocationMonth,
  DeferredLines,
  PrepaidLines,
  ReturnedMonths,
} from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

type Named = { schemaName?: string; name?: string };
const props = defineProps<{
  /** A batch's have their document. */
  lines?: (PrepaidLines & Named)[];
  income?: (DeferredLines & Named)[];
  months?: (AllocationMonth & Named)[];
  returned?: (ReturnedMonths & Named)[];
}>();
const named = (x: Named) =>
  x.schemaName && x.name ? [{ schemaName: x.schemaName, name: x.name }] : [];
const before = (x: Named) => (x.name ? `${x.name}: ` : '');
const bills = computed(() =>
  [...(props.lines ?? []), ...(props.income ?? [])].map(
    (x: DeferredLines & Named) => {
      const said = serverWords(x.words, session.lang);
      return {
        key: `${x.name ?? ''} ${x.account}`,
        ...said,
        text: before(x) + said.text,
        documents: named(x),
        ask: [x.unpaid?.words, x.taxOnRevenue].flatMap((w) =>
          w ? [serverWords(w, session.lang)] : []
        ),
      };
    }
  )
);
const back = computed(() =>
  (props.returned ?? []).map((x) => ({
    key: `${x.name ?? ''} ${x.schedule}`,
    ...serverWords(x.words, session.lang),
    before: before(x),
    first: x.first ? serverWords(x.first.words, session.lang) : null,
    documents: [
      ...named(x),
      x.source,
      ...(x.returns ?? []).map((name) => ({ ...x.source, name })),
      ...(x.entry ? [{ schemaName: 'JournalEntry', name: x.entry }] : []),
    ],
  }))
);
/** The months of one bill together: who approved it is said once. */
const spread = computed(() => {
  const groups = new Map<string, (AllocationMonth & Named)[]>();
  (props.months ?? []).forEach((x, i) => {
    const key = x.source ? JSON.stringify(x.source) : `${i}`;
    groups.set(key, [...(groups.get(key) ?? []), x]);
  });
  return [...groups].map(([key, months]) => {
    const { source, sourceApproval: by } = months[0];
    return {
      key,
      months: months.map((x) => {
        const said = serverWords(x.words, session.lang);
        return {
          key: `${x.name ?? ''} ${x.schedule}`,
          lang: said.lang,
          text: `${before(x)}${x.schedule}. ${said.text}`,
          documents: [...named(x), ...(x.source ? [x.source] : [])],
          earlier: x.earlierYear
            ? serverWords(x.earlierYear, session.lang)
            : null,
          tax: (x.taxOnRevenue ?? []).map((w) => serverWords(w, session.lang)),
        };
      }),
      documents: source ? [source] : [],
      approved:
        by && source && by.approverId
          ? t('paidInAdvance.approved', {
              document: source.name,
              person: by.approverId,
              when: when(by.decidedAt),
            })
          : '',
      reason: by?.requestReason.trim() ?? '',
      reasonBy: by?.draftedBy
        ? t('paidInAdvance.reasonOf', { person: by.draftedBy })
        : t('paidInAdvance.agentReason'),
    };
  });
});
const attention = computed(
  () =>
    back.value.length > 0 ||
    (props.months ?? []).some(
      (x) => x.above || x.earlierYear || x.taxOnRevenue?.length
    ) ||
    (props.income ?? []).some((x) => x.unpaid || x.taxOnRevenue)
);
const title = computed(() =>
  back.value.length
    ? props.returned!.every((x) => x.entry)
      ? 'paidInAdvance.stillSpread'
      : 'paidInAdvance.returned'
    : spread.value.length
    ? 'paidInAdvance.months'
    : props.income?.length
    ? 'paidInAdvance.income'
    : 'paidInAdvance.bill'
);
</script>

<template>
  <Notice
    v-if="bills.length || spread.length || back.length"
    :level="attention ? 'attention' : 'note'"
    :title="t(title)"
    data-test="paid-in-advance"
  >
    <template v-if="back.some((r) => r.first)" #title
      ><span tabindex="-1" data-test="still-spread-heading">{{
        t(title)
      }}</span></template
    >
    <div class="space-y-2">
      <div v-for="r in back" :key="r.key" class="space-y-1">
        <p
          :lang="r.lang"
          class="break-words"
          data-test="paid-in-advance-returned"
        >
          <LinkedText :text="r.before + r.text" :documents="r.documents" />
        </p>
        <p
          v-if="r.first"
          :lang="r.first.lang"
          class="break-words font-semibold"
          data-test="paid-in-advance-first"
        >
          <LinkedText :text="r.first.text" :documents="r.documents" />
        </p>
      </div>
      <div v-for="b in bills" :key="b.key" class="space-y-1">
        <p :lang="b.lang" class="break-words" data-test="paid-in-advance-bill">
          <LinkedText :text="b.text" :documents="b.documents" />
        </p>
        <p
          v-for="(a, i) in b.ask"
          :key="i"
          :lang="a.lang"
          class="break-words font-semibold"
          data-test="paid-in-advance-ask"
        >
          {{ a.text }}
        </p>
      </div>
      <div v-for="g in spread" :key="g.key" class="space-y-1">
        <div
          v-for="m in g.months"
          :key="m.key"
          class="space-y-1"
          data-test="paid-in-advance-month"
        >
          <p :lang="m.lang" class="break-words">
            <LinkedText :text="m.text" :documents="m.documents" />
          </p>
          <p
            v-if="m.earlier"
            :lang="m.earlier.lang"
            class="break-words font-semibold"
            data-test="paid-in-advance-earlier"
          >
            {{ m.earlier.text }}
          </p>
          <p
            v-for="(a, i) in m.tax"
            :key="i"
            :lang="a.lang"
            class="break-words font-semibold"
            data-test="paid-in-advance-tax"
          >
            {{ a.text }}
          </p>
        </div>
        <p v-if="g.approved" class="break-words">
          <LinkedText :text="g.approved" :documents="g.documents" />
        </p>
        <!-- The agent's own words: said as such, never as Pacioli's. -->
        <p
          v-if="g.reason"
          class="break-words"
          data-test="paid-in-advance-reason"
        >
          {{ g.reasonBy }} <q>{{ g.reason }}</q>
        </p>
      </div>
      <p v-if="spread.length">{{ t('paidInAdvance.compare') }}</p>
    </div>
  </Notice>
</template>
