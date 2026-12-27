<script setup lang="ts">
/**
 * Issue 361: the accounts, tax rates, customers, settings and the like that
 * were changed outside Pacioli, by kind: what was there and what is there
 * now, what it can have moved, and what to do. For the owner's page alone, as
 * a tax number or a bank account can stand here.
 */
import { computed } from 'vue';
import {
  advice,
  asksBeforePaying,
  basicGroups,
  basicName,
  basicTable,
  isGone,
  kindWords,
  valueLines,
} from '../lib/basicWords';
import { dateWords, whatWords, type BooksCheckPage } from '../lib/booksCheck';
import { when } from '../lib/format';
import { isIndia } from '../lib/gst';
import { session, t } from '../lib/session';
import Card from './ui/Card.vue';

const props = defineProps<{ documents: BooksCheckPage['documents'] }>();
const groups = computed(() => basicGroups(props.documents));
const india = computed(() => isIndia(session.companyView?.country));
/** Of a setting that has words, its one line names it. */
const saysItself = (d: BooksCheckPage['documents'][number]) =>
  d.basic === 'setting' && !!valueLines(d)[0]?.startsWith(`${basicName(d)}:`);
/** Its own word tells more than a name such as "0001". */
const hasOwnWord = (d: BooksCheckPage['documents'][number]) =>
  !!d.name &&
  d.basic !== 'setting' &&
  basicTable(d) !== kindWords('kind', d.basic ?? 'other');
</script>

<template>
  <div class="space-y-3" data-test="basics-changed">
    <p class="font-medium">{{ t('booksCheck.basic.copyFirst') }}</p>
    <Card
      v-for="g in groups"
      :key="g.kind"
      class="space-y-3 p-4"
      :data-test="`basics-changed-${g.kind}`"
    >
      <h2 class="font-semibold">
        {{ kindWords('kind', g.kind) }}
      </h2>
      <ul class="space-y-3">
        <li v-for="(d, i) in g.found" :key="i" class="space-y-1">
          <p v-if="!saysItself(d)" class="wrap-anywhere">
            <span class="font-medium">{{
              hasOwnWord(d) ? basicTable(d) : basicName(d)
            }}</span
            ><template v-if="hasOwnWord(d)"
              >{{ ' '
              }}<span class="text-sm text-text-muted">{{
                d.name
              }}</span></template
            >: {{ whatWords(d)
            }}<template v-if="d.date || d.now">, {{ dateWords(d) }}</template>
          </p>
          <p v-if="isGone(d)" class="text-sm">
            {{ t('booksCheck.basic.gone') }}
          </p>
          <ul
            v-if="valueLines(d).length"
            :class="saysItself(d) ? '' : 'list-disc pl-5 text-sm'"
          >
            <li v-for="l in valueLines(d)" :key="l" class="wrap-anywhere">
              {{ l }}
            </li>
          </ul>
          <p class="text-sm text-text-muted">
            {{ t('booksCheck.since', { at: when(d.since) }) }}.
            {{
              d.without ? t('booksCheck.without', { at: when(d.without) }) : ''
            }}
          </p>
        </li>
      </ul>
      <p v-for="a in advice(g.found, india)" :key="a">{{ a }}</p>
      <p
        v-if="asksBeforePaying(g.found)"
        class="font-medium"
        data-test="basics-changed-pay"
      >
        {{ t('booksCheck.basic.pay') }}
      </p>
    </Card>
  </div>
</template>
