<script setup lang="ts">
/**
 * Issue 408: a till session approved with a sign-in that the owner's key
 * hasn't signed: why nothing posts, and what the owner does, step by step.
 * What the first step costs is read before the link that leads to it.
 */
import { WHO_HAS_ONE } from '../../lib/credentials';
import { isOwnerSignIn, t } from '../../lib/session';

defineProps<{
  /** Whose sign-in. */
  name: string;
  /** What can be discarded after that. */
  invoice: string;
}>();
</script>

<template>
  <div class="mt-1" data-test="till-held-step">
    <p>{{ t('till.held.signIn') }}</p>
    <ol class="mt-2 list-decimal space-y-2 break-words pl-5">
      <li data-test="till-held-sign-in-first">
        <strong>{{ t('till.held.signInFirst', { name }) }}</strong>
        {{ t('till.held.signInCost') }}
        <router-link
          v-if="isOwnerSignIn()"
          :to="WHO_HAS_ONE"
          class="link"
          data-test="till-held-sign-ins"
          >{{ t('credentials.unverified.open') }}</router-link
        >
      </li>
      <li data-test="till-held-sign-in-then">
        <strong>{{ t('till.held.signInThen', { invoice }) }}</strong>
        {{ t('till.held.signInNew') }}
      </li>
    </ol>
  </div>
</template>
