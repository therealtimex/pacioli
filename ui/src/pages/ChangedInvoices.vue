<script setup lang="ts">
/**
 * Issue 384: the posted invoices whose lines a version up to 0.4.57 changed
 * after they had posted (GET /api/view/changed-invoices), and the owner's one
 * action for all or some of them: put the lines back to what was approved
 * (POST /api/approvals/put-lines-back). Each stands or fails by itself, and
 * the answer names those that weren't put back. Reached from Home, Month end
 * and the invoice; not in the menu, since most companies have none.
 *
 * Before the click it names the months whose VAT list changes with it.
 */
import { computed, onMounted, ref } from 'vue';
import type { ChangedInvoicesView } from '../../../agent-tools/viewTypes';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Textarea from '../components/ui/Textarea.vue';
import { changedLineWords, monthsOf } from '../lib/changedInvoices';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { day, num } from '../lib/format';
import { useListPage } from '../lib/listPage';
import { PAGE_SIZE } from '../lib/paging';
import { errorWords } from '../lib/pageState';
import { waitingChangeOf } from '../lib/passkeyWords';
import type { WaitingChange } from '../lib/passkeyWords';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';

type Row = ChangedInvoicesView['invoices'][number];
usePageTitle(() => t('changedInvoices.title'));
const owner = computed(() => isOwnerSignIn());
const view = useLoad(
  async () =>
    (
      await api.view<{ changedInvoices: ChangedInvoicesView }>(
        token(),
        'changed-invoices'
      )
    ).changedInvoices
);
onMounted(() => void view.load());

const rows = computed(() => view.data.value?.invoices ?? []);
// Product/UX: first those that the owner can put back, with the one action,
// then those that can only be read; the newest first in each.
const can = computed(() => rows.value.filter((r) => r.canPutBack));
const rest = computed(() => rows.value.filter((r) => !r.canPutBack));
const { page, shown, total } = useListPage(() => can.value, '#changed-list');
const restAll = ref(false);
const restShown = computed(() =>
  restAll.value ? rest.value : rest.value.slice(0, PAGE_SIZE)
);
/** The button goes, so the first invoice it brings takes the focus. */
function showRest() {
  restAll.value = true;
  void focusAfter(`#changed-rest > li:nth-child(${PAGE_SIZE + 1}) a`);
}
const groups = computed(() =>
  [
    { id: 'can', title: t('changedInvoices.can'), rows: shown.value },
    { id: 'rest', title: t('changedInvoices.rest'), rows: restShown.value },
  ].filter((g) => g.rows.length)
);
const key = (r: { schemaName: string; name: string }) =>
  `${r.schemaName}/${r.name}`;
/** All are chosen until one is left out. */
const leftOut = ref(new Set<string>());
const chosen = computed(() =>
  can.value.filter((r) => !leftOut.value.has(key(r)))
);
function choose(r: Row, on: boolean) {
  const next = new Set(leftOut.value);
  if (on) next.delete(key(r));
  else next.add(key(r));
  leftOut.value = next;
}
const months = computed(() => monthsOf(chosen.value));

const reason = ref('');
const missing = ref(false);
const sending = ref(false);
const error = ref('');
type NotDone = { schemaName: string; name: string; why: string };
const done = ref<{ count: number; not: NotDone[] } | null>(null);
/** Many go in parts, so that no request takes long. */
const PART = 100;
/** Issue 360: with passkeys each part waits by itself, and none is an error. */
function waitWords(waits: WaitingChange[]): string {
  const change = waits.map((w) => w.change).join(', ');
  const address = waits[0].confirmOn;
  if (!address) return t('passkey.waitsNoAddress', { change });
  return waits.length === 1
    ? t('passkey.waits', { change, address })
    : t('passkey.waitSeveral', { count: String(waits.length), address });
}

async function send() {
  missing.value = !reason.value.trim();
  if (missing.value) return void focusAfter('#changed-reason');
  sending.value = true;
  error.value = '';
  const out = { count: 0, not: [] as NotDone[] };
  const waits: WaitingChange[] = [];
  const all = chosen.value.map(({ schemaName, name }) => ({
    schemaName,
    name,
  }));
  try {
    for (let i = 0; i < all.length; i += PART) {
      const { invoices } = await api
        .putLinesBack(token(), {
          invoices: all.slice(i, i + PART),
          ...ownerAct(session.name, reason.value),
        })
        .catch((err: unknown) => {
          const waiting = waitingChangeOf(err);
          if (!waiting) throw err;
          waits.push(waiting);
          return { invoices: [] };
        });
      for (const { schemaName, name, why } of invoices)
        if (why) out.not.push({ schemaName, name, why });
        else out.count++;
    }
    reason.value = '';
  } catch (err) {
    error.value = handleError(err);
  } finally {
    sending.value = false;
  }
  if (waits.length)
    error.value = [waitWords(waits), error.value].filter(Boolean).join(' ');
  if (out.count || out.not.length) {
    done.value = out;
    leftOut.value = new Set();
    await view.load({ keep: true });
    await focusAfter('#changed-done');
  } else await focusAfter('#changed-error');
}
</script>

