<script setup lang="ts">
/**
 * Issue 253, step 3: the money received or paid on one posted invoice, opened
 * from the invoice's page. Saving drafts it (POST /api/ui/drafts/payment) and
 * goes to the draft, where its approval is asked for. When the invoice changed
 * meanwhile, nothing is saved, and the entries stay.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { PayHereView } from '../../../agent-tools/viewTypes';
import PaymentForm from '../components/PaymentForm.vue';
import Alert from '../components/ui/Alert.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import { ApiError } from '../lib/api';
import { saveKey, serverIssues } from '../lib/draftForm';
import type { FormIssue } from '../lib/draftForm';
import { decimalsFor, today } from '../lib/format';
import { errorWords, recordState } from '../lib/pageState';
import type { PaymentForm as Form } from '../lib/paymentForm';
import { cameSince, paymentBody } from '../lib/paymentForm';
import { session, t } from '../lib/session';
import { settlementsOf } from '../lib/settlements';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import type { DocumentViewPayload } from '../lib/views';

const props = defineProps<{ schemaName: string; name: string }>();
const router = useRouter();
const doc = useLoad(
  () =>
    api.view<DocumentViewPayload>(
      token(),
      `document/${encodeURIComponent(props.schemaName)}/${encodeURIComponent(
        props.name
      )}`
    ),
  () => `${props.schemaName}/${props.name}`,
  // Its answer fills in a form: never read again under the person's hands.
  { stays: true }
);
onMounted(doc.load);
const d = computed(() => doc.data.value?.document ?? null);
const pay = computed(() => (d.value?.payHere ?? null) as PayHereView | null);
const block = computed(() => recordState(Boolean(d.value), doc.error.value));
const currency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? ''
);
const waiting = computed(
  () => settlementsOf(d.value, currency.value || null)?.waiting ?? []
);
const settings = computed(() => ({
  enablePartialPayment: Boolean(
    session.companyView?.settings?.enablePartialPayment
  ),
  writeOffAccount: session.companyView?.settings?.writeOffAccount ?? null,
  lockDate: session.companyView?.lockDate ?? null,
}));
const title = computed(() =>
  t(
    props.schemaName === 'SalesInvoice'
      ? 'payForm.in.title'
      : 'payForm.out.title'
  )
);
const invoicePage = computed(() => ({
  name: 'document',
  params: { schemaName: props.schemaName, name: props.name },
}));

const formEl = ref<InstanceType<typeof PaymentForm> | null>(null);
const saving = ref(false);
const refused = ref<FormIssue[]>([]);
const openBefore = ref<string | null>(null);
/** Something came to wait while the form was filled in: not saved yet. */
const isNewWaiting = ref(false);
const shownNow = () => ({
  open: pay.value?.open ?? null,
  waiting: waiting.value.map((w) => w.name),
});

// The address can go from one invoice to another: a new form then, never the
// entries for one under the name of the other.
watch(
  () => [props.schemaName, props.name],
  () => {
    refused.value = [];
    openBefore.value = null;
    isNewWaiting.value = false;
    void doc.load();
  }
);

async function save(form: Form) {
  if (!pay.value) return;
  const { open } = pay.value;
  const { schemaName, name } = props;
  saving.value = true;
  refused.value = [];
  openBefore.value = null;
  isNewWaiting.value = false;
  try {
    // An agent can have drafted this very payment since: look before saving.
    // `open` stays what the person saw, and the server compares it.
    const was = shownNow();
    await doc.load({ keep: true });
    if (props.name !== name || props.schemaName !== schemaName) return;
    const came = pay.value && cameSince(was, shownNow());
    if (came) {
      isNewWaiting.value = true;
      openBefore.value = came.openBefore;
      if (came.openBefore) formEl.value?.askRestAgain();
      await nextTick();
      document.getElementById('pay-waiting')?.focus();
      return;
    }
    const out = await api.createDraft(
      token(),
      'payment',
      paymentBody(
        form,
        { schemaName, name, open },
        session.companyView?.paymentMethods ?? [],
        decimalsFor(currency.value),
        session.name,
        saveKey(Date.now(), Math.random, 'pay')
      )
    );
    const { payment } = out.draft as { payment: { name: string } };
    await router.replace({
      name: 'document',
      params: { schemaName: 'Payment', name: payment.name },
    });
  } catch (err) {
    const issues =
      err instanceof ApiError
        ? serverIssues(err.details, [], 'lines', err.message)
        : [];
    if (issues.some((i) => i.field === 'invoice')) {
      // Paid, cancelled or changed meanwhile: as it is now.
      await doc.load({ keep: true });
      if (pay.value && pay.value.open !== open) {
        openBefore.value = open;
        formEl.value?.askRestAgain();
        await nextTick();
        document.getElementById('pay-changed')?.focus();
      } else refused.value = issues;
    } else if (issues.length) refused.value = issues;
    else {
      const message = handleError(err);
      if (message) refused.value = [{ field: 'form', message }];
    }
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="new-payment">
    <PageHeader
      :title="title"
      :intro="t('payForm.intro')"
      :back="{ to: router.resolve(invoicePage).fullPath, label: name }"
    />
    <StateBlock
      :state="block"
      :rows="6"
      :error="errorWords(doc.error.value)"
      @retry="doc.load()"
    >
      <template #empty>{{ t('page.notFound') }}</template>
      <PaymentForm
        v-if="d && pay"
        ref="formEl"
        :invoice="{ schemaName, name, party: String(d.party ?? '') }"
        :open="pay.open"
        :currency="currency"
        :accounts="pay.accounts"
        :methods="session.companyView?.paymentMethods ?? []"
        :settings="settings"
        :today="today()"
        :waiting="waiting"
        :came-since="isNewWaiting"
        :saving="saving"
        :refused="refused"
        :open-before="openBefore"
        @save="save"
      />
      <Alert v-else-if="d" tone="info" data-test="pay-not-here">
        <p>
          {{ t(refused.length ? 'payForm.gone' : 'payForm.notHere') }}
          <router-link :to="invoicePage" class="link">{{
            t('payForm.toInvoice')
          }}</router-link>
        </p>
      </Alert>
    </StateBlock>
  </main>
</template>
