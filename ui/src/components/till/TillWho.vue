<script setup lang="ts">
/**
 * Issue 414: on a tablet that several cashiers use, whose till this is now,
 * and Sign out in sight: the next one signs in as themselves. The page and all
 * it holds go with the sign-in; the sales stay in the cashier's session.
 */
import { useRouter } from 'vue-router';
import { leave } from '../../lib/leave';
import { session, t } from '../../lib/session';
import Button from '../ui/Button.vue';

const router = useRouter();
function out() {
  leave(t('till.who.out', { name: session.name }));
  void router.push({ name: 'signin' });
}
</script>

<template>
  <div
    class="
      flex flex-wrap
      items-center
      justify-between
      gap-2
      rounded-md
      border border-border
      px-4
      py-2
    "
    data-test="till-who"
  >
    <p class="min-w-0 break-words">
      <span v-if="session.company" class="block text-sm text-text-muted">{{
        session.company.name
      }}</span>
      <span class="font-medium">{{
        t('till.who.is', { name: session.name })
      }}</span>
    </p>
    <Button
      size="sm"
      variant="outline"
      :aria-label="t('till.who.signOutOf', { name: session.name })"
      data-test="till-sign-out"
      @click="out"
      >{{ t('app.signOut') }}</Button
    >
  </div>
</template>
