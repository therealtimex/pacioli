<script setup lang="ts">
/**
 * issue 114 (task 114p, round 4): one sales invoice's e-invoice, from
 * `GET /api/view/einvoices?invoice=` and the invoice's own view (which
 * says whether it's cancelled in the books: the e-invoice view doesn't).
 * The owner's sign-in may retry a refused or unknown one
 * (`POST /api/einvoices/:invoice/retry`, with a reason, recorded); a named
 * approver and a viewer read it only.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { isOwnerSignIn, session, t } from '../lib/session';
import { ownerAct } from '../lib/companies';
import { documentState, type DocumentViewPayload } from '../lib/views';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import type { EInvoiceOne } from '../lib/einvoices';
import Alert from '../components/ui/Alert.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import EInvoiceDetail from '../components/EInvoiceDetail.vue';

const props = defineProps<{ invoice: string }>();

interface Answer {
  one: EInvoiceOne;
  cancelled: boolean;
}
const view = useLoad<Answer>(async () => {
  const [out, doc] = await Promise.all([
    api.view<{ einvoices: EInvoiceOne }>(token(), 'einvoices', {
      invoice: props.invoice,
    }),
    api
      .view<DocumentViewPayload>(
        token(),
        `document/SalesInvoice/${encodeURIComponent(props.invoice)}`
      )
      .catch(() => null),
  ]);
  const status = doc?.document?.status;
  return {
    one: out.einvoices,
    cancelled:
      typeof status === 'string' && documentState(status) === 'cancelled',
  };
});
const one = computed(() => view.data.value?.one ?? null);
const on = computed(() => one.value?.einvoicing.on === true);
usePageTitle(() => `${t('einv.title')} ${props.invoice}`);

const retrying = ref(false);
const retryError = ref('');
/** v2 (Product/UX S3 3): after a retry, the state read back. */
const retriedState = ref<string | null>(null);
async function retry(reason: string) {
  retrying.value = true;
  retryError.value = '';
  retriedState.value = null;
  try {
    await api.retryEInvoice(
      token(),
      props.invoice,
      ownerAct(session.name, reason)
    );
    await view.load({ keep: true });
    retriedState.value = one.value?.state ?? 'queued';
  } catch (err) {
    retryError.value = handleError(err);
  } finally {
    retrying.value = false;
  }
}

onMounted(view.load);
watch(
  () => props.invoice,
  () => {
    retriedState.value = null;
    retryError.value = '';
    void view.load();
  }
);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="einvoice">
    <nav>
      <router-link
        :to="{ name: 'einvoices' }"
        class="link"
        data-test="einvoice-back"
        >{{ t('einv.back') }}</router-link
      >
    </nav>
    <h1 class="text-2xl font-semibold break-words">
      {{ t('einv.heading') }}
      <span class="whitespace-nowrap">{{ invoice }}</span>
    </h1>
    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Skeleton
      v-if="view.loading.value && !one"
      :label="t('app.loading')"
      :lines="4"
    />
    <p v-if="one && !on" data-test="einvoices-off">{{ t('einv.off') }}</p>
    <EInvoiceDetail
      v-if="one && on"
      :entry="one"
      :cancelled="view.data.value?.cancelled ?? false"
      :can-retry="isOwnerSignIn()"
      :owner-name="session.name"
      :retrying="retrying"
      :retry-error="retryError"
      :retried-state="retriedState"
      @retry="retry"
    />
  </main>
</template>
