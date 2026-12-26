<script setup lang="ts">
/**
 * Issue 365: the named approvers' and viewers' sign-ins that let nobody in
 * any more, because the owner's key hasn't signed them, and what the owner
 * does about it. On the owner's Home it reads them itself and leads to the
 * page; on that page it gets them. A read that fails says nothing here: the
 * page says it.
 */
import { computed, onMounted } from 'vue';
import type { Credential } from '../lib/credentials';
import { isOwnerSignIn, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ credentials?: Credential[] }>();
const load = useLoad(async () =>
  isOwnerSignIn() ? (await api.credentials(token())).credentials : []
);
onMounted(() => (props.credentials ? undefined : load.load()));
const names = computed(() =>
  (props.credentials ?? load.data.value ?? [])
    .filter((c) => c.doesNotCount === 'unverified')
    .map((c) => c.fullName)
    .join(', ')
);
</script>

<template>
  <Notice
    v-if="names"
    level="attention"
    :title="t('credentials.unverified.title')"
    data-test="sign-ins-unverified"
  >
    <p class="break-words">{{ t('credentials.unverified.text', { names }) }}</p>
    <p>{{ t('credentials.unverified.do') }}</p>
    <template v-if="!credentials" #action>
      <Button size="sm" :to="{ name: 'credentials' }">{{
        t('credentials.unverified.open')
      }}</Button>
    </template>
  </Notice>
</template>
