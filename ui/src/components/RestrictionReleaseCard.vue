<script setup lang="ts">
/**
 * ui r172 (core2 r169, #90 P5; Product/UX words-core2-r169 W1, words-r172):
 * a release's approval page says what the release does, read live: the
 * amount from the restriction on its date, what's left now and after it,
 * that it moves the amount between the two classes of net assets and the
 * total stays the same; then the other release drafts waiting on the same
 * restriction ("Another release …" for one, Product/UX's words; the
 * plural for more), and when together they come to more than is left after
 * this one (whichever posts last is refused).
 */
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import type { RestrictionReleaseFacts } from '../lib/restrictions';
import { t, tn } from '../lib/session';

const props = defineProps<{
  release: RestrictionReleaseFacts;
  currency: string | null;
}>();
const m = (v: string) => amt(v, props.currency);
const others = computed(() => props.release.otherPending);
</script>

<template>
  <section
    class="rounded-md border border-border p-3 space-y-2"
    data-test="restriction-release-card"
  >
    <h3 class="font-semibold break-words">
      {{
        t('restrictions.release.title', { restriction: release.restriction })
      }}
    </h3>
    <p class="break-words" data-test="release-card-facts">
      {{
        t('restrictions.releaseCard.facts', {
          amount: m(release.amount),
          restriction: release.restriction,
          date: day(release.date),
          leftNow: m(release.leftNow),
          leftAfter: m(release.leftAfter),
        })
      }}
    </p>
    <p
      v-if="others.count > 0"
      class="break-words"
      data-test="release-card-others"
    >
      {{
        others.count === 1
          ? t('restrictions.releaseCard.another', { amount: m(others.amount) })
          : tn('restrictions.releaseCard.others', others.count, {
              amount: m(others.amount),
            })
      }}
      <strong
        v-if="others.moreThanLeftAfter"
        class="font-semibold"
        data-test="release-card-more"
        >{{ t('restrictions.releaseCard.more') }}</strong
      >
    </p>
  </section>
</template>
