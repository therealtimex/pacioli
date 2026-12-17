<script setup lang="ts">
/**
 * issue 116 piece 6 (task vn12): the books are over a size limit of a
 * micro-enterprise (Decree 80/2021). A warning, never a ruling.
 *
 * Product/UX (S3-1, S3-2) and the lead: over for every line of business is
 * an attention; over only for farming, industry or construction is a plain
 * note, since a trading company is within its own limits. Each limit is said
 * with the line it is for, so the owner sees at once whether theirs is fine;
 * Pacioli doesn't guess the line. In view: the figures, the limits, the day
 * the rules would change, the link. What Pacioli doesn't know, and the texts,
 * are folded.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import { overAnySector, type MicroSize } from '../lib/microOwner';
import Notice from './ui/Notice.vue';
import WholeText from './WholeText.vue';

const props = withDefaults(
  defineProps<{ size: MicroSize; isOwner?: boolean }>(),
  { isOwner: false }
);
/** With its currency, kept on the amount's line. */
const money = (v: string) => `${amt(v, 'VND')}\u00a0VND`;
const any = computed(() => overAnySector(props.size));
const figures = computed(() => {
  const out: string[] = [];
  const last = props.size.lastYear;
  if (last)
    out.push(
      last.revenue === null
        ? t('microSize.lastCapital', {
            date: day(last.capitalAsOf),
            capital: money(last.capital),
          })
        : t('microSize.last', {
            from: day(last.fromDate),
            to: day(last.toDate),
            revenue: money(last.revenue),
            capital: money(last.capital),
          })
    );
  const now = props.size.thisYear;
  if (now)
    out.push(
      t('microSize.soFar', {
        from: day(now.fromDate),
        to: day(now.toDate),
        revenue: money(now.revenue ?? '0'),
        capital: money(now.capital),
      })
    );
  return out;
});
/** Each line of business with its limits, and whether the books are over. */
const limits = computed(() =>
  [...props.size.limits]
    .sort((a, b) => Number(b.revenue) - Number(a.revenue))
    .map((l) => {
      const over = any.value || l.sector !== 'tradeServices';
      return {
        sector: l.sector,
        over,
        text: t(`microSize.limit.${l.sector}`, {
          revenue: money(l.revenue),
          capital: money(l.capital),
        }),
        state: t(over ? 'microSize.over' : 'microSize.within'),
      };
    })
);
const headcount = computed(() => String(props.size.limits[0]?.headcount ?? ''));
</script>

<template>
  <Notice :level="any ? 'attention' : 'note'" data-test="micro-size">
    <p class="font-semibold">
      {{ t(any ? 'microSize.title' : 'microSize.titleSome') }}
    </p>
    <p
      v-for="(l, i) in figures"
      :key="i"
      class="mt-1"
      data-test="micro-size-figures"
    >
      <WholeText :text="l" />
    </p>
    <ul class="mt-1 list-disc pl-5" data-test="micro-size-limits">
      <li v-for="l in limits" :key="l.sector" :data-sector="l.sector">
        {{ l.text }}{{ ' ' }}<strong>{{ l.state }}</strong>
      </li>
    </ul>
    <p class="mt-1" data-test="micro-size-next">
      <WholeText
        :text="
          t(any ? 'microSize.next' : 'microSize.nextSome', {
            from: day(size.changeFrom),
          })
        "
      />
    </p>
    <p v-if="isOwner" class="mt-1">
      <router-link
        class="link font-semibold"
        :to="{ name: 'settings', query: { focus: 'org-type' } }"
        data-test="micro-size-settings"
        >{{ t('microSize.settings') }}</router-link
      >
    </p>
    <details class="mt-1" data-test="micro-size-more">
      <summary class="cursor-pointer link w-fit">
        {{ t('microSize.more') }}
      </summary>
      <p class="mt-1" data-test="micro-size-unknown">
        {{ t('microSize.unknown', { n: headcount }) }}
      </p>
      <p class="mt-1">
        <WholeText
          :text="
            t('microSize.keeps', {
              until: day(size.keepsUntil),
              from: day(size.changeFrom),
            })
          "
        />
      </p>
    </details>
  </Notice>
</template>
