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
import {
  actsFor,
  lastSeen,
  passphraseWord,
  toTap,
  waitsOf,
} from '../lib/users';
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
  /** 339177b3's N3: with passkeys on, an approver gets no password. */
  passkeysOn?: boolean;
}>();
const emit = defineEmits<{
  (e: 'act', act: UserAct): void;
  (e: 'end', browser: string): void;
  /** Issue 414: one that signed out, with approvals that still wait or post. */
  (e: 'take-back', browser: string): void;
  (e: 'reads'): void;
}>();

/** Changed in the company file after it was signed: look before anything. */
const isChanged = computed(() => props.cashier?.makeNew === 'changed');
const acts = computed(() =>
  actsFor(props.user, isChanged.value, props.passkeysOn).filter(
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
  // Issue 414 U3 (Product/UX S2): can't use the books before the owner's tap.
  // 339177b3's S2-4, V5: no password: after the owner's No, then since when
  // (a long key goes on); else (a copy, or something left open) just that.
  if (u.kind === 'approver' && u.password === 'none')
    return u.refusedAt
      ? [
          t('users.state.refused', { name: u.name, at: when(u.refusedAt) }),
          ...(u.hasOldKey
            ? [t('users.state.refusedKey')]
            : props.passkeysOn
            ? [t('users.state.giveLongKey')]
            : []),
        ].join(' ')
      : t('users.state.noPassword', { name: u.name });
  const waits = waitsOf(u);
  // N1 and 339177b3's A11: after a forgotten password it isn't the first.
  if (waits?.isLate)
    return t(u.isAgain ? 'users.state.tapLateAgain' : 'users.state.tapLate', {
      name: u.name,
    });
  // The Lead's V1: the note above the approvers names the button that lets
  // them in (Product/UX's S4: said once, not on each row).
  if (waits?.why === 'peopleConfirmed')
    return [
      t('users.state.waitsPasskeys'),
      ...(u.hasOldKey ? [t('users.state.refusedKey')] : []),
    ].join(' ');
  if (waits) return t('users.state.waitsTap', { name: u.name });
  // Rule 1 (339177b3): after a forgotten password it isn't the first.
  const word = u.password === 'waits' && u.isAgain ? 'waitsAgain' : u.password;
  return t(`users.state.${word}`, { at: when(u.expiresAt ?? '') });
});
const seen = computed(() => lastSeen(props.user));
const wordOf = (act: UserAct) =>
  t(act === 'passphrase' ? passphraseWord(props.user) : `users.do.${act}`);
const isMain = (act: UserAct) =>
  act === (isChanged.value ? 'remove' : 'make-new') ||
  act === 'confirm' ||
  act === 'passkey-confirm' ||
  (act === 'passphrase' &&
    (['waits', 'late'].includes(props.user.password) ||
      !!waitsOf(props.user)?.isLate));
const signedOut = computed(() => props.user.signedOut ?? []);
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
      <!-- Issue 414 U3: an approver the owner hasn't confirmed yet. -->
      <Button
        v-if="toTap(user)"
        size="sm"
        :to="{ name: 'confirm-approver', params: { id: user.signIn } }"
        class="max-w-full whitespace-normal"
        data-test="user-tap"
        ><span class="min-w-0 break-words">{{
          t('users.home.tap', { name: user.name })
        }}</span></Button
      >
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
    <Notice
      v-if="user.kind === 'approver' && (user.phoneTries ?? 0) > 0"
      level="attention"
      data-test="user-phone-tries"
      >{{ tn('users.phoneTries', user.phoneTries ?? 0) }}</Notice
    >
    <ul v-if="user.browsers.length" class="space-y-2">
      <li
        v-for="b in user.browsers"
        :key="b.id"
        class="flex flex-wrap items-center justify-between gap-2 text-sm"
        :data-id="b.id"
        data-test="user-browser"
      >
        <span class="min-w-0"
          >{{
            t('users.browser', { at: when(b.madeAt), seen: when(b.seenAt) })
          }}
          <template v-if="b.openApprovals?.length">
            <br />{{ t('users.browser.open') }}
            <template v-for="id in b.openApprovals" :key="id"
              ><router-link
                :to="{ name: 'detail', params: { id } }"
                class="link id"
                >{{ id }}</router-link
              >{{ ' ' }}</template
            >
          </template></span
        >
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
    <div
      v-if="signedOut.length"
      class="space-y-2 text-sm"
      data-test="user-signed-out"
    >
      <p class="font-semibold">{{ t('users.signedOut') }}</p>
      <p>{{ t('users.signedOut.how', { name: user.name }) }}</p>
      <ul class="space-y-2">
        <li
          v-for="b in signedOut"
          :key="b.id"
          class="flex flex-wrap items-center justify-between gap-2"
          :data-id="b.id"
          data-test="user-signed-out-browser"
        >
          <span class="min-w-0"
            >{{
              b.endedAt
                ? t('ownerAccount.signedOut.at', { at: when(b.endedAt) })
                : t('ownerAccount.signedOut.unused', { at: when(b.madeAt) })
            }}
            <template v-for="id in b.openApprovals" :key="id"
              ><router-link
                :to="{ name: 'detail', params: { id } }"
                class="link id"
                >{{ id }}</router-link
              >{{ ' ' }}</template
            ></span
          >
          <Button
            size="sm"
            variant="outline"
            :disabled="busy"
            :aria-label="t('ownerAccount.takeBackOf', { id: b.id })"
            data-test="user-take-back"
            @click="emit('take-back', b.id)"
            >{{ t('ownerAccount.takeBack') }}</Button
          >
        </li>
      </ul>
    </div>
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
