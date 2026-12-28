<script setup lang="ts">
/**
 * Issue 414: what an approver sees after choosing a password, until the owner
 * has said that it is them: the number that the owner's page shows too.
 * Nothing of the company's books is here. It only shows: the page around it
 * asks the server every few seconds, and goes on by itself.
 */
import { computed } from 'vue';
import { when } from '../lib/format';
import { t } from '../lib/session';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = withDefaults(
  defineProps<{
    name: string;
    companyName: string;
    owner: string;
    number: string;
    until: string;
    /**
     * `peopleConfirmed`: passkeys are on, and this version can't confirm a
     * password then (339177b3's S2-2): no number, nothing to wait for on Home.
     */
    why?: 'tap' | 'peopleConfirmed';
    /** They were in before, and chose a new password (with passkeys on). */
    again?: boolean;
    /** The owner said no, or the day is over. */
    ended?: boolean;
    /** Pacioli couldn't be asked just now; it is asked again. */
    offline?: boolean;
  }>(),
  { why: 'tap', again: false, ended: false, offline: false }
);
defineEmits<{ (e: 'sign-out'): void; (e: 'back'): void }>();
const said = computed(() => ({
  name: props.name,
  owner: props.owner,
  until: when(props.until),
}));
const spoken = computed(() => props.number.split('').join(' '));
</script>

<template>
  <section class="space-y-4" data-test="wait-for-owner">
    <template v-if="ended">
      <Alert tone="warn" tabindex="-1" data-test="wait-ended">{{
        t('waitOwner.ended', said)
      }}</Alert>
      <Button class="w-full" data-test="wait-back" @click="$emit('back')">{{
        t('waitOwner.back')
      }}</Button>
    </template>
    <template v-else-if="why === 'peopleConfirmed'">
      <div class="space-y-1">
        <h2 class="break-words font-semibold" tabindex="-1">
          {{ t('waitOwner.passkeys.title', said) }}
        </h2>
        <p v-if="companyName" class="break-words text-text-muted">
          {{ companyName }}
        </p>
      </div>
      <p class="break-words" data-test="wait-passkeys">
        {{ t('waitOwner.passkeys.what', said) }}
      </p>
      <!-- Product/UX S2: no "asks again": asking can't confirm this here. -->
      <p
        v-if="offline"
        role="status"
        class="text-sm text-text-muted"
        data-test="wait-status"
      >
        {{ t('waitOwner.offline') }}
      </p>
      <Button
        variant="outline"
        class="w-full"
        data-test="wait-sign-out"
        @click="$emit('sign-out')"
        >{{ t('waitOwner.signOut') }}</Button
      >
    </template>
    <template v-else>
      <div class="space-y-1">
        <h2 class="break-words font-semibold" tabindex="-1">
          {{ t(`waitOwner.${again ? 'again' : 'title'}`, said) }}
        </h2>
        <p v-if="companyName" class="break-words text-text-muted">
          {{ companyName }}
        </p>
      </div>
      <p class="break-words">{{ t('waitOwner.what', said) }}</p>
      <p
        class="
          rounded-lg
          border border-border
          bg-surface
          p-4
          text-center
          font-mono
          text-5xl
          font-bold
          tracking-widest
        "
        data-test="wait-number"
      >
        <span aria-hidden="true" class="block">{{ number }}</span>
        <span class="sr-only">{{ spoken }}</span>
      </p>
      <p>{{ t('waitOwner.how') }}</p>
      <p role="status" class="text-sm text-text-muted" data-test="wait-status">
        {{ t(offline ? 'waitOwner.offline' : 'waitOwner.waits', said) }}
      </p>
      <Button
        variant="outline"
        class="w-full"
        data-test="wait-sign-out"
        @click="$emit('sign-out')"
        >{{ t('waitOwner.signOut') }}</Button
      >
    </template>
  </section>
</template>
