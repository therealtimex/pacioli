<script setup lang="ts">
/**
 * issue 116 piece 3 (task vn12): the period's entries that none of the books
 * the tax group asks for takes, so none is dropped without a word. Most are
 * usual: the counts an optional book would hold, each with its link, then
 * the entries in no Circular 58 book, to look through with an accountant.
 */
import { computed } from 'vue';
import { t, tn } from '../lib/session';
import { amt, day } from '../lib/format';
import { bookCode } from '../lib/accountingBooks';
import {
  accountNumberOf,
  allGroupDays,
  type MicroUntaken,
} from '../lib/microOwner';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import WholeText from './WholeText.vue';

const props = withDefaults(
  defineProps<{ untaken: MicroUntaken; currency: string; busy?: boolean }>(),
  { busy: false }
);
defineEmits<{ (e: 'more'): void }>();
const period = computed(() => ({
  from: day(props.untaken.fromDate),
  to: day(props.untaken.toDate),
}));
</script>

<template>
  <Card class="p-4 space-y-3" data-test="micro-untaken">
    <h2 id="micro-untaken" class="font-semibold" tabindex="-1">
      {{ t('microUntaken.title') }}
    </h2>
    <p v-if="!untaken.total" class="text-sm" data-test="micro-untaken-none">
      <WholeText
        :text="
          t(
            allGroupDays(untaken)
              ? 'microUntaken.allIn'
              : 'microUntaken.allInGroupDays',
            period
          )
        "
      />
    </p>
    <template v-else>
      <p class="text-sm" data-test="micro-untaken-intro">
        <WholeText :text="tn('microUntaken.count', untaken.total, period)" />{{
          ' '
        }}{{ t('microUntaken.usual') }}
      </p>
      <ul
        v-if="untaken.byOptionalBook.length"
        class="text-sm space-y-1"
        data-test="micro-untaken-optional"
      >
        <li v-for="b in untaken.byOptionalBook" :key="b.book">
          <router-link
            class="link"
            :to="{
              name: 'accounting-books',
              query: {
                book: b.book,
                from: untaken.fromDate,
                to: untaken.toDate,
              },
            }"
            :data-book="b.book"
            data-test="micro-untaken-book"
            >{{ bookCode(b.book) }}</router-link
          >{{ ' ' }}{{ tn('microUntaken.wouldHold', b.count) }}
        </li>
      </ul>
      <p class="text-sm" data-test="micro-untaken-nobook">
        {{
          untaken.inNoBook
            ? tn('microUntaken.inNoBook', untaken.inNoBook)
            : t('microUntaken.noneInNoBook')
        }}
      </p>
      <ul
        v-if="untaken.entries.length"
        class="divide-y divide-border text-sm"
        data-test="micro-untaken-entries"
      >
        <li
          v-for="e in untaken.entries"
          :key="`${e.referenceType}/${e.referenceName}`"
          class="py-2 flex flex-wrap items-baseline gap-x-3 gap-y-1"
          data-test="micro-untaken-entry"
        >
          <span class="tnum text-text-muted whitespace-nowrap">{{
            day(e.date)
          }}</span>
          <router-link
            class="link min-w-0 max-w-full wrap-anywhere"
            :to="{
              name: 'document',
              params: { schemaName: e.referenceType, name: e.referenceName },
            }"
            >{{ e.referenceName }}</router-link
          >
          <span v-if="e.party" class="min-w-0 wrap-anywhere">{{
            e.party
          }}</span>
          <span class="text-text-muted min-w-0 wrap-anywhere">{{
            t('microUntaken.accounts', {
              accounts: e.accounts.map(accountNumberOf).join(', '),
            })
          }}</span>
          <span class="tnum ml-auto"
            >{{ amt(e.amount, currency) }}&nbsp;{{ currency }}</span
          >
        </li>
      </ul>
      <Button
        v-if="untaken.nextOffset !== null"
        variant="outline"
        size="sm"
        :loading="busy"
        data-test="micro-untaken-more"
        @click="$emit('more')"
        >{{ t('microUntaken.more') }}</Button
      >
    </template>
  </Card>
</template>
