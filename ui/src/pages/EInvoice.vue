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
import { useBackLink } from '../lib/backLink';
import Alert from '../components/ui/Alert.vue';
import { errorWords, recordState, retryThenFocus } from '../lib/pageState';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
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
/** Task ga1 (G3 area 1): the Document template's header and states. */
const { back, backClick } = useBackLink(() => ({
  to: { name: 'einvoices' },
  label: t('einv.back'),
}));
const state = computed(() =>
  one.value
    ? on.value
      ? 'ready'
      : 'empty'
    : recordState(false, view.error.value)
);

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
  <main
    class="p-3 sm:p-6 space-y-4"
    data-test="einvoice"
    @click.capture="backClick"
  >
    <PageHeader :back="back">
      <template #title
        >{{ t('einv.heading') }}{{ ' '
        }}<span class="id whitespace-nowrap">{{ invoice }}</span></template
      >
    </PageHeader>
    <!-- A read after a retry that failed: the e-invoice stays shown. -->
    <Alert v-if="view.error.value && one" tone="error">{{
      errorWords(view.error.value)
    }}</Alert>
    <StateBlock
      :state="state"
      :rows="4"
      :error="errorWords(view.error.value)"
      @retry="retryThenFocus(view.load, () => Boolean(one))"
    >
      <template #empty
        ><span v-if="one" data-test="einvoices-off">{{ t('einv.off') }}</span
        ><span v-else data-test="not-found">{{
          t('page.notFound')
        }}</span></template
      >
      <EInvoiceDetail
        v-if="one"
        :entry="one"
        :can-retry="isOwnerSignIn()"
        :owner-name="session.name"
        :retrying="retrying"
        :retry-error="retryError"
        :retried-state="retriedState"
        @retry="retry"
      />
    </StateBlock>
  </main>
</template>
