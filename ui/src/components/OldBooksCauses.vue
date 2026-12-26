<script setup lang="ts">
/**
 * Issue 309, third step: the entries that make a period differ, from the old
 * journal that was given with it. It tells what each book has, not which one
 * is right; and what the entries don't explain is named as unexplained.
 */
import { computed } from 'vue';
import { amt, day, nonZero } from '../lib/format';
import {
  causeWords,
  restWords,
  SHOWN,
  sidesWords,
  type OldBooksCauses,
} from '../lib/oldBooks';
import { t } from '../lib/session';

const props = defineProps<{ causes: OldBooksCauses; file: string }>();
const amount = (n: string) => amt(n);
const more = computed(
  () => props.causes.more + Math.max(props.causes.found.length - SHOWN, 0)
);
const rests = computed(() =>
  props.causes.accounts.filter(
    ({ rest }) => nonZero(rest.debit) || nonZero(rest.credit)
  )
);
const skipped = computed(() => {
  const s = props.causes.skippedNumbers;
  return s?.numbers.length ? s : null;
});
</script>

<template>
  <div class="space-y-3" data-test="old-books-causes">
    <div class="space-y-1">
      <h3 id="old-books-causes-title" class="font-semibold">
        {{ t('oldBooks.causes') }}
      </h3>
      <p>
        {{
          t(causes.found.length ? 'oldBooks.causesOf' : 'oldBooks.causesNone', {
            n: causes.vouchers,
            file,
          })
        }}
      </p>
      <table
        v-if="causes.found.length"
        class="tbl tbl-cards tbl-cards-wide"
        role="table"
        aria-labelledby="old-books-causes-title"
        data-test="old-books-found"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('oldBooks.col.entry') }}</th>
            <th role="columnheader">{{ t('tb.col.account') }}</th>
            <th role="columnheader" class="num">
              {{ t('oldBooks.col.journal') }}
            </th>
            <th role="columnheader" class="num">Pacioli</th>
          </tr>
        </thead>
        <tbody
          v-for="(x, i) in causes.found.slice(0, SHOWN)"
          :key="i"
          role="rowgroup"
          class="tbl-group"
        >
          <tr v-for="(l, j) in x.lines" :key="l.code" role="row">
            <td
              v-if="!j"
              role="cell"
              class="align-top"
              :rowspan="x.lines.length"
            >
              <span class="font-semibold sm:font-normal">{{
                causeWords(x, t, day).title
              }}</span
              >{{ ' ' }}
              <span class="block text-sm text-text-muted">{{
                causeWords(x, t, day).what
              }}</span
              >{{ ' ' }}
              <span
                v-if="x.voucher?.description"
                class="block text-sm text-text-muted break-words"
                >{{ x.voucher.description }}</span
              >
            </td>
            <td role="cell" class="font-medium sm:font-normal">{{ l.code }}</td>
            <td role="cell" class="num" :data-label="t('oldBooks.col.journal')">
              {{ sidesWords(l.old, t, amount) }}
            </td>
            <td role="cell" class="num" data-label="Pacioli">
              {{ sidesWords(l.pacioli, t, amount) }}
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="causes.sameFigures" data-test="old-books-same-figures">
        {{ t('oldBooks.sameFigures', { n: causes.sameFigures }) }}
      </p>
      <p v-if="more">{{ t('oldBooks.more', { n: more }) }}</p>
    </div>
    <div class="space-y-1" data-test="old-books-rest">
      <h3 class="font-semibold">{{ t('oldBooks.rest') }}</h3>
      <p v-if="!rests.length">{{ t('oldBooks.restNone') }}</p>
      <template v-else>
        <p>{{ t('oldBooks.restWhy') }}</p>
        <ul class="list-disc pl-5">
          <li v-for="a in rests.slice(0, SHOWN)" :key="a.code">
            {{ restWords(a, t, amount) }}
          </li>
        </ul>
        <p v-if="rests.length > SHOWN">
          {{ t('oldBooks.more', { n: rests.length - SHOWN }) }}
        </p>
      </template>
      <p v-if="skipped" data-test="old-books-skipped">
        {{ t('oldBooks.skipped', { numbers: skipped.numbers.join(', ') }) }}
        <template v-if="skipped.more">{{
          t('oldBooks.more', { n: skipped.more })
        }}</template>
      </p>
      <p v-if="causes.unreadableRows.length" data-test="old-books-journal-rows">
        {{
          t('oldBooks.journalRows', {
            rows: causes.unreadableRows.map((r) => r.row).join(', '),
          })
        }}
      </p>
      <p v-if="causes.ofOtherDays">
        {{ t('oldBooks.otherDays', { n: causes.ofOtherDays }) }}
      </p>
    </div>
  </div>
</template>
