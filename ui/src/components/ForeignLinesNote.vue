<script setup lang="ts">
/**
 * Issue 318: a journal entry's lines on an account in another currency, on
 * its approval and in a batch, also while the lines are closed: the amount in
 * that currency, the rate as the bank prints it, and what they give in the
 * books' currency. The rows it posts are in the books' currency alone, so
 * the bank's paper can't be compared with them. Read by the server from what
 * was signed. Gain or loss comes once, from the entry's own exchange line.
 */
import { computed } from 'vue';
import { rateInWords } from '../lib/bankRate';
import { amt, amtShort } from '../lib/format';
import { t } from '../lib/session';
import type { ForeignLine, ForeignLines } from '../lib/view';

const props = withDefaults(
  defineProps<{
    lines: ForeignLines;
    /** The books' currency. */
    currency: string | null;
    /** `will`: not posted yet; `posted`; `would`: it can't post any more. */
    state: 'will' | 'posted' | 'would';
    /** A request to cancel a posted entry: these are what it posted. */
    cancel?: boolean;
    /** At most this many lines, then how many more; null: all of them. */
    limit?: number | null;
  }>(),
  { cancel: false, limit: null }
);

const shown = computed(() =>
  props.limit === null
    ? props.lines.lines
    : props.lines.lines.slice(0, props.limit)
);
const more = computed(() => props.lines.lines.length - shown.value.length);
const books = (v: string) =>
  `${amtShort(v, props.currency)} ${props.currency ?? ''}`.trim();
const state = computed(() => (props.cancel ? 'posted' : props.state));
const words = (l: ForeignLine) => {
  const line = l.rate
    ? t('foreignLines.line', {
        account: l.account,
        amount: `${amt(l.amount, l.currency)} ${l.currency}`,
        rate: rateInWords(l.rate),
        worked: books(l.worked ?? '0'),
      })
    : t('foreignLines.noRate', {
        account: l.account,
        amount: `${amt(l.amount, l.currency)} ${l.currency}`,
        entered: books(l.entered ?? '0'),
      });
  return l.posted === undefined
    ? line
    : `${line} ${t(`foreignLines.${state.value}`, {
        posted: books(l.posted),
      })}`;
};
/** The reason of a gain or loss; a rounding alone has none. */
const why = computed(
  () =>
    props.lines.exchange !== null && props.lines.exchange.kind !== 'rounding'
);
</script>

<template>
  <div class="text-sm space-y-1 min-w-0" data-test="foreign-lines">
    <p class="font-semibold">
      {{ t(cancel ? 'foreignLines.titleCancel' : 'foreignLines.title') }}
    </p>
    <p
      v-for="(l, i) in shown"
      :key="i"
      class="break-words"
      data-test="foreign-line"
    >
      {{ words(l) }}
    </p>
    <p v-if="more > 0" class="text-text-muted" data-test="foreign-lines-more">
      {{ t('foreignLines.more', { n: more }) }}
    </p>
    <p v-if="lines.exchange" data-test="foreign-lines-exchange">
      {{
        t(`foreignLines.${lines.exchange.kind}`, {
          amount: books(lines.exchange.amount),
        })
      }}<template v-if="why">{{ ` ${t('foreignLines.why')}` }}</template>
    </p>
    <!-- Issue 453: apart, as it may be taxed otherwise. -->
    <p
      v-for="b in lines.takenBack ?? []"
      :key="`${b.account}/${b.kind}`"
      class="break-words"
      data-test="foreign-lines-taken-back"
    >
      {{
        t(`foreignLines.takenBack.${b.kind}`, {
          amount: books(b.amount),
          account: b.account,
        })
      }}
    </p>
  </div>
</template>
