<script setup lang="ts">
/**
 * Issue 310: whom the owner's agent may ask, the content of Settings → People
 * your agent may ask (pages/Asking.vue); the owner's only.
 *
 * - Whether questions are on, and if not, why. They start switched off, and
 *   approving somebody turns nothing on: that is a step of its own, with the
 *   limits in view.
 * - After an older company file: the people and limits to look through first.
 * - The people, by the end of their address; a new one is typed in, then
 *   shown as it would be approved, and only then approved.
 * - Pacioli sends nothing: said where the owner decides.
 */
import { computed, onMounted, ref } from 'vue';
import type {
  AnswerAct,
  AskAnswerView,
  AskLimitValues,
  AskMessageView,
  AskPerson,
  EnteredPerson,
} from '../../../agent-tools/asking/viewTypes';
import AskAnswers from './AskAnswers.vue';
import AskLimitsForm from './AskLimitsForm.vue';
import AskMessages from './AskMessages.vue';
import AskPersonForm from './AskPersonForm.vue';
import AskPersonShown from './AskPersonShown.vue';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import StateBlock from './ui/StateBlock.vue';
import { aboutWords, limitsWords } from '../lib/asking';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { day } from '../lib/format';
import { errorWords } from '../lib/pageState';
import { waitingChangeOf } from '../lib/passkeyWords';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';

const page = useLoad(() => api.asking(token()));
onMounted(page.load);
const view = page.data;
const blockState = computed(() =>
  view.value ? 'ready' : page.error.value ? 'error' : 'loading'
);
const stopped = computed(() => view.value?.stopped ?? null);
/** An older file: it is looked through before anything else is allowed. */
const older = computed(() =>
  ['restored', 'noteUnreadable', 'clock'].includes(stopped.value ?? '')
);
const isCopy = computed(() => stopped.value === 'copy');
const approved = computed(() =>
  (view.value?.people ?? []).filter((p) => p.state === 'approved')
);
/** Whoever is changed or can't be asked can be approved anew. */
const again = (p: AskPerson) =>
  !['approved', 'entered', 'partyChanged', 'standsForMany'].includes(p.state);

const notice = ref('');
const error = ref('');
/** Refused, or, no error of theirs, that it waits for their passkey. */
const waits = ref(false);
const busy = ref('');

/** One act, what it says once done, and the page read again. */
async function act(
  name: string,
  run: () => Promise<unknown>,
  done: string,
  after = () => undefined as void
) {
  if (busy.value) return;
  busy.value = name;
  notice.value = error.value = '';
  try {
    await run();
    after();
    notice.value = done;
  } catch (err) {
    waits.value = !!waitingChangeOf(err);
    error.value = handleError(err);
    if (waits.value) after();
  } finally {
    await page.load({ keep: true });
    busy.value = '';
    void focusAfter(
      notice.value ? '[data-test=asking-notice]' : '[data-test=asking-error]'
    );
  }
}
const by = (reason: string) => ownerAct(session.name, t(reason));

/* ---- a person ---- */
const form = ref<{ person: AskPerson | null } | null>(null);
/** As entered, before it is approved; `typed`: from the form, still open. */
const entered = ref<EnteredPerson | null>(null);
function openForm(person: AskPerson | null) {
  notice.value = error.value = '';
  entered.value = null;
  form.value = { person };
}
function closeForm() {
  form.value = entered.value = null;
}
function show(p: EnteredPerson) {
  entered.value = p;
  void focusAfter('#ask-approve-title');
}
async function read(id: string) {
  notice.value = error.value = '';
  form.value = null;
  try {
    show(await api.enteredPerson(token(), id));
  } catch (err) {
    waits.value = false;
    error.value = handleError(err);
    await page.load({ keep: true });
  }
}
/** Back to the fields as they were typed: what was entered goes. */
async function back() {
  const { id } = entered.value!.entered;
  entered.value = null;
  if (!form.value) return;
  void focusAfter('#ask-address');
  await api
    .removePerson(token(), { ...by('asking.reason.discard'), contact: id })
    .catch(() => undefined);
  await page.load({ keep: true });
}
const approve = () => {
  const { entered: p, mark } = entered.value!;
  return act(
    'approve',
    () =>
      api.approvePerson(token(), {
        ...by('asking.reason.approve'),
        contact: p.id,
        mark,
      }),
    t(stopped.value ? 'asking.done.approvedOff' : 'asking.done.approved', {
      person: p.person,
    }),
    closeForm
  );
};
const remove = (p: AskPerson) =>
  act(
    `remove ${p.id}`,
    () =>
      api.removePerson(token(), {
        ...by('asking.reason.remove'),
        contact: p.id,
      }),
    t(p.state === 'entered' ? 'asking.done.discarded' : 'asking.done.removed', {
      person: p.person,
    })
  );

