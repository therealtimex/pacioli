<script setup lang="ts">
/**
 * r45 (agent-dev r42, master 5dce90ba): before Post, the documents that
 * post to an account disabled since the approval, each with its accounts,
 * and what to do (lib/view.ts disabledWarning). For a batch's detail now;
 * a single approval's detail takes the same field when agent-dev's round
 * adds it. Post stays where it is: enabling the account lets it post under
 * the same approval.
 */
import { computed } from 'vue';
import { disabledWarning, type PostsToDisabled } from '../lib/view';
import { documentTypeName } from '../lib/docTypes';
import { t } from '../lib/session';
import Alert from './ui/Alert.vue';

const props = defineProps<{
  status: string;
  items?: PostsToDisabled[];
  batch?: boolean;
}>();
const warning = computed(() =>
  disabledWarning(props.status, props.items, Boolean(props.batch))
);
</script>

<template>
  <Alert
    v-if="warning"
    tone="warn"
    data-test="posts-to-disabled"
    :data-state="status"
  >
    <p class="font-semibold">{{ t('disabled.title') }}</p>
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
  </Alert>
</template>
