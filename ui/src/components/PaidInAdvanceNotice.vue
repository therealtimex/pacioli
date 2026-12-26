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
 * Quiet, unless a month has an amount of an earlier year or its bill is
 * spread more than once.
 */
import { computed } from 'vue';
import { serverWords } from '../lib/assets';
import { when } from '../lib/format';
import { session, t } from '../lib/session';
import type { AllocationMonth, PrepaidLines } from '../lib/view';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

type Named = { schemaName?: string; name?: string };
const props = defineProps<{
  /** A batch's have their document. */
  lines?: (PrepaidLines & Named)[];
  months?: (AllocationMonth & Named)[];
}>();
const named = (x: Named) =>
  x.schemaName && x.name ? [{ schemaName: x.schemaName, name: x.name }] : [];
const before = (x: Named) => (x.name ? `${x.name}: ` : '');
const bills = computed(() =>
  (props.lines ?? []).map((x) => {
    const said = serverWords(x.words, session.lang);
    return {
      key: `${x.name ?? ''} ${x.account}`,
      ...said,
      text: before(x) + said.text,
      documents: named(x),
    };
  })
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
const attention = computed(() =>
  (props.months ?? []).some((x) => x.above || x.earlierYear)
);
</script>

<template>
  <Notice
    v-if="bills.length || spread.length"
    :level="attention ? 'attention' : 'note'"
    :title="t(spread.length ? 'paidInAdvance.months' : 'paidInAdvance.bill')"
    data-test="paid-in-advance"
  >
    <div class="space-y-2">
      <p
        v-for="b in bills"
        :key="b.key"
        :lang="b.lang"
        class="break-words"
        data-test="paid-in-advance-bill"
      >
        <LinkedText :text="b.text" :documents="b.documents" />
      </p>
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
