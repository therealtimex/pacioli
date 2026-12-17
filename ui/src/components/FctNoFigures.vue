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
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { day } from '../lib/format';
import type { FctUnlinked } from '../lib/fctReturn';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = defineProps<{
  of: FctUnlinked;
  /** When it is due, in words. */
  due: string;
  /** Declared by month: the month whose return has it, and its name. */
  month?: { period: string; name: string };
}>();
const way = computed(() =>
  props.of.reason === 'TAX_APART' ? 'apart' : 'none'
);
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
              >{{ d.name }}</router-link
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
      <li>
        <strong>{{ t('fctReturn.noFigures.see') }}</strong
        >{{ ' ' }}{{ t(`fctReturn.noFigures.see.${way}`)
        }}<template v-if="of.booksClosed"
          >{{ ' ' }}{{ t('fctReturn.noFigures.closed') }}</template
        >
      </li>
    </ol>
  </Notice>
</template>
