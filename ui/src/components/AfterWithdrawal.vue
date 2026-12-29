<script setup lang="ts">
/**
 * Issue 268: this request was made after somebody withdrew the approval of the
 * same document: by whom and why, who alone can approve it now, and when it
 * was first asked for beside when it was asked for again. Or somebody withdrew
 * another for the same customer or supplier, which this may replace.
 */
import type {
  AfterWithdrawalView,
  WithdrawnNearbyView,
} from '../../../agent-tools/viewTypes';
import { documentTypeName } from '../lib/docTypes';
import { when } from '../lib/format';
import { t } from '../lib/session';
import { decidersWords } from '../lib/withdraw';
import Notice from './ui/Notice.vue';

defineProps<{
  after?: AfterWithdrawalView[];
  /** Others for the same party: they only inform. */
  nearby?: WithdrawnNearbyView[];
  requestedAt: string;
  /** Of a batch: then it says of which document. */
  batch?: boolean;
}>();
const MONEY = {
  unknown: 'withdrawn.moneyUnknown',
  sentOther: 'withdrawn.moneySentOther',
};
const moneyOf = (w: AfterWithdrawalView) =>
  (['sentOther', 'unknown'] as const).flatMap((said) => {
    const names = w.money?.filter((m) => m.said === said).map((m) => m.name);
    return names?.length ? [{ said, names: names.join(', ') }] : [];
  });
</script>

<template>
  <Notice
    v-for="w in after"
    :key="`${w.approval} ${w.as ?? ''}`"
    level="attention"
    :title="
      w.as
        ? t('withdrawn.afterTitleAs', { name: w.as })
        : t('withdrawn.afterTitle')
    "
    data-test="after-withdrawal"
  >
    <div class="space-y-1">
      <p class="whitespace-pre-wrap break-words">
        {{
          t(w.at ? 'withdrawn.by' : 'withdrawn.byNoDate', {
            who: w.by,
            at: w.at ? when(w.at) : '',
            reason: w.reason,
          })
        }}
        <router-link
          :to="{ name: 'detail', params: { id: w.approval } }"
          class="link"
          >{{ w.approval }}</router-link
        >
      </p>
      <p
        v-for="m in moneyOf(w)"
        :key="m.said"
        class="font-semibold wrap-anywhere"
        data-test="after-withdrawal-money"
      >
        <template v-if="batch">{{ m.names }}: </template>{{ t(MONEY[m.said]) }}
      </p>
      <p class="font-semibold" data-test="after-withdrawal-who">
        {{ t('withdrawn.onlyThey', { who: decidersWords(w.mayDecide, t) }) }}
      </p>
      <p v-if="w.askedAt && !w.as" data-test="after-withdrawal-times">
        {{
          t('withdrawn.times', {
            first: when(w.askedAt),
            again: when(requestedAt),
          })
        }}
      </p>
    </div>
  </Notice>
  <Notice
    v-if="nearby?.length"
    level="attention"
    :title="t('withdrawn.nearbyTitle')"
    data-test="withdrawn-nearby"
  >
    <ul class="list-disc space-y-1 pl-5">
      <li
        v-for="d in nearby"
        :key="`${d.approval} ${d.name}`"
        class="whitespace-pre-wrap break-words"
      >
        {{ documentTypeName(t, d.schemaName) }} {{ d.name }}, {{ d.party }}.
        {{
          t(d.at ? 'withdrawn.by' : 'withdrawn.byNoDate', {
            who: d.by,
            at: d.at ? when(d.at) : '',
            reason: d.reason,
          })
        }}
        <router-link
          :to="{ name: 'detail', params: { id: d.approval } }"
          class="link"
          >{{ d.approval }}</router-link
        >
        <span
          v-if="d.money"
          class="block font-semibold"
          data-test="withdrawn-nearby-money"
          >{{ t(MONEY[d.money]) }}</span
        >
      </li>
    </ul>
    <p class="mt-1">{{ t('withdrawn.nearbyNext') }}</p>
  </Notice>
</template>
