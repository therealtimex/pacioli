<script setup lang="ts">
/**
 * Issue 361: what the last check found that Pacioli didn't write, and the
 * owner's acts on the record of documents and ledger rows (GET and POST
 * /api/books-check). In this order: the result, with what it doesn't show
 * beside it; accounts, settings and the like, then the documents; what to do; the acts; what isn't noticed at all.
 *
 * - That the company file may not be the one Pacioli wrote last has steps of
 *   its own, and accepting comes last there: until then Home and the returns
 *   say that figures may be missing.
 * - A record from before v0.4.70 has no documents: the page offers them, once.
 *   It isn't done with the update, as older versions then refuse the file.
 * - "Not finished" and "not known" are never said as "nothing found".
 * - Accepting names every document again, puts nothing back, and is refused
 *   when something else was found meanwhile: then the new list stands here.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  dateWords,
  elseOf,
  endWords,
  foundWords,
  isOnlyEnd,
  onlyEndWords,
  mayDiffer,
  nameWords,
  RECORD_REFUSALS,
  reasonOf,
  resultOf,
  whatWords,
  type BooksCheckPage,
  type RecordAct,
} from '../lib/booksCheck';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { num, when } from '../lib/format';
import { errorWords } from '../lib/pageState';
import { waitingChangeOf } from '../lib/passkeyWords';
import { session, t, tn } from '../lib/session';
import { sizeParts } from '../lib/sources';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import BasicsChanged from './BasicsChanged.vue';
import BooksChangedList from './BooksChangedList.vue';
import Alert from './ui/Alert.vue';
import Badge from './ui/Badge.vue';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';
import Dialog from './ui/Dialog.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import StateBlock from './ui/StateBlock.vue';
import Textarea from './ui/Textarea.vue';

const OLDER_STEPS = [1, 2, 3, 4, 5, 6, 7, 8];
const LIMITS = 'folder computer writes knows agent'.split(' ');
/** Of the names in the question before accepting. */
const NAMED = 20;

const page = useLoad(async () => (await api.booksCheck(token())).booksCheck);
const view = page.data;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Asks again while a check runs. */
async function read() {
  clearTimeout(timer);
  await page.load({ keep: !!view.value });
  if (view.value?.running) timer = setTimeout(() => void read(), 2000);
}
onMounted(read);
onBeforeUnmount(() => clearTimeout(timer));

const result = computed(() => (view.value ? resultOf(view.value) : null));
const isOpen = computed(
  () => !!view.value && (view.value.count > 0 || view.value.other.length > 0)
);
const onlyEnd = computed(() => !!view.value && isOnlyEnd(view.value));
/** Those that an older file may explain, and that aren't settled by now. */
const older = computed(() =>
  (view.value?.end.findings ?? []).filter(
    (e) => !e.back && e.kind !== 'noteUnreadable'
  )
);
const perhapsChanged = computed(() =>
  older.value.some((e) => e.kind === 'otherWay')
);
/** By itself: what else was found stays open. */
const acceptsFile = computed(
  () =>
    !!view.value?.end.findings.length &&
    (view.value.state !== 'on' || !!view.value.readOnlyCopy)
);
/** On, and without the documents: they can be added. */
const offers = computed(
  () =>
    view.value?.state === 'on' &&
    !view.value.documentsSince &&
    !view.value.readOnlyCopy &&
    !view.value.other.includes('recordGone')
);
/** Not said by a record without the documents: it doesn't know them. */
const differ = computed(
  () => !!view.value?.documentsSince && view.value.documents.some(mayDiffer)
);
const limits = computed(() => [
  ...(view.value?.state === 'on' && !view.value.documentsSince
    ? ['documents', 'masters', 'settings']
    : ['drafts', 'approvals', 'minor']),
  ...LIMITS,
]);
/** Accounts, settings and the like have cards of their own, by kind. */
const documents = computed(
  () => view.value?.documents.filter((d) => !d.basic) ?? []
);
const onlyBasics = computed(
  () => !!view.value?.count && view.value.basics >= view.value.count
);
/**
 * What is only of documents isn't said where none was changed; and of a
 * return that is filed, either what holds for documents or for all.
 */
