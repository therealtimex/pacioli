<script setup lang="ts">
/**
 * Issue 268: a person withdrew this approval, or the owner stopped it: who,
 * when and why, what became of it, and the way to the new request, without a
 * jump there. The first decision stays below as it was. Read live, not part of
 * what was signed.
 */
import type {
  WithdrawnView,
  WithdrawStateView,
} from '../../../agent-tools/viewTypes';
import { computed } from 'vue';
import { day, when } from '../lib/format';
import { t } from '../lib/session';
import { decidersWords, forAction } from '../lib/withdraw';
import Notice from './ui/Notice.vue';

type Doc = WithdrawnView['documents'][number];
const props = defineProps<{
  withdrawn: WithdrawnView[];
  action?: string;
  /** Of a batch that others may still post from: names what was stopped. */
  batch?: boolean;
  /** Of a batch: how each of its documents stands now. */
  states?: WithdrawStateView[];
  /** Of a till session: its cashier asks again, from its page. */
  till?: boolean;
}>();
const posted = computed(
  () => props.states?.filter((d) => d.state === 'done') ?? []
);
const names = (all: { name: string }[]) => {
  const said = all.slice(0, 10).map((d) => d.name);
  return all.length > 10
    ? t('withdrawn.andMore', {
        names: said.join(', '),
        count: all.length - 10,
      })
    : said.join(', ');
};
const of = (w: WithdrawnView, money: Doc['money']) =>
  // A later answer stands instead, and is said by itself.
  w.documents.filter((d) => d.money === money && !d.later);
const isOpen = (d: Doc) =>
  d.later?.said === 'sentOther' && !d.later.payments?.length;
const laterOf = (w: WithdrawnView) =>
  w.documents.flatMap((d) =>
    d.later && !isOpen(d)
      ? [
          t(
            d.later.said === 'sent'
              ? 'withdrawn.laterSent'
              : d.later.said === 'notSent'
              ? 'withdrawn.laterNotSent'
              : 'withdrawn.laterSentOther',
            {
              name: d.name,
              who: d.later.by,
              at: d.later.at ? when(d.later.at) : '',
              on: d.later.on ? day(d.later.on) : '',
              payments: (d.later.payments ?? []).map((p) => p.name).join(', '),
            }
          ),
        ]
      : []
  );
const next = (w: WithdrawnView) =>
  w.documents.some((d) => d.then === 'wait')
    ? props.till
      ? 'withdraw.next.waitHelpTill'
      : 'withdrawn.notAsked'
    : 'withdrawn.hasToChange';
</script>

<template>
  <Notice
    v-for="(w, i) in props.withdrawn"
    :key="w.number ?? i"
    level="attention"
    tabindex="-1"
    :title="
      t(
        w.scope === 'owner'
          ? forAction('withdrawn.titleOwner', action)
          : 'withdrawn.title'
      )
    "
    data-test="withdrawn"
  >
    <div class="space-y-1">
      <p class="whitespace-pre-wrap break-words" data-test="withdrawn-by">
        {{
          t(w.at ? 'withdrawn.by' : 'withdrawn.byNoDate', {
            who: w.by,
            at: w.at ? when(w.at) : '',
            reason: w.reason,
          })
        }}
      </p>
      <p v-if="batch" class="wrap-anywhere" data-test="withdrawn-documents">
        {{ t('withdrawn.documents', { names: names(w.documents) }) }}
      </p>
      <p>
        {{
          t(
            batch
              ? 'withdrawn.limitsBatch'
              : forAction('withdrawn.limits', action)
          )
        }}
      </p>
      <p
        v-if="batch && i === 0 && posted.length"
        class="wrap-anywhere"
        data-test="withdrawn-posted"
      >
        {{ t('withdraw.done', { names: names(posted) }) }}
      </p>
      <p
        v-if="of(w, 'unknown').length"
        class="font-semibold wrap-anywhere"
        data-test="withdrawn-check-money"
      >
        {{ t('withdrawn.checkMoney', { names: names(of(w, 'unknown')) }) }}
      </p>
      <p
        v-if="[...of(w, 'sentOther'), ...w.documents.filter(isOpen)].length"
        class="font-semibold wrap-anywhere"
        data-test="withdrawn-other-money"
      >
        {{
          t('withdrawn.otherMoney', {
            names: names([
              ...of(w, 'sentOther'),
              ...w.documents.filter(isOpen),
            ]),
          })
        }}
      </p>
      <p
        v-for="said in laterOf(w)"
        :key="said"
        class="wrap-anywhere"
        data-test="withdrawn-later"
      >
        {{ said }}
      </p>
      <p v-if="w.newRequest" data-test="withdrawn-new">
        {{ t('withdrawn.askedAgain') }}
        <router-link
          :to="{ name: 'detail', params: { id: w.newRequest.id } }"
          class="link"
          >{{ w.newRequest.id }}</router-link
        >
      </p>
      <p v-if="w.newRequest">
        {{ t('withdrawn.onlyThey', { who: decidersWords(w.mayDecide, t) }) }}
      </p>
      <p v-if="!w.newRequest || next(w) === 'withdrawn.hasToChange'">
        {{ t(next(w), { who: decidersWords(w.mayDecide, t) }) }}
      </p>
      <p v-if="w.opensFrom" data-test="withdrawn-opens-from">
        {{ t('withdrawn.opensFrom', { version: w.opensFrom }) }}
      </p>
    </div>
  </Notice>
</template>
