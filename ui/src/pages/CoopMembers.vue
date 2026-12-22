<script setup lang="ts">
/**
 * task k113 (issue 113 C7; Product/UX PRODUCTUX-1 S2-1): a Vietnamese
 * cooperative's members, on their own page under Lists, as an
 * association's units are: one read of GET /api/view/coop-members
 * (get_members) when the page opens. The owner admits members, changes
 * their kind, records their leaving and withdraws a member's latest change
 * (POST /api/approvals/settings, recorded); anyone else reads the facts.
 * The owner also gets a link to the charter in Settings.
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title;
 * the charter for the owner, Refresh); the preview an attention first
 * under it (a preview's rule, ga4); not a cooperative a note in the list's
 * place; the read in StateBlock. The register is unchanged.
 */
import { computed, onMounted, ref } from 'vue';
import { ApiError } from '../lib/api';
import { isOwnerSignIn, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import type { CoopMembersView } from '../lib/views';
import type { MemberAgreementLine } from '../lib/incomeDistribution';
import { errorWords } from '../lib/pageState';
import CoopMembersRegister from '../components/CoopMembersRegister.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

usePageTitle(() => t('coop.members.title'));

/** Refused as not a cooperative: said in words, not as an error. */
const notCoop = ref(false);
/** Issue 265: recorded on the Income distribution page, shown here too. */
const agreements = ref<MemberAgreementLine[]>([]);
const view = useLoad<CoopMembersView | null>(async () => {
  notCoop.value = false;
  try {
    const read = await api.view<{
      coopMembers: CoopMembersView;
      agreements?: MemberAgreementLine[];
    }>(token(), 'coop-members', {});
    agreements.value = read.agreements ?? [];
    return read.coopMembers;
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
/** StateBlock's state: a failure, still loading, or the register. */
const block = computed(() => {
  if (view.error.value) return 'error';
  return data.value ? 'ready' : 'loading';
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="coop-members-page">
    <PageHeader :title="t('coop.members.title')">
      <template #actions>
        <Button
          v-if="owner"
          variant="outline"
          :to="{ path: '/settings', query: { focus: 'coop-charter' } }"
          data-test="coop-members-charter-link"
          >{{ t('coop.members.charterLink') }}</Button
        >
        <Button
          variant="ghost"
          :aria-busy="view.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="view.load({ keep: true })"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <Notice level="attention" data-test="coop-members-preview">{{
      t('coop.preview')
    }}</Notice>
    <Notice v-if="notCoop" level="note" data-test="coop-members-not-coop">{{
      t('coop.members.notCoop')
    }}</Notice>
    <StateBlock
      v-else
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      @retry="view.load"
    >
      <Card v-if="data" class="p-4 sm:p-6">
        <CoopMembersRegister
          :register="data"
          :agreements="agreements"
          :as-of="data.asOf"
          :currency="data.currency"
          :members-capital-account="data.accounts.membersCapital"
          :owner="owner"
          @saved="view.load({ keep: true })"
        />
      </Card>
    </StateBlock>
  </main>
</template>
