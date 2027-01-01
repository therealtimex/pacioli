<script setup lang="ts">
/**
 * Issue 383: an approved batch of which a later rejection took something
 * back: what isn't posted for that, whether the rest is, and by which
 * rejection. Read live, not part of what is signed.
 */
import { computed } from 'vue';
import { t, tn } from '../lib/session';
import type { Batch } from '../lib/view';
import Notice from './ui/Notice.vue';

const props = defineProps<{ batch: Batch }>();
defineEmits<{ (e: 'jump', name: string): void }>();
const left = computed(() => props.batch.leftOut!);
/** Issue 268: how each goes on is said where the withdrawal is. */
const onlyWithdrawn = computed(() =>
  left.value.documents.every((d) => d.withdrawn || d.why === 'waitsFor')
);
const more = computed(() => left.value.count - left.value.documents.length);
</script>

<template>
  <Notice
    level="attention"
    :title="
      tn('rejectedBefore.leftOut', left.count + (left.alsoHeld?.count ?? 0))
    "
    data-test="batch-taken-back"
  >
    <ul class="list-disc space-y-1 pl-5">
      <li
        v-for="d in left.documents"
        :key="`${d.schemaName} ${d.name}`"
        class="wrap-anywhere"
      >
        <button
          type="button"
          class="link id wrap-anywhere text-left"
          @click="$emit('jump', d.name)"
        >
          {{ d.name }}</button
        >:
        <template v-if="d.why === 'overruled'"
          >{{
            d.withdrawn
              ? d.as
                ? t('withdrawn.leftOutAs', { name: d.as })
                : t('withdrawn.leftOut')
              : d.undoes
              ? t('rejectedBefore.leftOutUndoes', { name: d.undoes.name })
              : d.as
              ? t('rejectedBefore.leftOutAs', { name: d.as })
              : t('rejectedBefore.leftOutBy')
          }}
          <router-link
            v-if="!d.withdrawn"
            :to="{ name: 'detail', params: { id: d.by } }"
            class="link"
            >{{ d.by }}</router-link
          ></template
        >
        <template v-else>{{
          t('rejectedBefore.leftOutFor', { on: d.on ?? '' })
        }}</template>
      </li>
      <li v-if="more > 0">
        {{ t('rejectedBefore.more', { count: more }) }}
      </li>
    </ul>
    <p
      v-if="left.alsoHeld"
      class="mt-1 wrap-anywhere"
      data-test="batch-also-held"
    >
      {{
        tn('rejectedBefore.alsoHeld', left.alsoHeld.count, {
          entry: left.alsoHeld.entry,
        })
      }}
    </p>
    <p class="mt-1">
      {{
        t(
          onlyWithdrawn
            ? left.nothingPosts
              ? 'withdrawn.leftOutAll'
              : 'withdrawn.leftOutRest'
            : left.nothingPosts
            ? 'rejectedBefore.leftOutAll'
            : 'rejectedBefore.leftOutRest'
        )
      }}
    </p>
  </Notice>
</template>
