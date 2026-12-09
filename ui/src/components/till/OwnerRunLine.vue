<script setup lang="ts">
/**
 * #21, lead's decision 3: v1 tills are owner-run. The till is signed in
 * with the approver token, so anyone at this screen can approve, and the
 * page says so plainly, on every till page.
 * #65: a cashier's own sign-in can't approve, so they never see it.
 * #95 r139 (Product/UX S3 3): a named approver's till is signed in as that
 * person, not with the owner's key; the line says whose.
 */
import { computed } from 'vue';
import { isNamedApprover, session, t } from '../../lib/session';

const help = computed(() =>
  isNamedApprover()
    ? t('till.ownerRunHelpNamed', { name: session.name })
    : t('till.ownerRunHelp')
);
import Alert from '../ui/Alert.vue';
</script>

<template>
  <Alert
    v-if="session.role !== 'cashier'"
    tone="warn"
    data-test="till-owner-run"
  >
    <strong>{{ t('till.ownerRun') }}</strong>
    {{ help }}
  </Alert>
</template>
