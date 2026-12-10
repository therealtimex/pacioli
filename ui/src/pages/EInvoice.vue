<script setup lang="ts">
/**
 * issue 114 (task 114p, round 4): one sales invoice's e-invoice, from
 * `GET /api/view/einvoices?invoice=`, which says whether the invoice is
 * cancelled in the books (`invoiceCancelled`, tools r138; ui r146 reads it
 * there, in place of the invoice's own view). The owner's sign-in may retry
 * a refused or unknown one (`POST /api/einvoices/:invoice/retry`, with a
 * reason, recorded); a named approver and a viewer read it only.
 *
 * ui r146 (Product/UX 114p v2 S3-1): after a retry the page reads again
 * while the e-invoice is queued or being sent (RETRY_REREADS_MS), then
 * stops and says to reload. Verifier 114p v2 S3: a read after the retry
 * that fails says "queued", not the state read before it.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { isOwnerSignIn, session, t } from '../lib/session';
import { ownerAct } from '../lib/companies';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import {
  RETRY_REREADS_MS,
  stillGoing,
  type EInvoiceOne,
} from '../lib/einvoices';
import Alert from '../components/ui/Alert.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import EInvoiceDetail from '../components/EInvoiceDetail.vue';

const props = defineProps<{ invoice: string }>();

const view = useLoad<EInvoiceOne>(
  async () =>
    (
      await api.view<{ einvoices: EInvoiceOne }>(token(), 'einvoices', {
        invoice: props.invoice,
      })
    ).einvoices
);
const one = computed(() => view.data.value ?? null);
const on = computed(() => one.value?.einvoicing.on === true);
usePageTitle(() => `${t('einv.title')} ${props.invoice}`);

const retrying = ref(false);
const retryError = ref('');
/** v2 (Product/UX S3 3): after a retry, the state read back. */
const retriedState = ref<string | null>(null);

/** The reads after a retry, while it's queued or being sent. */
let timers: ReturnType<typeof setTimeout>[] = [];
function stopRereads() {
  for (const x of timers) clearTimeout(x);
  timers = [];
}
/** The state read back, or "queued" when the read failed. */
const readBack = () =>
  view.error.value ? 'queued' : one.value?.state ?? 'queued';
function rereads() {
  stopRereads();
  const last = RETRY_REREADS_MS.length - 1;
  RETRY_REREADS_MS.forEach((ms, i) => {
    timers.push(
      setTimeout(async () => {
        if (!stillGoing(retriedState.value)) return;
        await view.load({ keep: true });
        const now = readBack();
        retriedState.value = i === last && stillGoing(now) ? 'still' : now;
        if (!stillGoing(retriedState.value)) stopRereads();
      }, ms)
    );
  });
}

async function retry(reason: string) {
  retrying.value = true;
  retryError.value = '';
  retriedState.value = null;
  stopRereads();
  try {
    await api.retryEInvoice(
      token(),
      props.invoice,
      ownerAct(session.name, reason)
    );
    await view.load({ keep: true });
    retriedState.value = readBack();
    if (stillGoing(retriedState.value)) rereads();
  } catch (err) {
    retryError.value = handleError(err);
  } finally {
    retrying.value = false;
  }
}

onMounted(view.load);
onBeforeUnmount(stopRereads);
watch(
  () => props.invoice,
  () => {
    stopRereads();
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
      :cancelled="one.invoiceCancelled === true"
      :can-retry="isOwnerSignIn()"
      :owner-name="session.name"
      :retrying="retrying"
      :retry-error="retryError"
      :retried-state="retriedState"
      @retry="retry"
    />
  </main>
</template>
