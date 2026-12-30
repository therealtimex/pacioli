<script setup lang="ts">
/**
 * Issue 376 (Product/UX): Settings' "This company file": the books, or a
 * copy that the owner has marked. The server has the rules and records every
 * act (agent-tools/companyCopy.ts); this shows them, in this order:
 *
 * - The file doesn't fit its place: which case it is, and the two answers,
 *   neither recommended. What can't be read is no choice, and none is shown.
 * - A copy: its name, why, by whom, and what can be done in it. Where
 *   documents are to be tried but the copy still has the keys it came with,
 *   the next step stands there: new keys, shown once, on this page. The page
 *   goes on with the new one. Then the approval rules, confirmed once.
 * - Taking the mark off lists first what is left behind. Where a copy knows the
 *   keys in use, the books get new ones in the same act, shown the same way.
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import type {
  CompanyFileView,
  NewKeys,
  PostedAsCopyView,
} from '../lib/companyCopy';
import { copyActRefusal, toDecide } from '../lib/companyCopy';
import { ownerAct } from '../lib/companies';
import { refusalWords } from '../lib/setup';
import { focusAfter } from '../lib/focusHeading';
import { num, when } from '../lib/format';
import { replaceToken, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import CompanyFileKeys from './CompanyFileKeys.vue';
import LinkedText from './LinkedText.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Dialog from './ui/Dialog.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import Textarea from './ui/Textarea.vue';

type Act = 'mark' | 'change' | 'keep' | 'books' | 'new-keys';

const emit = defineEmits<{
  /** An act was recorded: the page's log has a new line. */
  (e: 'recorded'): void;
}>();

const view = ref<CompanyFileView | null>(null);
const reading = ref(false);
const failed = ref('');
function show(v: CompanyFileView) {
  view.value = v;
  session.companyCopy = v.companyCopy;
}
async function read() {
  reading.value = true;
  failed.value = '';
  try {
    show(await api.companyFile(token()));
  } catch (err) {
    failed.value = handleError(err);
  } finally {
    reading.value = false;
  }
}
onMounted(read);

const copy = computed(() => view.value?.companyCopy ?? null);
const mark = computed(() => view.value?.mark ?? null);
const leaves = computed(() => view.value?.leaves ?? null);
const was = computed(() => view.value?.wasCopy ?? null);
const wasLine = (d: PostedAsCopyView['documents'][number]) =>
  t(
    !d.cancelled
      ? 'copy.was.posted'
      : d.posted
      ? 'copy.was.both'
      : 'copy.was.cancelled',
    { name: d.name, date: d.date }
  );
/** The latest first; the rest on request. */
const WAS_FIRST = 10;
const wasAll = ref(false);
const wasShown = computed(() =>
  (was.value?.documents ?? []).slice(0, wasAll.value ? undefined : WAS_FIRST)
);
function showWasAll() {
  wasAll.value = true;
  void focusAfter(`#was-copy-${WAS_FIRST}`);
}
const undecided = computed(() => copy.value?.undecided ?? null);
const decide = computed(() => toDecide(copy.value));
/** A copy knows the keys, and with passkeys Pacioli doesn't replace them. */
const keysByHand = computed(
  () => !!view.value?.booksNeedNewKeys && view.value.passkeys
);
/** The copy this is about: this file's mark, or the one that was here. */
const which = computed(() => ({
  id: copy.value?.id ?? copy.value?.before?.id ?? '',
  name: copy.value?.name ?? copy.value?.before?.name ?? '',
}));

/* ---- an act, asked with its reason ---- */
const asking = ref<Act | null>(null);
/** The words of the closing dialog stay until it has gone. */
const act = ref<Act>('mark');
const form = reactive({
  name: '',
  documents: 'read' as 'read' | 'try',
  reason: '',
});
const tried = ref(false);
const sending = ref(false);
const error = ref('');
const saved = ref(false);
const named = computed(() => act.value === 'mark' || act.value === 'change');