/* ---- what became of a message ---- */
const settling = ref<number | null>(null);
async function settle(m: AskMessageView, outcome: 'sent' | 'failed') {
  settling.value = m.number;
  await act(
    'settle',
    () =>
      api.settleAskMessage(token(), {
        ...by('asking.reason.settle'),
        number: m.number,
        outcome,
      }),
    t(outcome === 'sent' ? 'asking.done.wasSent' : 'asking.done.notSent', {
      person: m.person,
    })
  );
  settling.value = null;
}

const answered = computed(() =>
  (view.value?.answers ?? []).flatMap((a) =>
    a.state === 'tied' && a.message ? [a.message] : []
  )
);
async function noReminder(m: AskMessageView) {
  settling.value = m.number;
  await act(
    'no-reminder',
    () =>
      api.noReminder(token(), {
        ...by('asking.reason.noReminder'),
        number: m.number,
      }),
    t('asking.done.noReminder')
  );
  settling.value = null;
}

/* ---- answers ---- */
const answering = ref<number | null>(null);
async function answer(a: AskAnswerView, what: AnswerAct, message?: number) {
  answering.value = a.number;
  await act(
    'answer',
    () =>
      api.answerAct(token(), {
        ...by('asking.reason.answer'),
        ...{ number: a.number, act: what },
        ...(message ? { message } : {}),
      }),
    t('asking.done.answer')
  );
  answering.value = null;
}
async function removeText(a: AskAnswerView) {
  answering.value = a.number;
  await act(
    'remove-answer',
    () =>
      api.removeAnswer(token(), {
        ...by('asking.reason.answer'),
        number: a.number,
      }),
    t('asking.done.answerRemoved')
  );
  answering.value = null;
}

/* ---- the limits and the switch ---- */
const changing = ref(false);
const save = (limits: AskLimitValues) =>
  act(
    'limits',
    () => api.setAskLimits(token(), { ...by('asking.reason.limits'), limits }),
    t('asking.done.limits'),
    () => (changing.value = false)
  );
const start = () =>
  act(
    'start',
    () =>
      api.setAskLimits(
        token(),
        { ...by('asking.reason.start'), limits: view.value!.limits },
        true
      ),
    t('asking.done.on')
  );
const stop = () =>
  act(
    'stop',
    () => api.stopAsking(token(), by('asking.reason.stop')),
    t('asking.done.off')
  );
const goOn = () =>
  act(
    'go-on',
    () =>
      api.goOnAsking(token(), {
        ...by('asking.reason.goOn'),
        people: approved.value.map((p) => p.id),
      }),
    t('asking.done.goOn')
  );
</script>

