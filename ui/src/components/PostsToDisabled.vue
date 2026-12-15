<script setup lang="ts">
/**
 * r45 (agent-dev r42, master 5dce90ba): before Post, the documents that
 * post to an account disabled since the approval, each with its accounts,
 * and what to do (lib/view.ts disabledWarning). For a batch's detail now;
 * a single approval's detail takes the same field when agent-dev's round
 * adds it. Post stays where it is: enabling the account lets it post under
 * the same approval.
 *
 * Task os1: no box of its own; it is one reason in the page's stop
 * (ApprovalStop), which gives the tone.
 */
import { computed } from 'vue';
import {
  disabledWarning,
  type Lapse,
  type PostsToDisabled,
} from '../lib/view';
import { documentTypeName } from '../lib/docTypes';
import { t } from '../lib/session';

const props = defineProps<{
  /** The approval or batch: its stored status and its effective state. */
  record: { status: string; effectiveStatus?: string; lapsed?: Lapse | null };
  items?: PostsToDisabled[];
  batch?: boolean;
}>();
const warning = computed(() =>
  disabledWarning(props.record, props.items, Boolean(props.batch))
);
</script>

<template>
  <div
    v-if="warning"
    data-test="posts-to-disabled"
    :data-state="record.effectiveStatus ?? record.status"
  >
    <p class="font-semibold">{{ t(warning.title) }}</p>
    <ul class="list-disc pl-5 space-y-0.5">
      <li
        v-for="i in warning.items"
        :key="`${i.schemaName}/${i.name}`"
        class="break-words"
        data-test="posts-to-disabled-item"
        :data-document="i.name"
      >
        {{
          t('disabled.item', {
            document: `${documentTypeName(t, i.schemaName, null)} ${i.name}`,
            accounts: i.accounts.join(', '),
          })
        }}
      </li>
    </ul>
    <p data-test="posts-to-disabled-what">{{ t(warning.key) }}</p>
  </div>
</template>