function ask(what: Act) {
  act.value = what;
  asking.value = what;
  form.name = what === 'change' ? mark.value?.name ?? '' : '';
  form.documents = what === 'change' ? mark.value?.documents ?? 'read' : 'read';
  form.reason = '';
  tried.value = false;
  error.value = '';
  saved.value = false;
}
function close() {
  if (!sending.value) asking.value = null;
}
const missing = computed(() =>
  named.value && !form.name.trim()
    ? 'name'
    : !form.reason.trim()
    ? 'reason'
    : null
);
/** Both new keys: this page's memory only, until they are put away. */
const keys = ref<NewKeys | null>(null);
const rulesNext = ref(false);

async function send() {
  tried.value = true;
  error.value = '';
  if (missing.value) {
    void focusAfter(`#company-file-${missing.value}`);
    return;
  }
  sending.value = true;
  const by = ownerAct(session.name, form.reason);
  try {
    const { approverToken, agentToken, ...now } =
      act.value === 'new-keys'
        ? await api.newCopyKeys(token(), by)
        : await api.companyFileAct(token(), act.value, {
            ...by,
            ...(named.value
              ? { name: form.name.trim(), documents: form.documents }
              : {}),
          });
    if (approverToken && agentToken) {
      keys.value = { approverToken, agentToken };
      // The key this page signed in with has ended.
      replaceToken(approverToken);
      rulesNext.value = true;
    }
    show(now);
    asking.value = null;
    saved.value = true;
    emit('recorded');
    void focusAfter('#set-file-title');
  } catch (err) {
    const why = copyActRefusal(err);
    // Through a web server: the tunnel and the page, with the server's port.
    const named = (err as { details?: unknown } | null)?.details;
    error.value = why ? refusalWords(t, why, named) : handleError(err);
  } finally {
    sending.value = false;
  }
}

function forget() {
  keys.value = null;
}
onBeforeUnmount(forget);

/** What the act does, one line each, said before it is confirmed. */
const does = computed<string[]>(() => {
  const l = leaves.value;
  switch (act.value) {
    case 'mark':
      return [
        t('copy.does.shown'),
        t('copy.does.sendsNothing'),
        t('copy.does.version'),
      ];
    case 'keep':
      return [t('copy.does.keep'), t('copy.does.sendsNothing')];
    case 'new-keys':
      return [
        t('copy.does.oldKeys'),
        t('copy.does.signIns'),
        t('copy.does.askPeople'),
        t('copy.does.once'),
      ];
    case 'books':
      return [
        t('copy.does.books'),
        ...(view.value?.booksNeedNewKeys
          ? [
              t('copy.does.booksKeys'),
              t('copy.does.signIns'),
              t('copy.does.askPeople'),
              t('copy.does.once'),
            ]
          : []),
        ...(l
          ? [
              ...(!mark.value
                ? []
                : l.posted
                ? [
                    t('copy.does.posted', {
                      count: num(l.posted),
                      date: l.lastDate ?? '',
                    }),
                  ]
                : [t('copy.does.nothingPosted')]),
              ...(l.einvoicing ? [t('copy.does.einvoicingOff')] : []),
              ...(mark.value
                ? l.einvoicing || l.onTheirWay
                  ? [t('copy.does.held', { count: num(l.onTheirWay) })]
                  : []
                : l.onTheirWay
                ? [t('copy.does.heldHere', { count: num(l.onTheirWay) })]
                : []),
            ]
          : []),
      ];
    default:
      return [];
  }
});
</script>

