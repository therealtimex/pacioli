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
import { day, when } from '../lib/format';
import { t } from '../lib/session';
import { decidersWords, withDays } from '../lib/withdraw';
import Notice from './ui/Notice.vue';

defineProps<{
  after?: AfterWithdrawalView[];
  /** Others for the same party: they only inform. */
  nearby?: WithdrawnNearbyView[];
  requestedAt: string;
  /** Of a batch: then it says of which document. */
  batch?: boolean;
}>();
type Said = Omit<NonNullable<AfterWithdrawalView['money']>[number], 'name'>;
/** `isOther`: of another draft; whether this is the same payment isn't known. */
function wordsOf(m: Said, isOther: boolean): string {
  if (m.said === 'unknown') return t('withdrawn.moneyUnknown');
  if (m.said === 'sentOther') return t('withdrawn.moneySentOther');
  const on = m.on ? day(m.on) : '';
  if (m.inBooks)
    return t('withdrawn.moneySentInBooks', {
      on,
      payments: m.inBooks.join(', '),
    });
  if (m.otherDay) {
    const payments = withDays(m.otherDay);
    return m.dated && !isOther && !m.changed
      ? t('withdrawn.moneySentMaybeDated', {
          ...{ on, payments, dated: day(m.dated) },
        })
      : t('withdrawn.moneySentMaybe', { on, payments });
  }
  if (isOther || m.changed) return t('withdrawn.moneySentAs', { on });
  return m.dated
    ? t('withdrawn.moneySentDated', { on, dated: day(m.dated) })
    : t('withdrawn.moneySent', { on });
}
/** Each sentence once, with the documents that it is about. */
function moneyOf(w: AfterWithdrawalView) {
  const out: { words: string; earlier?: string; names: string[] }[] = [];
  for (const { name, earlier, ...m } of w.money ?? []) {
    const words = wordsOf(m, !!w.as);
    const its = out.find((x) => x.words === words && x.earlier === earlier);
    if (its) its.names.push(name);
    else out.push({ words, earlier, names: [name] });
  }
  return out;
}
</script>

<template>
  <Notice
    v-for="w in after"
    :key="`${w.approval} ${w.as ?? ''}`"
    level="attention"
    data-test="after-withdrawal"
  >
    <!-- It takes the focus from the reminder above the decision. -->
    <template #title
      ><span tabindex="-1" data-test="after-withdrawal-heading">{{
        w.as
          ? t('withdrawn.afterTitleAs', { name: w.as })
          : t('withdrawn.afterTitle')
      }}</span></template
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
        :key="`${m.earlier ?? ''} ${m.words}`"
        class="font-semibold wrap-anywhere"
        data-test="after-withdrawal-money"
      >
        <template v-if="m.earlier"
          ><router-link
            :to="{ name: 'detail', params: { id: m.earlier } }"
            class="link"
            >{{ m.earlier }}</router-link
          >: </template
        ><template v-if="batch">{{ m.names.join(', ') }}: </template
        >{{ m.words }}
      </p>
      <p
        v-for="n in w.notSent"
        :key="n.name"
        class="wrap-anywhere"
        data-test="after-withdrawal-not-sent"
      >
        <template v-if="batch">{{ n.name }}: </template
        >{{
          t('withdrawn.moneyNotSent', { who: n.by, at: n.at ? when(n.at) : '' })
        }}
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
          >{{ wordsOf({ ...d, said: d.money }, true) }}</span
        >
      </li>
    </ul>
    <p class="mt-1">{{ t('withdrawn.nearbyNext') }}</p>
  </Notice>
</template>