const steps = computed(() => [
  ...(onlyBasics.value ? [1, 3, 6] : [1, 2, 3, 4, 5, 6]),
  ...(view.value?.basics ? [] : [7]),
]);
const offAct = computed(() =>
  view.value?.state === 'off' ? view.value.acts[0] ?? null : null
);
/** The closed ones of the days that they were or are on. */
const closedMonths = computed(() => {
  const v = view.value;
  const days = (v?.documents ?? []).flatMap((d) => [d.date, d.now, d.first]);
  const closed = days.filter((d) => !!d && d <= (v?.lockDate ?? ''));
  return [...new Set(closed.map((d) => d!.slice(0, 7)))].sort();
});

/* ---- the acts ---- */
const asking = ref<RecordAct | null>(null);
/** The words of the closing dialog stay until it has gone. */
const act = ref<RecordAct>('on');
const reason = ref('');
const tried = ref(false);
const sending = ref(false);
const error = ref('');
const done = ref('');
const refused = ref('');
const waits = ref('');

function ask(which: RecordAct) {
  act.value = which;
  asking.value = which;
  reason.value = '';
  tried.value = false;
  error.value = '';
}
function close() {
  if (!sending.value) asking.value = null;
}
function said() {
  done.value = '';
  refused.value = '';
  waits.value = '';
}

async function run() {
  said();
  sending.value = true;
  try {
    page.data.value = (await api.runBooksCheck(token())).booksCheck;
    await read();
  } catch (err) {
    refused.value = handleError(err);
  } finally {
    sending.value = false;
  }
}

async function send() {
  tried.value = true;
  error.value = '';
  if (!reason.value.trim()) return void focusAfter('#books-check-reason');
  said();
  sending.value = true;
  try {
    const out = await api.booksCheckAct(token(), act.value, {
      ...ownerAct(session.name, reason.value),
      ...(act.value !== 'off' && isOpen.value
        ? { seen: view.value!.seen }
        : {}),
    });
    page.data.value = out.booksCheck;
    done.value = t(`booksCheck.done.${act.value}`);
    asking.value = null;
    void focusAfter('#books-check-said');
  } catch (err) {
    const why = RECORD_REFUSALS[reasonOf(err)];
    if (why || waitingChangeOf(err)) {
      // What stands here is read again: the new list, or that it waits.
      if (why) refused.value = t(why);
      else waits.value = handleError(err);
      asking.value = null;
      await read();
      void focusAfter('#books-check-said');
    } else error.value = handleError(err);
  } finally {
    sending.value = false;
  }
}

/** Before either act that older versions refuse the file after. */
const beforehand = computed(() => {
  const v = view.value!;
  const size = (bytes: number) => {
    const { value, unit } = sizeParts(bytes);
    return `${num(value)} ${t(unit)}`;
  };
  return [
    t('booksCheck.does.version', { version: v.needs }),
    t('booksCheck.does.copy'),
    t('booksCheck.does.backups'),
    ...(v.space
      ? [
          t('booksCheck.does.space', {
            free: size(v.space.free),
            more: size(v.space.more),
          }),
        ]
      : []),
  ];
});
/** What the act does, one line each, said before it is confirmed. */
const does = computed<string[]>(() => {
  const v = view.value;
  if (!v) return [];
  const names = v.documents
    .slice(0, NAMED)
    .map(nameWords)
    .join(', ');
  const accepted = !isOpen.value
    ? []
    : [
        v.count
          ? tn(
              v.unnamed || v.basics
                ? 'booksCheck.does.againAny'
                : 'booksCheck.does.again',
              v.count,
              { count: num(v.count) }
            )
          : t('booksCheck.does.againElse'),
        ...(v.end.findings.length ? [t('booksCheck.does.endOpen')] : []),
        ...(v.count
          ? [
              t('booksCheck.does.names', {
                names:
                  v.count > NAMED
                    ? t('booksCheck.does.more', {
                        names,
                        count: num(v.count - Math.min(NAMED, v.documents.length)),
                      })
                    : names,
              }),
            ]
          : []),
        ...(closedMonths.value.length
          ? [
              t('booksCheck.does.closed', {
                months: closedMonths.value.join(', '),
              }),
            ]
          : []),
      ];
  switch (act.value) {
    case 'on':
      return [
        ...beforehand.value,
        t('booksCheck.does.look'),
        t('booksCheck.does.from'),
        ...(offAct.value
          ? [t('booksCheck.does.gap', { at: when(offAct.value.at) })]
          : []),
        ...accepted,
      ];
    case 'documents':
      return [
        ...beforehand.value,
        t('booksCheck.does.look'),
        t('booksCheck.does.documents'),
        ...(isOpen.value
          ? [t('booksCheck.does.documentsOpen'), t('booksCheck.does.offOpen')]
          : []),
      ];
    case 'off':
      return [
        t('booksCheck.does.off'),
        t('booksCheck.does.offHome'),
        ...(isOpen.value ? [t('booksCheck.does.offOpen')] : []),
      ];
    case 'accept':
      return [t('booksCheck.does.againElse'), t('booksCheck.does.endOpen')];
    default:
      return accepted;
  }
});
</script>