<template>
  <main class="space-y-4 p-3 sm:p-6" data-test="changed-invoices">
    <PageHeader :title="t('changedInvoices.title')">
      <template #intro>{{ t('changedInvoices.intro') }}</template>
    </PageHeader>
    <Notice
      v-if="done"
      id="changed-done"
      tabindex="-1"
      :level="done.not.length ? 'attention' : 'note'"
      :title="t('changedInvoices.done', { count: num(done.count) })"
      data-test="changed-done"
    >
      <template v-if="done.not.length">
        <p>{{ t('changedInvoices.notDone') }}</p>
        <ul class="mt-1 list-disc space-y-1 pl-5">
          <li v-for="n in done.not" :key="key(n)">
            {{ n.name }}: {{ t(`changedInvoices.why.${n.why}`) }}
          </li>
        </ul>
      </template>
      <p v-if="done.count" class="mt-1">{{ t('changedInvoices.after') }}</p>
    </Notice>
    <Notice
      v-if="error"
      id="changed-error"
      tabindex="-1"
      level="stop"
      data-test="changed-error"
      >{{ error }}</Notice
    >
    <StateBlock
      :state="
        view.error.value
          ? 'error'
          : !view.data.value
          ? 'loading'
          : rows.length
          ? 'ready'
          : 'empty'
      "
      :rows="3"
      :error="errorWords(view.error.value)"
      @retry="view.load"
    >
      <template #empty
        ><span data-test="changed-none">{{
          t('changedInvoices.none')
        }}</span></template
      >
      <div class="space-y-6">
        <p v-if="can.length && rest.length" data-test="changed-counts">
          {{
            t('changedInvoices.counts', {
              can: num(can.length),
              rest: num(rest.length),
            })
          }}
        </p>
        <section
          v-for="g in groups"
          :key="g.id"
          class="space-y-4"
          :aria-labelledby="`changed-${g.id}-title`"
          :data-test="`changed-group-${g.id}`"
        >
          <h2 :id="`changed-${g.id}-title`" class="font-semibold text-lg">
            {{ g.title }}
          </h2>
          <ul
            :id="g.id === 'can' ? 'changed-list' : 'changed-rest'"
            class="space-y-3"
          >
            <li v-for="r in g.rows" :key="key(r)">
              <Card class="space-y-2 p-4" data-test="changed-invoice">
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <input
                    v-if="owner && r.canPutBack"
                    type="checkbox"
                    :checked="!leftOut.has(key(r))"
                    :disabled="sending"
                    :aria-label="
                      t('changedInvoices.choose', { invoice: r.name })
                    "
                    data-test="changed-choose"
                    @change="
                  choose(r, ($event.target as HTMLInputElement).checked)
                "
                  />
                  <router-link
                    :to="{
                      name: 'document',
                      params: { schemaName: r.schemaName, name: r.name },
                    }"
                    class="link font-medium"
                    >{{ r.name }}</router-link
                  >
                  <span>{{ r.party }}</span>
                  <span class="text-text-muted">{{ day(r.date) }}</span>
                  <Badge v-if="!r.canPutBack" variant="outline">{{
                    r.why === 'tillOpen'
                      ? t('changedInvoices.notYet')
                      : t('changedInvoices.cant')
                  }}</Badge>
                </div>
                <ul class="space-y-1 text-sm">
                  <li
                    v-for="(l, k) in r.lines"
                    :key="k"
                    class="break-words"
                    data-test="changed-line"
                  >
                    {{ changedLineWords(l, t) }}
                  </li>
                </ul>
                <p v-if="r.why" class="text-sm">
                  {{ t(`changedInvoices.why.${r.why}`) }}
                </p>
                <p
                  v-if="r.why && r.why !== 'tillOpen' && r.vatMonth"
                  class="text-sm"
                  data-test="changed-vat-wrong"
                >
                  {{
                    t('changedInvoices.vatWrong', { month: monthsOf([r])[0] })
                  }}
                </p>
                <p
                  v-if="r.notes.length"
                  class="text-sm"
                  data-test="changed-notes"
                >
                  {{
                    t('changedInvoices.notes', { returns: r.notes.join(', ') })
                  }}
                </p>
              </Card>
            </li>
          </ul>
          <Pager v-if="g.id === 'can'" :page="page" :total="total" />
          <Button
            v-else-if="g.rows.length < rest.length"
            variant="outline"
            data-test="changed-rest-all"
            @click="showRest"
            >{{
              t('changedInvoices.showAll', { count: num(rest.length) })
            }}</Button
          >
          <Card
            v-if="g.id === 'can' && owner"
            class="space-y-3 p-4"
            data-test="changed-send-card"
          >
            <p>{{ t('changedInvoices.what') }}</p>
            <Notice
              v-if="months.length"
              level="attention"
              :title="t('changedInvoices.vat', { months: months.join(', ') })"
              data-test="changed-vat"
              >{{ t('changedInvoices.vatFiled') }}</Notice
            >
            <div class="space-y-1">
              <Label for="changed-reason">{{
                t('changedInvoices.reason')
              }}</Label>
              <Textarea
                id="changed-reason"
                v-model="reason"
                maxlength="2000"
                rows="2"
                :aria-invalid="missing ? 'true' : undefined"
                data-test="changed-reason"
              />
              <FieldError v-if="missing" field="changed-reason">{{
                t('changedInvoices.needReason')
              }}</FieldError>
            </div>
            <Button
              :loading="sending"
              :disabled="!chosen.length"
              data-test="changed-send"
              @click="send"
              >{{
                t('changedInvoices.send', { count: num(chosen.length) })
              }}</Button
            >
          </Card>
          <p v-else-if="g.id === 'can'" class="text-sm">
            {{ t('changedInvoices.ownerOnly') }}
          </p>
        </section>
      </div>
    </StateBlock>
  </main>
</template>
