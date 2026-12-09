<script setup lang="ts">
/**
 * #21, lead's decision 3: v1 tills are owner-run. The till is signed in
 * with the approver token, so anyone at this screen can approve, and the
 * page says so plainly.
 * #65: a cashier's own sign-in can't approve, so they never see it.
 * #97 item 6: shown once per company on this device, with "Add a cashier"
 * (the cashiers page). "Got it" or the link: not shown again. A preference
 * of the device (lib/ownerRunSeen.ts): nothing but a flag.
 * #95 r139 (Product/UX S3 3): a named approver's till is signed in as that
 * person, not with the owner's key; the help line says whose (lead: where
 * #97 meets r139 here, r139's line whole).
 * Lead (Product/UX's #95 recheck): a named approver's lead is "Signed in as
 * <name>." (not "Anyone at this screen can approve", said again below), and
 * "Add a cashier" is the owner's (cashiers are the owner's to make).
 */
import { computed, ref, watch } from 'vue';
import { isNamedApprover, session, t } from '../../lib/session';
import { ownerRunSeen, storeOwnerRunSeen } from '../../lib/ownerRunSeen';
import { focusAfter } from '../../lib/focusHeading';
import Alert from '../ui/Alert.vue';
import Button from '../ui/Button.vue';

const named = computed(() => isNamedApprover());
const help = computed(() =>
  named.value
    ? t('till.ownerRunHelpNamed', { name: session.name })
    : t('till.ownerRunHelp')
);
const company = computed(() => session.company?.id ?? null);
const seen = ref(ownerRunSeen(company.value));
// The company is known after sign-in: read its own flag then.
watch(company, (c) => (seen.value = ownerRunSeen(c)));
function dismiss() {
  seen.value = true;
  storeOwnerRunSeen(company.value);
}
/** #97 v2 (Product/UX S4 1): "Got it" sends the focus to the scan field. */
function gotIt() {
  dismiss();
  void focusAfter('#till-scan');
}
</script>

<template>
  <Alert
    v-if="session.role !== 'cashier' && !seen"
    tone="warn"
    data-test="till-owner-run"
  >
    <strong data-test="till-owner-run-lead">{{
      named
        ? t('till.ownerRunNamed', { name: session.name })
        : t('till.ownerRun')
    }}</strong>
    {{ help }}
    <div class="mt-2 flex flex-wrap items-center gap-3">
      <router-link
        v-if="!named"
        class="link"
        :to="{ name: 'till-cashiers' }"
        data-test="till-owner-add-cashier"
        @click="dismiss"
        >{{ t('till.ownerRunAddCashier') }}</router-link
      >
      <Button
        variant="outline"
        size="sm"
        data-test="till-owner-dismiss"
        @click="gotIt"
        >{{ t('till.ownerRunDismiss') }}</Button
      >
    </div>
  </Alert>
</template>
