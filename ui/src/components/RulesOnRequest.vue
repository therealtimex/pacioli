<script setup lang="ts">
/**
 * Issue 359: the approval rules on a request (a document's or a batch's):
 * which apply and to what amount, what was added up with it, and who can
 * approve it. Approved already, and not by whom the rules ask for now: that
 * it needs a new approval. When the rules can't be trusted: that nothing can
 * be approved or posted, and for the owner the way to choose.
 *
 * Once approved, what holds it back stands at the top of the page too (`top`:
 * only that), as on a phone this card is below the documents.
 */
import { computed } from 'vue';
import type { RuleApplied, RulesView } from '../../../agent-tools/viewTypes';
import { personName } from '../lib/approvalRules';
import { lineRate } from '../lib/bankRate';
import { documentTypeName } from '../lib/docTypes';
import { amt } from '../lib/format';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import Card from './ui/Card.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  view: RulesView;
  decided: boolean;
  /** Only what holds it back, for the top of the page. */
  top?: boolean;
  /** With `top`: where a new approval is asked for, as an i18n key. */
  next?: string;
  /** The top of the page says what holds it back. */
  saidAbove?: boolean;
}>();
const currency = computed(() => session.company?.currency ?? '');
const money = (v: string | null) =>
  v === null ? t('rules.request.unknown') : `${amt(v)} ${currency.value}`;
const nameOf = personName(t);
const who = computed(() =>
  (props.view.whoCanApprove ?? []).map(nameOf).join(', ')
);
// Finding AO (v0.4.59): those a second approver leaves out (they made it).
const madeIt = computed(() => (props.view.madeIt ?? []).map(nameOf).join(', '));
const ruleText = (r: RuleApplied) =>
  r.above === null
    ? t('rules.request.any', { rule: r.rule })
    : t('rules.request.above', { rule: r.rule, amount: money(r.above) });
/** What is counted; issue 378: and when it is by the books' rate. */
const countedText = computed(() => {
  const c = props.view.counted;
  if (!c) return '';
  if (c.why === 'NO_BOOKS_RATE')
    return t('rules.request.noRate', { currency: c.currency ?? '' });
  const words = t(`rules.request.counted.${c.what}`, {
    amount: money(c.amount),
  });
  const rate = c.booksRate;
  return rate
    ? `${words} ${t(
        // Of an entry, what posts may be less though its own rate isn't.
        c.what === 'total' || c.what === 'orderTotal'
          ? 'rules.request.atBooks'
          : 'rules.request.entryAtBooks',
        { rate: lineRate(rate.rate, rate.currency, currency.value) }
      )}`
    : words;
});
const togetherAmount = (d: {
  amount: string | null;
  why?: string | null;
}): string =>
  d.why === 'NO_BOOKS_RATE'
    ? t('rules.request.togetherNoRate')
    : d.why === 'MORE_THAN_HELD'
    ? t('rules.request.togetherMoreThanHeld')
    : money(d.amount);
const togetherText = (r: RuleApplied) => {
  const s = r.together;
  if (!s) return '';
  const words =
    s.sum === null
      ? t('rules.request.togetherUnknown', { of: s.of })
      : tn('rules.request.together', s.count, {
          of: s.of,
          sum: money(s.sum),
          days: s.days,
        });
  // In a batch: which of its documents.
  return r.of
    ? `${documentTypeName(t, r.of.schemaName)} ${r.of.name}: ${words}`
    : words;
};
</script>

<template>
  <Notice
    v-if="view.rulesUnverified && !saidAbove"
    level="attention"
    :title="t('rules.home.unverified')"
    data-test="request-rules-unverified"
  >
    <p v-if="!isOwnerSignIn()">{{ t('rules.request.askOwner') }}</p>
    <template v-if="isOwnerSignIn()" #action>
      <router-link :to="{ name: 'approval-rules' }" class="link">{{
        t('rules.home.open')
      }}</router-link>
    </template>
  </Notice>
  <Notice
    v-else-if="top && view.rulesNotMet"
    level="attention"
    data-test="request-rules-held"
    >{{ t('rules.request.notMet') }}
    <template v-if="next">{{ t(next) }}</template></Notice
  >
  <Card
    v-else-if="!top && (view.rulesApply?.length || view.rulesNotMet)"
    class="space-y-3 p-4 sm:p-6"
    data-test="request-rules"
  >
    <h2 class="text-lg font-semibold">{{ t('rules.title') }}</h2>
    <Notice
      v-if="view.rulesNotMet && !saidAbove"
      level="attention"
      data-test="request-rules-not-met"
      >{{ t('rules.request.notMet') }}</Notice
    >
    <ul v-if="view.rulesApply?.length" class="space-y-2 text-sm">
      <li v-for="r in view.rulesApply" :key="r.rule" class="break-words">
        {{ ruleText(r) }}
        <span v-if="r.passkey" class="block">{{
          t(r.deviceBound ? 'rules.deviceBound' : 'rules.passkey')
        }}</span>
        <template v-if="r.together">
          <span class="block">{{ togetherText(r) }}</span>
          <ul class="list-disc pl-5">
            <li v-for="d in r.together.documents" :key="d.schemaName + d.name">
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: d.schemaName, name: d.name },
                }"
                class="link"
                >{{ documentTypeName(t, d.schemaName) }}
                {{ d.name }}</router-link
              >: {{ togetherAmount(d)
              }}{{
                d.why === 'BOOKS_RATE'
                  ? `, ${t('rules.request.togetherAtBooks')}`
                  : ''
              }}
              {{ t(`rules.request.state.${d.state}`) }}
            </li>
          </ul>
        </template>
      </li>
    </ul>
    <p v-if="view.counted" class="text-sm" data-test="request-rules-counted">
      {{ countedText }}
    </p>
    <p
      v-if="view.whoCanApprove && (!decided || view.rulesNotMet)"
      class="font-medium break-words"
      data-test="request-rules-who"
    >
      {{
        who
          ? t('rules.request.who', { people: who })
          : madeIt
          ? t('rules.request.nobodyMadeIt', { names: madeIt })
          : t('rules.request.nobody')
      }}
    </p>
    <p
      v-if="
        view.whoCanApprove && who && madeIt && (!decided || view.rulesNotMet)
      "
      class="break-words text-sm"
      data-test="request-rules-made-it"
    >
      {{ t('rules.request.madeIt', { names: madeIt }) }}
    </p>
    <p v-if="view.signInsChanged?.length" class="break-words text-sm">
      {{
        t('rules.request.changed', {
          names: view.signInsChanged.map(nameOf).join(', '),
        })
      }}
    </p>
  </Card>
</template>
