<script setup lang="ts">
/**
 * #65 P2: a name at the till set by a cashier's own sign-in (the session's
 * `cashierLogin` or `closedByLogin`), apart from a name the approver typed.
 * Shown to the approver; a cashier sees only their own sessions.
 */
import { session, t } from '../../lib/session';
import Badge from '../ui/Badge.vue';

defineProps<{ login?: string | null }>();
</script>

<template>
  <Badge
    v-if="login && session.role === 'approver'"
    variant="outline"
    size="compact"
    class="ml-1"
    :title="login"
    data-test="cashier-mark"
    :data-login="login"
    >{{ t('till.signInMark') }}</Badge
  >
</template>