<template>
  <StateBlock
    :state="view ? 'ready' : page.error.value ? 'error' : 'loading'"
    :error="errorWords(page.error.value ?? '')"
    retry-focus="block"
    @retry="read"
  >
    <div v-if="view" class="space-y-4" data-test="books-check">
      <div id="books-check-said" tabindex="-1" class="space-y-2">
        <Alert v-if="done" tone="ok" data-test="books-check-done">{{
          done
        }}</Alert>
        <Alert v-if="waits" tone="info" data-test="books-check-waits">{{
          waits
        }}</Alert>
        <Alert v-if="refused" tone="error" data-test="books-check-refused">{{
          refused
        }}</Alert>
      </div>

      <Card
        class="space-y-2 p-4 sm:p-6"
        data-test="books-check-result"
        :data-result="result"
      >
        <template v-if="result === 'open'">
          <h2 class="font-semibold text-lg">
            {{ onlyEnd ? onlyEndWords(view) : foundWords(view) }}
          </h2>
          <p
            v-for="(e, i) in view.end.findings"
            :key="i"
            data-test="books-check-end"
          >
            {{ endWords(e, view.end.findings) }}
          </p>
          <p v-if="!onlyEnd">{{ t('booksCheck.who') }}</p>
          <p v-if="view.foundAt && !onlyEnd" data-test="books-check-between">
            {{
              view.lastClean
                ? t('booksCheck.between', {
                    clean: when(view.lastClean),
                    found: when(view.foundAt),
                  })
                : t('booksCheck.foundAt', { found: when(view.foundAt) })
            }}
          </p>
          <p v-for="o in elseOf(view)" :key="o" data-test="books-check-other">
            {{ t(`booksCheck.else.${o}`) }}
          </p>
          <p v-if="view.account" data-test="books-check-account">
            {{ t('booksCheck.account', { account: view.account }) }}
          </p>
          <p v-if="view.basics" data-test="books-check-basics">
            {{ t('booksCheck.basic.undated') }}
          </p>
          <p
            v-if="
              view.undated && (!view.basics || documents.some((d) => !d.first))
            "
            data-test="books-check-undated"
          >
            {{ t('booksCheck.undated') }}
          </p>
          <p v-if="view.interrupted">{{ t('booksCheck.interrupted') }}</p>
        </template>
        <p v-if="offAct" data-test="books-check-off">
          {{
            t('booksCheck.state.off', {
              at: when(offAct.at),
              who: offAct.by ?? '?',
              reason: offAct.reason ?? '?',
            })
          }}
        </p>
        <p v-if="result === 'never'">{{ t('booksCheck.state.never') }}</p>
        <p v-if="result === 'notYet'">
          {{ t('booksCheck.notYet', { since: when(view.since ?? '') }) }}
        </p>
        <Notice
          v-if="view.failedAt"
          level="attention"
          data-test="books-check-failed"
          >{{ t('booksCheck.failed', { at: when(view.failedAt) }) }}</Notice
        >
        <template v-if="result === 'clean'">
          <p class="font-semibold">
            {{ t('booksCheck.clean', { since: when(view.since) }) }}
          </p>
          <p
            v-if="view.documentsSince"
            class="font-semibold"
            data-test="books-check-clean-documents"
          >
            {{
              t('booksCheck.cleanDocuments', {
                since: when(view.documentsSince),
              })
            }}
          </p>
          <p>
            {{
              view.documentsSince
                ? t('booksCheck.notReturnAll')
                : t('booksCheck.notReturn')
            }}
          </p>
        </template>
        <p v-if="view.checkedAt" class="text-sm text-text-muted">
          {{ t('booksCheck.checkedAt', { at: when(view.checkedAt) }) }}
        </p>
        <p
          v-if="view.state === 'on' && view.end.since"
          class="text-sm text-text-muted"
          data-test="books-check-end-since"
        >
          {{ t('booksCheck.end.since', { at: when(view.end.since) }) }}
        </p>
        <p v-if="view.running" role="status" class="text-sm">
          {{ t('booksCheck.running') }}
        </p>
        <Button
          v-if="view.state === 'on'"
          variant="outline"
          size="sm"
          :disabled="view.running || sending"
          data-test="books-check-run"
          @click="run"
          >{{ t('booksCheck.act.run') }}</Button
        >
      </Card>

      <BasicsChanged v-if="view.basics" :documents="view.documents" />
      <ul
        v-if="documents.length"
        class="space-y-3"
        data-test="books-check-documents"
      >
        <li v-for="(d, i) in documents" :key="`${i} ${d.schemaName}/${d.name}`">
          <Card class="space-y-1 p-4">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <router-link
                v-if="d.schemaName && d.name"
                :to="{
                  name: 'document',
                  params: { schemaName: d.schemaName, name: d.name },
                }"
                class="link break-words font-medium"
                >{{ d.name }}</router-link
              >
              <span v-else class="font-medium">{{
                t('booksCheck.unnamed')
              }}</span>
              <span class="text-text-muted">{{ dateWords(d) }}</span>
              <Badge v-if="d.closed" variant="outline">{{
                t('booksCheck.closed')
              }}</Badge>
            </div>
            <p>{{ whatWords(d) }}</p>
            <p v-if="d.outOfBalance" class="text-sm">
              {{
                d.outOfBalance === 'unreadable'
                  ? t('booksCheck.unreadable')
                  : t('booksCheck.unbalanced', { amount: num(d.outOfBalance) })
              }}
            </p>
            <p v-if="d.rows.includes('stock')" class="text-sm">
              {{ t('booksCheck.stock') }}
            </p>
            <p class="text-sm text-text-muted">
              {{ t('booksCheck.since', { at: when(d.since) }) }}.
              {{
                d.without
                  ? t('booksCheck.without', { at: when(d.without) })
                  : ''
              }}
              <router-link
                v-if="d.approval ?? d.batch"
                :to="{ name: 'detail', params: { id: d.approval ?? d.batch } }"
                class="link"
                >{{ t('booksCheck.approval') }}</router-link
              >
            </p>
          </Card>
        </li>
      </ul>
      <p v-if="view.count > view.documents.length" data-test="books-check-more">
        {{
          t('booksCheck.first50', {
            count: num(view.count),
            shown: num(view.documents.length),
          })
        }}
      </p>

      <Card
        v-if="older.length"
        class="space-y-2 p-4 sm:p-6"
        data-test="books-check-older"
      >
        <h2 class="font-semibold text-lg">{{ t('booksCheck.older') }}</h2>
        <p v-if="perhapsChanged">{{ t('booksCheck.older.changed') }}</p>
        <ol class="list-decimal space-y-2 pl-5">
          <li v-for="n in OLDER_STEPS" :key="n">
            <strong>{{ t(`booksCheck.older.${n}.head`) }}</strong
            >&#32;{{ t(`booksCheck.older.${n}.text`) }}
          </li>
        </ol>
        <p v-if="older.some((e) => e.kind === 'beforeRecord')">
          {{ t('booksCheck.older.last') }}
        </p>
      </Card>

      <Card
        v-if="result === 'open' && (!onlyEnd || perhapsChanged)"
        class="space-y-2 p-4 sm:p-6"
        data-test="books-check-todo"
      >
        <h2 class="font-semibold text-lg">{{ t('booksCheck.todo') }}</h2>
        <ol class="list-decimal space-y-1 pl-5">
          <li v-for="n in steps" :key="n">{{ t(`booksCheck.todo.${n}`) }}</li>
          <template v-if="view.basics">
            <li data-test="books-check-filed">
              {{ t('booksCheck.basic.filed') }}
            </li>
            <li>{{ t('booksCheck.basic.accept') }}</li>
          </template>
        </ol>
        <p v-if="differ" data-test="books-check-differ">
          {{ t('booksCheck.differ') }}
        </p>
        <p v-if="!onlyBasics">{{ t('booksCheck.noRepair') }}</p>
      </Card>
      <Button
        v-if="isOpen && view.state === 'on' && !acceptsFile"
        variant="outline"
        data-test="books-check-again"
        @click="ask('again')"
        >{{ t('booksCheck.act.again') }}</Button
      >
      <Button
        v-else-if="acceptsFile"
        variant="outline"
        data-test="books-check-accept"
        @click="ask('accept')"
        >{{ t('booksCheck.act.accept') }}</Button
      >

      <Card
        v-if="offers"
        class="space-y-2 p-4 sm:p-6"
        data-test="books-check-offer"
      >
        <h2 class="font-semibold text-lg">{{ t('booksCheck.documents') }}</h2>
        <p>{{ t('booksCheck.documents.text') }}</p>
        <p>{{ t('booksCheck.does.copy') }}</p>
        <Button
          variant="outline"
          data-test="books-check-add-documents"
          @click="ask('documents')"
          >{{ t('booksCheck.act.documents') }}</Button
        >
      </Card>

      <SettingsGroup
        id-base="books-check-limits"
        :title="t('booksCheck.limits')"
      >
        <ul class="list-disc space-y-1 p-4 pl-9 text-sm sm:p-6 sm:pl-11">
          <li v-for="l in limits" :key="l">
            {{ t(`booksCheck.limits.${l}`) }}
          </li>
        </ul>
      </SettingsGroup>

      <SettingsGroup
        v-if="view.acts.length"
        id-base="books-check-acts"
        :title="t('booksCheck.acts')"
      >
        <ul class="divide-y divide-border" data-test="books-check-acts">
          <li
            v-for="a in view.acts"
            :key="a.at"
            class="break-words p-4 text-sm"
          >
            {{
              t('booksCheck.acts.line', {
                what:
                  a.what === 'again' && !a.documents
                    ? t('booksCheck.acts.againElse')
                    : t(`booksCheck.acts.${a.what}`, {
                        count: num(a.documents),
                      }),
                at: when(a.at),
                who: a.by ?? '?',
                reason: a.reason ?? '?',
              })
            }}
            <BooksChangedList
              v-if="a.named.length"
              :documents="a.named"
              :count="a.documents"
            />
          </li>
        </ul>
      </SettingsGroup>

      <Button
        v-if="view.state === 'on'"
        variant="outline"
        data-test="books-check-turn-off"
        @click="ask('off')"
        >{{ t('booksCheck.act.off') }}</Button
      >
      <div v-else class="space-y-2">
        <p data-test="books-check-beforehand">
          {{ t('booksCheck.does.copy') }}
        </p>
        <Button data-test="books-check-turn-on" @click="ask('on')">{{
          t('booksCheck.act.on')
        }}</Button>
      </div>
    </div>

    <Dialog
      id="books-check-ask"
      :open="asking !== null"
      dismissal="explicit"
      role="alertdialog"
      data-test="books-check-confirm"
      @close="close"
    >
      <template #title>{{ t(`booksCheck.confirm.${act}`) }}</template>
      <template #description>
        <ul
          class="list-disc space-y-1 pl-5 text-left"
          data-test="books-check-does"
        >
          <li v-for="x in does" :key="x" class="break-words">{{ x }}</li>
        </ul>
      </template>
      <div class="space-y-3">
        <div class="space-y-1" data-field="reason">
          <Label for="books-check-reason">{{
            t('companies.act.reason')
          }}</Label>
          <Textarea
            id="books-check-reason"
            v-model="reason"
            rows="2"
            maxlength="2000"
            :aria-invalid="tried && !reason.trim()"
            data-test="books-check-reason"
          />
          <HelpText>{{
            t('companies.act.reasonHelp', { name: session.name })
          }}</HelpText>
          <FieldError v-if="tried && !reason.trim()" field="reason">{{
            t('companies.act.reasonRequired')
          }}</FieldError>
        </div>
        <p
          v-if="sending && act !== 'on'"
          role="status"
          data-test="books-check-comparing"
        >
          {{ t('booksCheck.comparing') }}
        </p>
        <Alert v-if="error" tone="error" data-test="books-check-error">{{
          error
        }}</Alert>
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="books-check-cancel"
          @click="close"
          >{{ t('decide.cancel') }}</Button
        >
        <Button :loading="sending" data-test="books-check-send" @click="send">{{
          t(`booksCheck.act.${act}`)
        }}</Button>
      </template>
    </Dialog>
  </StateBlock>
</template>
