<script setup lang="ts">
/**
 * Issue 361: something was changed in the company file outside Pacioli, and
 * the owner hasn't explained it yet. On Home, on the returns, the statements
 * and Month end (`upTo`: the last day they show; what is dated later isn't
 * said). It stays until the owner accepts it: opening the page doesn't take
 * it away. On Home also that the record was turned off, since when and why,
 * and that a check didn't get to its end.
 *
 * A read of its own, of what the last check found: the page doesn't wait.
 */
import { computed, onMounted, watch } from 'vue';
import {
  endWords,
  foundWords,
  isOnlyEnd,
  onlyEndWords,
  openUpTo,
} from '../lib/booksCheck';
import { daysAgo, when } from '../lib/format';
import { isOwnerSignIn, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import BooksChangedList from './BooksChangedList.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ upTo?: string | null; home?: boolean }>();
const emit = defineEmits<{
  /** What closing a period with something open has to name. */
  (e: 'seen', seen: string | null): void;
}>();
const load = useLoad(async () => (await api.booksChanged(token())).booksCheck);
onMounted(load.load);
const view = load.data;
defineExpose({
  load: () => load.load({ keep: true }),
  /** Closing a period compares first. */
  recordOn: () => view.value?.state === 'on',
});
const open = computed(() => openUpTo(view.value, props.upTo));
watch(open, (o) => emit('seen', o ? view.value!.seen : null), {
  immediate: true,
});
/** Only that the company file may not be the one that Pacioli wrote last. */
const onlyEnd = computed(() => !!view.value && isOnlyEnd(view.value));
const off = computed(() =>
  props.home && view.value?.state === 'off' ? view.value.acts[0] ?? null : null
);
</script>

<template>
  <Notice
    v-if="view && open"
    level="attention"
    :title="onlyEnd ? onlyEndWords(view) : foundWords(open)"
    data-test="books-changed"
  >
    <p v-if="!onlyEnd">{{ t('booksCheck.who') }}</p>
    <p
      v-for="(e, i) in view.end.findings"
      :key="i"
      data-test="books-changed-end"
    >
      {{ endWords(e, view.end.findings) }}
    </p>
    <p v-if="open.months.length" data-test="books-changed-months">
      {{
        t('booksCheck.notice.until', {
          months: open.months.slice(-12).join(', '),
          at: when(view.checkedAt ?? view.foundAt ?? ''),
        })
      }}
    </p>
    <slot />
    <p v-if="view.basics" data-test="books-changed-basics">
      {{ t('booksCheck.basic.undated') }}
    </p>
    <p v-if="view.undated && !view.basics" data-test="books-changed-undated">
      {{ t('booksCheck.undated') }}
    </p>
    <template v-if="!isOwnerSignIn()">
      <!-- The owner is sent to an accountant, who may only look. -->
      <BooksChangedList
        v-if="open.documents.length"
        :documents="open.documents"
        :count="open.count"
      />
      <p>{{ t('booksCheck.notice.askOwner') }}</p>
    </template>
    <template v-if="isOwnerSignIn()" #action>
      <router-link
        :to="{ name: 'books-check' }"
        class="link"
        data-test="books-changed-open"
        >{{
          t(onlyEnd ? 'booksCheck.todo' : 'booksCheck.notice.open')
        }}</router-link
      >
    </template>
  </Notice>
  <Notice
    v-if="home && view?.state === 'on' && view.failedAt"
    level="attention"
    data-test="books-check-not-ended"
  >
    {{ t('booksCheck.failed', { at: when(view.failedAt) }) }}
    <template v-if="isOwnerSignIn()" #action>
      <router-link :to="{ name: 'books-check' }" class="link">{{
        t('booksCheck.title')
      }}</router-link>
    </template>
  </Notice>
  <Notice
    v-if="off"
    :level="(daysAgo(off.at) ?? 0) < 30 ? 'attention' : 'note'"
    data-test="books-record-off"
  >
    {{
      t('booksCheck.notice.off', {
        at: when(off.at),
        who: off.by ?? '?',
        reason: off.reason ?? '?',
      })
    }}
    <template v-if="isOwnerSignIn()" #action>
      <router-link :to="{ name: 'books-check' }" class="link">{{
        t('booksCheck.title')
      }}</router-link>
    </template>
  </Notice>
</template>
