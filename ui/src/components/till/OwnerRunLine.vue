<script setup lang="ts">
/**
 * #21, lead's decision 3: v1 tills are owner-run. The till is signed in
 * with the approver token, so anyone at this screen can approve, and the
 * page says so plainly, on every till page.
 * #65: a cashier's own sign-in can't approve, so they never see it.
 */
import { session, t } from '../../lib/session';
import Alert from '../ui/Alert.vue';
</script>

<template>
  <Alert
    v-if="session.role !== 'cashier'"
    tone="warn"
    data-test="till-owner-run"
  >
    <strong>{{ t('till.ownerRun') }}</strong>
    {{ t('till.ownerRunHelp') }}
  </Alert>
</template>
