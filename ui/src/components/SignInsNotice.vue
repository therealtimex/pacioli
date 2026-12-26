<script setup lang="ts">
/**
 * Issue 365: the named approvers' and viewers' sign-ins that let nobody in
 * any more, because the owner's key hasn't signed them, and what the owner
 * does about it. On the owner's Home (under "Needs you") it leads to the
 * people on the Sign-ins page; on that page their rows have the buttons.
 */
import { computed } from 'vue';
import { unverifiedOf, WHO_HAS_ONE } from '../lib/credentials';
import type { Credential } from '../lib/credentials';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ credentials: Credential[]; home?: boolean }>();
const names = computed(() =>
  unverifiedOf(props.credentials)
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
    <template v-if="home" #action>
      <Button size="sm" :to="WHO_HAS_ONE" data-test="sign-ins-open">{{
        t('credentials.unverified.open')
      }}</Button>
    </template>
  </Notice>
</template>
