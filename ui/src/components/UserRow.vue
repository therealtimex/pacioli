<script setup lang="ts">
/**
 * Issue 414: one person who comes into the books: how they sign in, when they
 * were last here, the browsers they are signed in with, and what the owner can
 * do. Whoever waits for the first sign-in has "Make a new one" here, also when
 * the passphrase was closed too early.
 */
import { computed } from 'vue';
import type { Cashier } from '../lib/cashiers';
import { when } from '../lib/format';
import { t, tn } from '../lib/session';
import { actsFor, lastSeen, passphraseWord } from '../lib/users';
import type { UserAct, UserView } from '../lib/users';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  user: UserView;
  /** A cashier's own row: why it must be made new, and their session. */
  cashier?: Cashier;
  busy?: boolean;
  /** In a copy, and without a private way here, nobody gets a password. */
  noPasswords?: boolean;
}>();
const emit = defineEmits<{
  (e: 'act', act: UserAct): void;
  (e: 'end', browser: string): void;
  (e: 'reads'): void;
}>();

/** Changed in the company file after it was signed: look before anything. */
const isChanged = computed(() => props.cashier?.makeNew === 'changed');
const acts = computed(() =>
  actsFor(props.user, isChanged.value).filter(
    (a) => !props.noPasswords || !['passphrase', 'make-new'].includes(a)
  )
);
const state = computed(() => {
  const { user: u } = props;
  if (u.makeNew)
    return !props.cashier
      ? t('credentials.doesNotCount.unverified')
      : props.cashier.makeNew === 'changed'
      ? t('cashiers.old.changedRow')
      : t(`cashiers.old.${props.cashier.makeNew ?? 'none'}`);
  return t(`users.state.${u.password}`, { at: when(u.expiresAt ?? '') });
});
const seen = computed(() => lastSeen(props.user));
const wordOf = (act: UserAct) =>
  t(act === 'passphrase' ? passphraseWord(props.user) : `users.do.${act}`);
const isMain = (act: UserAct) =>
  act === (isChanged.value ? 'remove' : 'make-new') ||
  act === 'confirm' ||
  (act === 'passphrase' && ['waits', 'late'].includes(props.user.password));
</script>

<template>
  <li
    class="space-y-3 py-4"
    :data-id="user.signIn"
    :data-state="user.makeNew ? 'makeNew' : user.password"
    data-test="user-row"
  >
    <div class="space-y-1">
      <p class="font-medium break-words">
        {{ user.name }}
        <span class="id text-xs font-normal text-text-muted">{{
          user.signIn
        }}</span>
      </p>
      <p class="text-sm" data-test="user-state">{{ state }}</p>
      <p
        v-if="isChanged"
        class="text-sm font-semibold"
        data-test="user-changed"
      >
        {{ t('cashiers.old.changedDo') }}
      </p>
      <p
        v-if="user.password === 'own' && user.hasOldKey && !user.makeNew"
        class="text-sm"
        data-test="user-both"
      >
        {{ t('users.both') }}
      </p>
      <p v-if="user.firstSignInAt" class="text-sm text-text-muted">
        {{ t('users.first', { at: when(user.firstSignInAt) }) }}
        <template v-if="seen">{{
          t('users.last', { at: when(seen) })
        }}</template>
      </p>
      <p class="text-sm text-text-muted">
        {{
          t('users.madeBy', {
            at: when(user.madeAt),
            by: user.madeBy ?? '—',
          })
        }}
      </p>
      <p v-if="user.openSession" class="text-sm" data-test="user-session">
        {{
          t(cashier?.sessionWaits ? 'users.sessionWaits' : 'users.session', {
            session: user.openSession,
          })
        }}
      </p>
    </div>
    <Notice
      v-if="user.wrongTries > 0"
      level="attention"
      data-test="user-tries"
      >{{ tn('users.tries', user.wrongTries) }}</Notice
    >
    <ul v-if="user.browsers.length" class="space-y-2">
      <li
        v-for="b in user.browsers"
        :key="b.id"
        class="flex flex-wrap items-center justify-between gap-2 text-sm"
        :data-id="b.id"
        data-test="user-browser"
      >
        <span>{{
          t('users.browser', { at: when(b.madeAt), seen: when(b.seenAt) })
        }}</span>
        <Button
          size="sm"
          variant="outline"
          :disabled="busy"
          :aria-label="
            t('users.browserEndOf', { name: user.name, at: when(b.madeAt) })
          "
          data-test="user-browser-end"
          @click="emit('end', b.id)"
          >{{ t('ownerAccount.browser.end') }}</Button
        >
      </li>
    </ul>
    <div class="flex flex-wrap gap-2">
      <Button
        v-for="a in acts"
        :key="a"
        size="sm"
        :variant="isMain(a) ? 'primary' : 'outline'"
        :disabled="busy"
        :aria-label="`${wordOf(a)}: ${user.name}`"
        :data-test="`user-${a}`"
        @click="emit('act', a)"
        >{{ wordOf(a) }}</Button
      >
      <Button
        v-if="user.kind === 'viewer'"
        size="sm"
        variant="outline"
        :aria-label="`${t('credentials.reads.open')}: ${user.name}`"
        data-test="user-reads"
        @click="emit('reads')"
        >{{ t('credentials.reads.open') }}</Button
      >
    </div>
  </li>
</template>
