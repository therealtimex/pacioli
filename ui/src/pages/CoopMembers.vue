<script setup lang="ts">
/**
 * task k113 (issue 113 C7; Product/UX PRODUCTUX-1 S2-1): a Vietnamese
 * cooperative's members, on their own page under Lists, as an
 * association's units are: one read of GET /api/view/coop-members
 * (get_members) when the page opens. The owner admits members, changes
 * their kind, records their leaving and withdraws a member's latest change
 * (POST /api/approvals/settings, recorded); anyone else reads the facts.
 * The owner also gets a link to the charter in Settings.
 */
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { ApiError } from '../lib/api';
import { isOwnerSignIn, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import type { CoopMembersView } from '../lib/views';
import CoopMembersRegister from '../components/CoopMembersRegister.vue';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';

usePageTitle(() => t('coop.members.title'));

/** Refused as not a cooperative: said in words, not as an error. */
const notCoop = ref(false);
const view = useLoad<CoopMembersView | null>(async () => {
  notCoop.value = false;
  try {
    return (
      await api.view<{ coopMembers: CoopMembersView }>(
        token(),
        'coop-members',
        {}
      )
    ).coopMembers;
  } catch (err) {
    if (
      err instanceof ApiError &&
      (err.details as { reason?: unknown } | null)?.reason ===
        'NOT_A_COOPERATIVE'
    ) {
      notCoop.value = true;
      return null;
    }
    throw err;
  }
});
onMounted(() => void view.load());
const data = computed(() => view.data.value);
const owner = computed(() => isOwnerSignIn());
</script>

<template>
  <main
    class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4"
    data-test="coop-members-page"
  >
    <h1 class="text-2xl font-semibold">{{ t('coop.members.title') }}</h1>
    <Alert tone="warn" data-test="coop-members-preview">{{
      t('coop.preview')
    }}</Alert>
    <p v-if="owner">
      <RouterLink
        :to="{ path: '/settings', query: { focus: 'coop-charter' } }"
        class="link"
        data-test="coop-members-charter-link"
        >{{ t('coop.members.charterLink') }}</RouterLink
      >
    </p>
    <Alert v-if="notCoop" tone="info" data-test="coop-members-not-coop">{{
      t('coop.members.notCoop')
    }}</Alert>
    <Alert v-else-if="view.error.value" tone="error">{{
      view.error.value
    }}</Alert>
    <Skeleton
      v-if="view.loading.value && !data && !notCoop"
      :lines="4"
      :label="t('app.loading')"
    />
    <Card v-if="data" class="p-4 sm:p-6">
      <CoopMembersRegister
        :register="data"
        :as-of="data.asOf"
        :currency="data.currency"
        :members-capital-account="data.accounts.membersCapital"
        :owner="owner"
        @saved="view.load({ keep: true })"
      />
    </Card>
  </main>
</template>
