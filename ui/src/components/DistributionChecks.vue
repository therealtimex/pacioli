<script setup lang="ts">
/**
 * issue 101 part 3 (Product/UX r203b S3-2, a release condition): on the
 * approval page of a shareholder distribution, under the ledger rows, the
 * checks the tool made when it was asked for (`approval.distributionChecks`):
 * proportion to shares, the shareholder's wages, the AAA. "For your
 * preparer": they stop nothing and are not part of what is signed.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { amt, day } from '../lib/format';
import { formatAmount } from '../lib/money';
import Badge from './ui/Badge.vue';
import {
  cautionFor,
  checkWords,
  percent2,
  proportionRows,
  receiverOf,
  sourceWords,
  statusOf,
} from '../lib/distributionChecks';
import type { DistributionCheck } from '../lib/distributionChecks';

const props = defineProps<{
  checks: DistributionCheck[];
  currency?: string | null;
}>();

const shown = () => ({
  amt: (v: string) => amt(v, props.currency),
  day: (iso: string) => day(iso),
  lang: session.lang,
});

/** ui r185: whose row says "this one included". */
const receiver = computed(() => receiverOf(props.checks));
/**
 * ui r185 (Product/UX r156b S4 2): the wages note's "the S corporation card
 * in Settings" as a link to it; null for any other words.
 */
function linkedWords(c: DistributionCheck) {
  if (c.check !== 'wages') return null;
  const words = checkWords(c, t, shown());
  const link = t('distChecks.wages.cardLink');
  const i = words.indexOf(link);
  if (i < 0) return null;
  // As parts (BatchDetail's way out): the words exactly as written.
  return [
    { text: words.slice(0, i), link: false },
    { text: link, link: true },
    { text: words.slice(i + link.length), link: false },
  ];
}
const VARIANT = {
  listed: 'warning',
  clear: 'success',
  unknown: 'info',
} as const;

function pct(p: string) {
  return `${formatAmount(percent2(p) ?? p, 2, session.lang)}%`;
}
function points(p: string) {
  const v = percent2(p) ?? p;
  const plus = !v.startsWith('-') && /[1-9]/.test(v) ? '+' : '';
  return t('distChecks.proportion.points', {
    points: `${plus}${formatAmount(v, 2, session.lang)}`,
  });
}
</script>

<template>
  <section
    class="rounded-md border border-border p-3 space-y-3"
    data-test="distribution-checks"
    aria-labelledby="distribution-checks-title"
  >
    <div class="space-y-1">
      <h3 id="distribution-checks-title" class="font-semibold">
        {{ t('distChecks.title') }}
      </h3>
      <p class="text-sm text-text-muted" data-test="distribution-checks-intro">
        {{ t('distChecks.intro') }}
      </p>
    </div>
    <ul class="space-y-3">
      <li
        v-for="c in props.checks"
        :key="c.check"
        class="space-y-1 min-w-0"
        data-test="distribution-check"
        :data-check="c.check"
      >
        <p class="flex flex-wrap items-center gap-2">
          <span class="font-medium">{{
            ['proportion', 'wages', 'aaa'].includes(c.check)
              ? t(`distChecks.name.${c.check}`)
              : c.check
          }}</span>
          <Badge
            v-if="statusOf(c)"
            size="compact"
            :variant="VARIANT[statusOf(c)!]"
            data-test="distribution-check-status"
            >{{ t(`distChecks.status.${statusOf(c)}`) }}</Badge
          >
        </p>
        <p class="break-words" data-test="distribution-check-words">
          <template v-if="linkedWords(c)"
            ><template v-for="(p, i) in linkedWords(c)!" :key="i"
              ><router-link
                v-if="p.link"
                :to="{ name: 'settings', query: { focus: 's-corp-codes' } }"
                class="link"
                data-test="distribution-check-settings"
                >{{ p.text }}</router-link
              ><template v-else>{{ p.text }}</template></template
            ></template
          >
          <template v-else>{{ checkWords(c, t, shown()) }}</template>
        </p>
        <!-- One block per shareholder, its figures as a list: no table to
             scroll sideways at 390 px. -->
        <ul
          v-if="proportionRows(c)"
          class="space-y-2"
          data-test="distribution-check-shares"
        >
          <li
            v-for="r in proportionRows(c)!"
            :key="r.party"
            class="border-t border-border pt-2 min-w-0"
            data-test="distribution-check-share"
          >
            <p class="font-medium break-words" data-test="share-party">
              {{ r.party }}
            </p>
            <dl class="share-figures text-sm tnum">
              <div>
                <!-- ui r185 (Product/UX r156b S4 1): "this one included"
                     only on the receiver's row. -->
                <dt class="text-text-muted">
                  {{
                    r.party === receiver
                      ? t('distChecks.proportion.distributions')
                      : t('distChecks.proportion.others')
                  }}
                </dt>
                <dd data-test="share-distributions">
                  {{ amt(r.distributions, props.currency) }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">
                  {{ t('distChecks.proportion.ofDistributions') }}
                </dt>
                <dd data-test="share-of-distributions">
                  {{ pct(r.distributionPercent) }}
                </dd>
              </div>
              <div>
                <dt class="text-text-muted">
                  {{ t('distChecks.proportion.ofShares') }}
                </dt>
                <dd data-test="share-of-shares">{{ pct(r.sharePercent) }}</dd>
              </div>
              <div>
                <dt class="text-text-muted">
                  {{ t('distChecks.proportion.difference') }}
                </dt>
                <dd data-test="share-difference">{{ points(r.difference) }}</dd>
              </div>
            </dl>
          </li>
        </ul>
        <p
          v-if="cautionFor(c)"
          class="text-sm"
          data-test="distribution-check-caution"
        >
          {{ t('distChecks.wages.caution') }}
        </p>
        <p
          class="text-xs text-text-muted break-words"
          data-test="distribution-check-source"
        >
          {{ t('distChecks.sourceLabel', { source: sourceWords(c, t) }) }}
        </p>
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* Two figures a row on a phone, four from 640 px; each wraps in its cell. */
.share-figures {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.25rem 0.75rem;
}
.share-figures dd {
  overflow-wrap: anywhere;
}
@media (min-width: 640px) {
  .share-figures {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