<template>
  <SettingsGroup
    id-base="set-file"
    :title="t('settings.group.file')"
    data-group="file"
  >
    <div class="p-4 sm:p-6 space-y-3" data-test="company-file">
      <template v-if="!view">
        <p role="status" class="text-sm">
          {{ failed || t('signin.checking') }}
        </p>
        <Button
          v-if="failed"
          variant="outline"
          size="sm"
          :loading="reading"
          data-test="company-file-again"
          @click="read"
          >{{ t('app.retry') }}</Button
        >
      </template>

      <!-- The file doesn't fit its place, or can't be told. -->
      <template v-else-if="undecided">
        <Notice
          level="attention"
          :title="t(decide ? 'copy.band.open' : 'copy.band.unsure')"
          data-test="company-file-undecided"
          :data-case="undecided"
        >
          <p>{{ t(`copy.undecided.${undecided}`, which) }}</p>
          <p>{{ t('copy.undecided.until') }}</p>
        </Notice>
        <template v-if="decide">
          <p class="text-sm">{{ t('copy.keep.notBack') }}</p>
          <Notice
            v-if="keysByHand"
            level="attention"
            data-test="company-file-keys-by-hand"
            >{{ t('copy.refused.copyKeys') }}</Notice
          >
          <div class="flex flex-wrap gap-2">
            <Button
              variant="outline"
              data-test="company-file-keep"
              @click="ask('keep')"
              >{{ t('copy.act.keep') }}</Button
            >
            <Button
              v-if="!keysByHand"
              variant="outline"
              data-test="company-file-books"
              @click="ask('books')"
              >{{ t('copy.act.books') }}</Button
            >
          </div>
        </template>
      </template>

      <!-- A copy. -->
      <template v-else-if="mark">
        <p class="break-words" data-test="company-file-marked">
          {{
            t('copy.marked', {
              name: mark.name,
              id: mark.id,
              by: mark.by,
              at: when(mark.at),
            })
          }}
        </p>
        <p class="text-sm break-words">
          {{ t('copy.marked.reason', { reason: mark.reason }) }}
        </p>
        <p class="text-sm" data-test="company-file-mode">
          {{
            t(copy?.documents === 'try' ? 'copy.mode.try' : 'copy.mode.read')
          }}
        </p>

        <CompanyFileKeys
          v-if="keys"
          :keys="keys"
          :title="t('copy.keys.title')"
          @saved="forget"
        />
        <Notice
          v-else-if="copy?.waitsFor"
          level="attention"
          :title="t('copy.waits.title')"
          data-test="company-file-waits"
          :data-for="copy.waitsFor"
        >
          <p>{{ t(`copy.waits.${copy.waitsFor}`) }}</p>
          <template v-if="copy.waitsFor === 'keys'" #action>
            <Button
              data-test="company-file-new-keys"
              @click="ask('new-keys')"
              >{{ t('copy.act.new-keys') }}</Button
            >
          </template>
        </Notice>
        <Notice
          v-if="rulesNext && !keys"
          level="note"
          data-test="company-file-rules"
        >
          {{ t('copy.rulesNext') }}
          <template #action>
            <router-link :to="{ name: 'approval-rules' }" class="link">{{
              t('rules.title')
            }}</router-link>
          </template>
        </Notice>

        <Notice
          v-if="keysByHand"
          level="attention"
          data-test="company-file-keys-by-hand"
          >{{ t('copy.refused.copyKeys') }}</Notice
        >
        <p class="text-sm text-text-muted">{{ t('copy.outside') }}</p>
        <div class="flex flex-wrap gap-2">
          <Button
            variant="outline"
            data-test="company-file-change"
            @click="ask('change')"
            >{{ t('copy.act.change') }}</Button
          >
          <Button
            v-if="copy?.waitsFor !== 'keys' && !keys && !view?.passkeys"
            variant="outline"
            data-test="company-file-new-keys"
            @click="ask('new-keys')"
            >{{ t('copy.act.new-keys') }}</Button
          >
          <Button
            v-if="!keysByHand"
            variant="outline"
            data-test="company-file-books"
            @click="ask('books')"
            >{{ t('copy.act.unmark') }}</Button
          >
        </div>
      </template>

      <!-- The books, as far as Pacioli can tell. -->
      <template v-else>
        <p data-test="company-file-is-books">{{ t('copy.books') }}</p>
        <!-- What it has from a time as a copy: for good. -->
        <div v-if="was" class="space-y-1" data-test="company-file-was-copy">
          <h3 class="font-semibold">
            {{ t('copy.was.title', { at: when(was.until) }) }}
          </h3>
          <p class="text-sm">
            {{ t('copy.was.text', { count: num(was.count) }) }}
          </p>
          <ul class="list-disc pl-5 text-sm">
            <li
              v-for="(d, i) in wasShown"
              :id="`was-copy-${i}`"
              :key="`${d.schemaName}/${d.name}`"
              tabindex="-1"
              class="break-words"
            >
              <LinkedText :text="wasLine(d)" :documents="[d]" />
            </li>
          </ul>
          <Button
            v-if="wasShown.length < was.documents.length"
            variant="outline"
            size="sm"
            data-test="company-file-was-all"
            @click="showWasAll"
            >{{
              t('copy.was.all', { count: num(was.documents.length) })
            }}</Button
          >
          <p class="text-sm">{{ t('copy.was.pages') }}</p>
        </div>
        <CompanyFileKeys
          v-if="keys"
          :keys="keys"
          :title="t('copy.keys.books')"
          @saved="forget"
        />
        <Notice
          v-if="rulesNext && !keys"
          level="note"
          data-test="company-file-rules"
        >
          {{ t('copy.rulesNext') }}
          <template #action>
            <router-link :to="{ name: 'approval-rules' }" class="link">{{
              t('rules.title')
            }}</router-link>
          </template>
        </Notice>
        <p class="text-sm">{{ t('copy.books.when') }}</p>
        <p class="text-sm text-text-muted">{{ t('copy.books.limit') }}</p>
        <Button
          variant="outline"
          data-test="company-file-mark"
          @click="ask('mark')"
          >{{ t('copy.act.mark') }}</Button
        >
      </template>
      <p :class="saved ? 'text-sm' : 'sr-only'" role="status">
        {{ saved ? t('settingsRow.saved') : '' }}
      </p>
    </div>

    <Dialog
      id="company-file-ask"
      :open="asking !== null"
      dismissal="explicit"
      role="alertdialog"
      data-test="company-file-confirm"
      @close="close"
    >
      <template #title>{{ t(`copy.confirm.${act}`) }}</template>
      <template #description>
        <ul
          v-if="does.length"
          class="list-disc pl-5 space-y-1 text-left"
          data-test="company-file-does"
        >
          <li v-for="x in does" :key="x">{{ x }}</li>
        </ul>
      </template>
      <div class="space-y-3">
        <template v-if="named">
          <div class="space-y-1" data-field="name">
            <Label for="company-file-name">{{ t('copy.form.name') }}</Label>
            <Input
              id="company-file-name"
              v-model="form.name"
              maxlength="60"
              autocomplete="off"
              :aria-invalid="tried && !form.name.trim()"
              data-test="company-file-name"
            />
            <HelpText>{{ t('copy.form.nameHelp') }}</HelpText>
            <FieldError v-if="tried && !form.name.trim()" field="name">{{
              t('copy.form.nameRequired')
            }}</FieldError>
          </div>
          <fieldset class="space-y-1" data-field="documents">
            <legend class="font-semibold">
              {{ t('copy.form.documents') }}
            </legend>
            <label class="block">
              <input
                v-model="form.documents"
                type="radio"
                name="company-file-documents"
                value="read"
                data-test="company-file-read"
              />
              {{ t('copy.mode.read') }}
            </label>
            <label v-if="!view?.passkeys" class="block">
              <input
                v-model="form.documents"
                type="radio"
                name="company-file-documents"
                value="try"
                data-test="company-file-try"
              />
              {{ t('copy.mode.try') }}
            </label>
            <HelpText data-test="company-file-try-help">{{
              t(view?.passkeys ? 'copy.waits.passkeys' : 'copy.form.tryHelp')
            }}</HelpText>
          </fieldset>
        </template>
        <div class="space-y-1" data-field="reason">
          <Label for="company-file-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="company-file-reason"
            v-model="form.reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="tried && !form.reason.trim()"
            data-test="company-file-reason"
          />
          <HelpText>{{
            t('companies.act.reasonHelp', { name: session.name })
          }}</HelpText>
          <FieldError v-if="tried && !form.reason.trim()" field="reason">{{
            t('companies.act.reasonRequired')
          }}</FieldError>
        </div>
        <Alert v-if="error" tone="error" data-test="company-file-error">{{
          error
        }}</Alert>
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="company-file-cancel"
          @click="close"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          :loading="sending"
          data-test="company-file-send"
          @click="send"
          >{{
            t(
              act === 'books' && mark && !undecided
                ? 'copy.act.unmark'
                : `copy.act.${act}`
            )
          }}</Button
        >
      </template>
    </Dialog>
  </SettingsGroup>
</template>
