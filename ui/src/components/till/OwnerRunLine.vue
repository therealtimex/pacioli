<script setup lang="ts">
/**
 * #21, lead's decision 3: v1 tills are owner-run. The till is signed in
 * with the approver token, so anyone at this screen can approve, and the
 * page says so plainly, on every till page.
 */
import { t } from '../../lib/session';
import Alert from '../ui/Alert.vue';
</script>

<template>
  <Alert tone="warn" data-test="till-owner-run">
    <strong>{{ t('till.ownerRun') }}</strong>
    {{ t('till.ownerRunHelp') }}
  </Alert>
</template>
