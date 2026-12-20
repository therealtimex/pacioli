<script setup lang="ts">
/**
 * Issue 243 piece 3 (Product/UX PRODUCTUX-243): on the Balance Sheet,
 * equity the chart keeps under Liabilities or Assets with a balance on the
 * sheet's date, so the sheet counts it as debt (or a negative asset).
 * - One attention notice, one line per account: the account (its ledger),
 *   where it sits and its balance on the sheet's date; the way out said
 *   once after the list. A viewer gets the fact only (g113).
 * - Case A (an Equity group exists): the accountant's journal entry.
 *   Case B (none, India or Guatemala set up before): the owner first adds
 *   one: the button in the action slot, the owner only, a dialog naming
 *   what it adds; an approver is told the owner adds it.
 * - S3-1: an account whose balance has been moved since (0 today, or
 *   disabled) is said at note level, without the way out.
 * - On success (or NOTHING_TO_ADD from another window) the parent reloads
 *   the sheet: the notice is case A in place, focused, with a polite line.
 */
import { computed, nextTick, ref, watch } from 'vue';
import type { EquityOutside, LedgerQuery } from '../lib/statements';
import { ledgerLink } from '../lib/statements';
import { amt } from '../lib/format';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { ownerAct } from '../lib/companies';
import Notice from './ui/Notice.vue';
import Dialog from './ui/Dialog.vue';
import Button from './ui/Button.vue';
import Alert from './ui/Alert.vue';

const props = defineProps<{
  outside: EquityOutside;
  ledger?: LedgerQuery;
  back: Record<string, unknown>;
  /** The design gallery: the dialog open from the start. */
  confirmAtStart?: boolean;
}>();
const emit = defineEmits<{ (e: 'added'): void }>();

const viewer = computed(() => session.role === 'viewer');
const owner = computed(() => isOwnerSignIn());
/** Still to move: a balance today. */
const open = computed(() =>
  props.outside.accounts.filter((a) => !a.movedSince)
);
const moved = computed(() =>
  props.outside.accounts.filter((a) => a.movedSince)
);
const counting = computed(() => {
  const assets = open.value.some((a) => a.rootType === 'Asset');
  const liabilities = open.value.some((a) => a.rootType !== 'Asset');
  return t(
    assets && liabilities
      ? 'bs.equityOut.countBoth'
      : assets
      ? 'bs.equityOut.countAssets'
      : 'bs.equityOut.countDebt'
  );
});
const plan = computed(() =>
  props.outside.equityGroup ? null : props.outside.addEquityGroup ?? null
);
const under = (rootType: string) =>
  t(
    rootType === 'Asset'
      ? 'bs.equityOut.underAssets'
      : 'bs.equityOut.underLiabilities'
  );
const link = (account: string) =>
  ledgerLink(account, props.ledger, { via: 'bs', back: props.back });

const box = ref<HTMLElement | null>(null);
const confirming = ref(!!props.confirmAtStart);
const sending = ref(false);
const sendError = ref('');
const done = ref('');
async function add() {
  if (!plan.value) return;
  sending.value = true;
  sendError.value = '';
  try {
    await api.setApprovalSettings(token(), {
      addEquityGroup: true,
      ...ownerAct(session.name, t('bs.equityOut.reason')),
    });
    finish(t('bs.equityOut.added', { group: plan.value.root }));
  } catch (err) {
    const words = handleError(err);
    const reason = (err as { details?: { reason?: string } })?.details?.reason;
    if (reason === 'NOTHING_TO_ADD') finish(t('bs.equityOut.alreadyThere'));
    else sendError.value = words;
  } finally {
    sending.value = false;
  }
}
/**
 * Focus goes to the notice once the sheet read again arrives: the dialog
 * gives focus back to its opener on closing, and the reread takes that
 * button away (case A has none).
 */
const focusAfterReload = ref(false);
function finish(line: string) {
  confirming.value = false;
  done.value = line;
  focusAfterReload.value = true;
  emit('added');
}
watch(
  () => props.outside,
  () => {
    if (!focusAfterReload.value) return;
    focusAfterReload.value = false;
    void nextTick(() => box.value?.focus());
  },
  { flush: 'post' }
);
</script>

<template>
  <div
    id="equity-outside"
    ref="box"
    tabindex="-1"
    class="space-y-2 outline-none"
    data-test="bs-equity-outside"
  >
    <p
      v-if="done"
      class="sr-only"
      aria-live="polite"
      data-test="bs-equity-done"
    >
      {{ done }}
    </p>
    <Notice
      v-if="open.length"
      level="attention"
      :title="t('bs.equityOut.title', { count: String(open.length) })"
      data-test="bs-equity-open"
    >
      <ul class="list-disc pl-5">
        <li
          v-for="a in open"
          :key="a.account"
          data-test="bs-equity-account"
          :data-account="a.account"
        >
          <router-link
            v-if="link(a.account)"
            :to="link(a.account)!"
            class="link"
            >{{ a.account }}</router-link
          ><template v-else>{{ a.account }}</template> {{ under(a.rootType) }}:
          {{ amt(a.balance) }}
        </li>
      </ul>
      <p v-if="!viewer" class="mt-2" data-test="bs-equity-way">
        {{
          plan
            ? owner
              ? t('bs.equityOut.wayNoGroupOwner', { counting })
              : t('bs.equityOut.wayNoGroupApprover', { counting })
            : t('bs.equityOut.way', { counting })
        }}
      </p>
      <template v-if="plan && owner" #action>
        <Button
          variant="outline"
          data-test="bs-equity-add"
          @click="confirming = true"
          >{{ t('bs.equityOut.addButton') }}</Button
        >
      </template>
    </Notice>
    <Notice v-if="moved.length" level="note" data-test="bs-equity-moved">
      <ul class="list-disc pl-5">
        <li v-for="a in moved" :key="a.account">
          {{
            t('bs.equityOut.movedSince', {
              account: a.account,
              balance: amt(a.balance),
            })
          }}
        </li>
      </ul>
    </Notice>

    <Dialog
      id="equity-group-confirm"
      :open="confirming"
      dismissal="quick"
      data-test="bs-equity-dialog"
      @close="confirming = false"
    >
      <template #title>{{ t('bs.equityOut.dialogTitle') }}</template>
      <template #description>
        <p>{{ t('bs.equityOut.dialogWhat') }}</p>
      </template>
      <div v-if="plan" class="space-y-2">
        <div data-test="bs-equity-plan">
          <p class="font-semibold">{{ plan.root }}</p>
          <ul class="pl-4">
            <li v-for="a in plan.accounts" :key="a">{{ a }}</li>
          </ul>
        </div>
        <p>{{ t('bs.equityOut.dialogNothingMoves') }}</p>
        <p>{{ t('bs.equityOut.dialogNext') }}</p>
        <Alert
          v-if="sendError"
          tone="error"
          tabindex="-1"
          data-test="bs-equity-error"
          >{{ sendError }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="bs-equity-cancel"
          @click="confirming = false"
          >{{ t('decide.cancel') }}</Button
        >
        <Button :loading="sending" data-test="bs-equity-send" @click="add">{{
          t('bs.equityOut.addSend')
        }}</Button>
      </template>
    </Dialog>
  </div>
</template>
