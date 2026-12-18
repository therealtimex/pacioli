<script setup lang="ts">
/**
 * issue 109 (task vn11; Product/UX vn11 ask 7, S2-1): a payment the
 * contractor tax return can't give figures for. The price includes the
 * taxes, so the tax is worked out on what was paid with it, and the books
 * don't say which tax is this payment's (never a guessed split).
 *
 * When it is due comes first, on its own line, then two steps in the order
 * that ends somewhere: the accountant, who can fill in the form from the
 * entries named here; then how to see the figures here.
 *
 * When the company declares by month there is nothing to ask or cancel: the
 * payment is on the month's return, and the notice only leads there.
 *
 * vn11 (Product/UX ask 16, S2-1): the box stays a status. When a tax entry
 * can be linked, step 2 is one line leading to the question's own section
 * below (FctLinkQuestion), or, for anyone but the owner, says that the
 * owner can say it on this page. An entry that can't be linked keeps
 * today's step, with why. A saved link that no longer holds comes first,
 * with why (S3-3).
 */
import { computed, nextTick } from 'vue';
import { t } from '../lib/session';
import { day } from '../lib/format';
import type { FctLinkEntry, FctStaleLink, FctUnlinked } from '../lib/fctReturn';
import { LINK_QUESTION_ID, unlinkable } from '../lib/fctTaxLink';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  of: FctUnlinked;
  /** When it is due, in words. */
  due: string;
  /** Declared by month: the month whose return has it, and its name. */
  month?: { period: string; name: string };
  /** Whoever signed in is the owner: the question is theirs. */
  owner?: boolean;
  /** The entries the question below offers. */
  offered?: FctLinkEntry[];
  /** Saved links to this payment that no longer hold. */
  stale?: FctStaleLink[];
}>();
const way = computed(() =>
  props.of.reason === 'TAX_APART' ? 'apart' : 'none'
);
const asked = computed(() => (props.offered ?? []).length > 0);
const cannot = computed(() =>
  asked.value ? unlinkable(props.of, props.offered ?? []) : []
);
const staleWords = (l: FctStaleLink) =>
  t('fctReturn.link.staleHere', {
    date: l.savedOn ? day(l.savedOn) : t('fctReturn.link.someDay'),
    entry: l.withholding.name,
    why: t(`fctReturn.link.why.${l.reason}`, {
      entry: l.withholding.name,
      payment: l.payment.name,
      party: l.party,
    }),
  });
async function toQuestion() {
  await nextTick();
  if (typeof document === 'undefined') return;
  const el = document.getElementById(LINK_QUESTION_ID);
  el?.scrollIntoView?.({ block: 'start' });
  el?.focus();
}
</script>

<template>
  <Notice v-if="month" level="note" data-test="fct-no-figures">
    <p class="font-semibold">{{ t('fctReturn.noFigures.byMonth') }}</p>
    <p class="mt-1" data-test="fct-no-figures-due">
      <WholeText :text="due" />{{ ' ' }}
      <router-link
        :to="{ path: '/contractor-return', query: { period: month.period } }"
        class="link"
        data-test="fct-no-figures-month"
        >{{ t('fctReturn.toMonth', { month: month.name }) }}</router-link
      >
    </p>
  </Notice>
  <Notice v-else level="attention" data-test="fct-no-figures">
    <p class="font-semibold">{{ t('fctReturn.noFigures.title') }}</p>
    <p
      v-for="l in stale ?? []"
      :key="l.withholding.name"
      class="mt-1"
      data-test="fct-no-figures-stale"
    >
      <WholeText :text="staleWords(l)" />
    </p>
    <p class="mt-1">
      <WholeText :text="t(`fctReturn.noFigures.${way}`, { party: of.party })" />
    </p>
    <p class="mt-1" data-test="fct-no-figures-due">
      <WholeText :text="due" />
    </p>
    <dl class="mt-2 space-y-1" data-test="fct-no-figures-entries">
      <div
        v-for="[key, rows] in ([
          ['payment', of.payments],
          ['others', of.otherPayments],
          ['tax', of.withholdings],
        ] as const)"
        v-show="rows.length"
        :key="key"
      >
        <dt class="inline">{{ t(`fctReturn.noFigures.${key}`) }}</dt>
        {{ ' ' }}
        <dd class="inline">
          <template v-for="(d, i) in rows" :key="`${d.schemaName}/${d.name}`"
            ><template v-if="i">, </template
            ><router-link
              :to="{
                name: 'document',
                params: { schemaName: d.schemaName, name: d.name },
              }"
              class="link wrap-anywhere"
              ><WholeText :text="d.name" /></router-link
            >{{ ' '
            }}<span class="whitespace-nowrap"
              >({{ day(d.date) }})</span
            ></template
          >
        </dd>
      </div>
    </dl>
    <ol
      class="mt-2 list-decimal space-y-1 pl-5"
      data-test="fct-no-figures-steps"
    >
      <li>
        <strong>{{ t('fctReturn.noFigures.file') }}</strong
        >{{ ' ' }}{{ t(`fctReturn.noFigures.file.${way}`) }}
      </li>
      <li v-if="asked" data-test="fct-no-figures-link">
        <strong>{{ t('fctReturn.noFigures.see') }}</strong
        >{{ ' '
        }}<a
          v-if="owner"
          class="link"
          :href="`#${LINK_QUESTION_ID}`"
          data-test="fct-no-figures-to-question"
          @click.prevent="toQuestion"
          >{{ t('fctReturn.link.below') }}</a
        ><template v-else>{{ t('fctReturn.link.ownerSays') }}</template>
        <p
          v-for="c in cannot"
          :key="c.entry.name"
          class="mt-1"
          data-test="fct-no-figures-cannot"
        >
          <WholeText
            :text="
              t(`fctReturn.link.cannot.${c.why}`, { name: c.entry.name }) +
              ' ' +
              t('fctReturn.link.cannotThen')
            "
          /><template v-if="of.booksClosed"
            >{{ ' ' }}{{ t('fctReturn.noFigures.closed') }}</template
          >
        </p>
      </li>
      <li v-else>
        <strong>{{ t('fctReturn.noFigures.see') }}</strong
        >{{ ' ' }}{{ t(`fctReturn.noFigures.see.${way}`)
        }}<template v-if="of.booksClosed"
          >{{ ' ' }}{{ t('fctReturn.noFigures.closed') }}</template
        >
      </li>
    </ol>
  </Notice>
</template>