<template>
  <div class="space-y-4" data-test="ask-people">
    <Alert v-if="page.error.value && view" tone="error">{{
      page.error.value
    }}</Alert>
    <Alert v-if="notice" tone="ok" tabindex="-1" data-test="asking-notice">{{
      notice
    }}</Alert>
    <Alert
      v-if="error"
      :tone="waits ? 'info' : 'error'"
      tabindex="-1"
      data-test="asking-error"
      >{{ error }}</Alert
    >
    <StateBlock
      :state="blockState"
      :error="errorWords(page.error.value ?? '')"
      retry-focus="block"
      @retry="page.load"
    >
      <div v-if="view" class="space-y-4">
        <Notice
          v-if="stopped && stopped !== 'switchedOff'"
          :level="isCopy ? 'note' : 'attention'"
          :data-why="stopped"
          data-test="asking-why"
        >
          <p>{{ t(`asking.stopped.${stopped}`) }}</p>
        </Notice>

        <AskMessages
          v-if="!isCopy"
          :messages="view.messages"
          :busy="settling"
          :answered="answered"
          unsettled
          @settle="settle"
        />
        <AskAnswers
          v-if="!isCopy"
          :answers="view.answers"
          :messages="view.messages"
          :busy="answering"
          waiting
          @act="answer"
          @remove="removeText"
        />

        <SettingsGroup
          id-base="asking-people"
          :title="t('asking.people')"
          :intro="view.people.length ? '' : t('asking.none')"
        >
          <ul v-if="view.people.length" class="divide-y divide-border">
            <li
              v-for="p in view.people"
              :key="p.id"
              class="flex flex-wrap items-start justify-between gap-3 p-4"
              :data-state="p.state"
              data-test="asking-person"
            >
              <div class="min-w-0">
                <p class="font-medium break-words">{{ p.person }}</p>
                <p class="text-sm break-words">{{ aboutWords(p, t) }}</p>
                <p class="text-sm text-text-muted">
                  {{ t(`asking.channel.${p.channel}`) }}
                  <span class="id">·· {{ p.addressEnd }}</span>
                  · {{ t(`asking.language.${p.language}`) }}
                </p>
                <p
                  v-if="p.state !== 'approved'"
                  class="text-sm font-medium"
                  data-test="asking-person-why"
                >
                  {{
                    t(`asking.state.${p.state}`, {
                      party: p.party ?? '',
                    })
                  }}
                </p>
              </div>
              <div class="flex flex-wrap gap-2">
                <Button
                  v-if="p.state === 'entered' && !isCopy && !older"
                  size="sm"
                  data-test="asking-read"
                  @click="read(p.id)"
                  >{{ t('asking.read') }}</Button
                >
                <Button
                  v-if="
                    (p.state === 'approved' || again(p)) && !isCopy && !older
                  "
                  size="sm"
                  variant="outline"
                  :aria-label="
                    t(again(p) ? 'asking.againOf' : 'asking.changeOf', {
                      person: p.person,
                    })
                  "
                  data-test="asking-change"
                  @click="openForm(p)"
                  >{{ t(again(p) ? 'asking.again' : 'asking.change') }}</Button
                >
                <Button
                  size="sm"
                  variant="outline"
                  :loading="busy === `remove ${p.id}`"
                  :aria-label="t('asking.removeOf', { person: p.person })"
                  data-test="asking-remove"
                  @click="remove(p)"
                  >{{
                    t(
                      p.state === 'entered'
                        ? 'device.change.discard'
                        : 'asking.remove'
                    )
                  }}</Button
                >
              </div>
            </li>
          </ul>
          <div
            v-if="!isCopy && !older"
            class="space-y-4 p-4"
            :class="{ 'border-t border-border': view.people.length }"
          >
            <Button
              v-if="!form && !entered"
              :variant="view.people.length ? 'outline' : 'primary'"
              data-test="asking-add"
              @click="openForm(null)"
              >{{ t('asking.add') }}</Button
            >
            <div v-if="form" v-show="!entered" class="space-y-3">
              <h3 class="font-semibold">
                {{
                  form.person
                    ? t('asking.changeOf', { person: form.person.person })
                    : t('asking.add')
                }}
              </h3>
              <AskPersonForm
                :key="form.person?.id ?? 'new'"
                :person="form.person"
                :bank-accounts="view.bankAccounts"
                @entered="show"
                @cancel="closeForm"
              />
            </div>
            <div v-if="entered" class="space-y-4" data-test="asking-approve">
              <h3 id="ask-approve-title" class="font-semibold" tabindex="-1">
                {{ t('asking.approve.title') }}
              </h3>
              <AskPersonShown :person="entered" />
              <p v-if="entered.entered.replaces">
                {{ t('asking.approve.replaces') }}
              </p>
              <p class="text-sm">{{ t('asking.honest') }}</p>
              <p v-if="stopped" class="text-sm">
                {{ t('asking.approve.staysOff') }}
              </p>
              <div class="flex flex-wrap gap-2">
                <Button
                  :loading="busy === 'approve'"
                  data-test="asking-approve-send"
                  @click="approve"
                  >{{
                    t('asking.approve.send', {
                      person: entered.entered.person,
                    })
                  }}</Button
                >
                <Button
                  variant="outline"
                  :disabled="busy === 'approve'"
                  data-test="asking-approve-back"
                  @click="back"
                  >{{
                    t(form ? 'asking.approve.back' : 'asking.approve.notNow')
                  }}</Button
                >
              </div>
            </div>
          </div>
        </SettingsGroup>

        <SettingsGroup
          v-if="!isCopy"
          id-base="asking-limits"
          :title="t('asking.limits')"
        >
          <div class="space-y-3 p-4">
            <AskLimitsForm
              v-if="changing"
              :limits="view.limits"
              :time-zone="view.timeZone"
              :saving="busy === 'limits'"
              @save="save"
              @cancel="changing = false"
            />
            <template v-else>
              <p data-test="asking-limits">
                {{ limitsWords(view.limits, view.timeZone, t, session.lang) }}
              </p>
              <p class="text-sm" data-test="asking-days-off">
                {{
                  view.limits.daysOff.length
                    ? t('asking.limits.off', {
                        days: view.limits.daysOff.map((d) => day(d)).join(', '),
                      })
                    : t('asking.limits.noneOff')
                }}
              </p>
              <Button
                size="sm"
                variant="outline"
                :aria-label="t('asking.limits.change')"
                data-test="asking-limits-change"
                @click="changing = true"
                >{{ t('asking.change') }}</Button
              >
            </template>
          </div>
        </SettingsGroup>

        <SettingsGroup
          v-if="!isCopy"
          id-base="asking-switch"
          :title="t(stopped ? 'asking.off' : 'asking.on')"
        >
          <div class="space-y-3 p-4">
            <p class="text-sm" data-test="asking-honest">
              {{ t('asking.honest') }}
            </p>
            <!-- After what it says was looked through, never above it. -->
            <Button
              v-if="older"
              :loading="busy === 'go-on'"
              data-test="asking-go-on"
              @click="goOn"
              >{{ t('asking.goOn') }}</Button
            >
            <template v-else-if="stopped">
              <p v-if="!approved.length" class="text-sm">
                {{ t('asking.nobodyYet') }}
              </p>
              <Button
                v-else
                :loading="busy === 'start'"
                data-test="asking-start"
                @click="start"
                >{{ t('asking.start') }}</Button
              >
            </template>
            <template v-else>
              <p class="text-sm" data-test="asking-old-agents">
                {{ t('asking.oldAgents') }}
              </p>
              <Button
                variant="outline"
                :loading="busy === 'stop'"
                data-test="asking-stop"
                @click="stop"
                >{{ t('asking.stop') }}</Button
              >
            </template>
          </div>
        </SettingsGroup>

        <AskMessages
          :messages="view.messages"
          :busy="settling"
          :answered="answered"
          :unsettled="false"
          @no-reminder="noReminder"
        />
        <AskAnswers
          :answers="view.answers"
          :messages="isCopy ? [] : view.messages"
          :busy="answering"
          :waiting="false"
          @act="answer"
          @remove="removeText"
        />
      </div>
    </StateBlock>
  </div>
</template>
