<script setup lang="ts">
/**
 * Issue 414: on Home, for the owner who signed in with the approver key and
 * has no password yet: the way to make it. Gone once there is one. A read
 * that fails says nothing here: the Sign-ins page says it.
 */
import { onMounted } from 'vue';
import { isPrivate } from '../lib/ownerAccount';
import { isOwnerSignIn, isPasswordSignIn, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const load = useLoad(async () =>
  isOwnerSignIn() && !isPasswordSignIn() && isPrivate()
    ? await api.ownerAccount(token())
    : null
);
onMounted(load.load);
</script>

<template>
  <Notice
    v-if="load.data.value && !load.data.value.exists && !load.data.value.isCopy"
    level="note"
    data-test="home-make-password"
  >
    {{ t('ownerAccount.home') }}
    <template #action>
      <Button
        size="sm"
        :to="{ name: 'credentials', query: { focus: 'password' } }"
        data-test="home-make-password-open"
        >{{ t('ownerAccount.make') }}</Button
      >
    </template>
  </Notice>
</template>
