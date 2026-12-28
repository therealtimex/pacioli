<script setup lang="ts">
/**
 * Issue 414: the owner's one tap on an approver's sign-in: does that person's
 * screen show this number? Nothing is typed. "No" is as large as "Yes", as a
 * stranger may have had the passphrase. It only shows and asks: the page
 * around it sends the answer.
 */
import { computed } from 'vue';
import { when } from '../lib/format';
import { t } from '../lib/session';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';

const props = withDefaults(
  defineProps<{
    name: string;
    /** Four digits, as that person's screen shows them. */
    number: string;
    at: string;
    /** When it ends by itself. */
    until: string;
    /** They were in before, and chose a new password after a forgotten one. */
    again?: boolean;
    /** What they approved before, that this Yes lets post. */
    waiting?: string[];
    busy?: 'yes' | 'no' | null;
    error?: string;
    done?: 'yes' | 'no' | null;
  }>(),
  { again: false, waiting: () => [], busy: null, error: '', done: null }
);
defineEmits<{
  (e: 'yes'): void;
  (e: 'no'): void;
  (e: 'new-passphrase'): void;
}>();
const said = computed(() => ({
  name: props.name,
  at: when(props.at),
  until: when(props.until),
}));
/** Read out digit by digit, not as a number in the thousands. */
const spoken = computed(() => props.number.split('').join(' '));
</script>

<template>
  <section class="max-w-xl space-y-4 break-words" data-test="confirm-person">
    <template v-if="done">
      <Alert
        :tone="done === 'yes' ? 'ok' : 'info'"
        tabindex="-1"
        data-test="confirm-done"
        >{{
          t(
            done === 'no' && again
              ? 'confirmPerson.done.noAgain'
              : `confirmPerson.done.${done}`,
            said
          )
        }}</Alert
      >
      <p v-if="done === 'yes'">
        <router-link
          :to="{ name: 'home' }"
          class="link"
          data-test="confirm-home"
          >{{ t('confirmPerson.home') }}</router-link
        >
      </p>
      <Button
        v-if="done === 'no'"
        class="max-w-full whitespace-normal"
        data-test="confirm-new-passphrase"
        @click="$emit('new-passphrase')"
        ><span class="min-w-0 break-words">{{
          t('confirmPerson.newPassphrase', said)
        }}</span></Button
      >
    </template>
    <template v-else>
      <p class="break-words">
        {{ t(`confirmPerson.${again ? 'again' : 'first'}`, said) }}
      </p>
      <div
        class="
          space-y-2
          rounded-lg
          border border-border
          bg-surface
          p-4
          text-center
        "
      >
        <h2 id="confirm-ask" class="break-words font-semibold">
          {{ t('confirmPerson.ask', said) }}
        </h2>
        <p
          class="font-mono text-5xl font-bold tracking-widest"
          data-test="confirm-number"
        >
          <span aria-hidden="true" class="block">{{ number }}</span>
          <span class="sr-only">{{ spoken }}</span>
        </p>
      </div>
      <p>{{ t('confirmPerson.how', said) }}</p>
      <!-- Product/UX (U3, 3): what each answer does, before the buttons. -->
      <ul class="list-disc space-y-1 pl-5" data-test="confirm-means">
        <li>
          {{ t(`confirmPerson.means.${again ? 'yesAgain' : 'yes'}`, said) }}
          <template v-if="again && waiting.length">
            <br /><span data-test="confirm-waiting"
              >{{ t('confirmPerson.waiting') }}
              <template v-for="id in waiting" :key="id"
                ><router-link
                  :to="{ name: 'detail', params: { id } }"
                  class="link id"
                  >{{ id }}</router-link
                >{{ ' ' }}</template
              ></span
            >
          </template>
        </li>
        <li>
          {{ t(`confirmPerson.means.${again ? 'noAgain' : 'no'}`, said) }}
        </li>
      </ul>
      <Alert v-if="error" tone="error" data-test="confirm-error">{{
        error
      }}</Alert>
      <div class="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2">
        <Button
          size="lg"
          variant="outline"
          class="h-auto w-full whitespace-normal py-3"
          :loading="busy === 'no'"
          :disabled="!!busy"
          aria-describedby="confirm-ask"
          data-test="confirm-no"
          @click="$emit('no')"
          ><span class="min-w-0 break-words">{{
            t('confirmPerson.no')
          }}</span></Button
        >
        <Button
          size="lg"
          class="h-auto w-full whitespace-normal py-3"
          :loading="busy === 'yes'"
          :disabled="!!busy"
          aria-describedby="confirm-ask"
          data-test="confirm-yes"
          @click="$emit('yes')"
          ><span class="min-w-0 break-words">{{
            t('confirmPerson.yes', said)
          }}</span></Button
        >
      </div>
      <p class="text-sm text-text-muted" data-test="confirm-wait">
        {{ t('confirmPerson.means.wait', said) }}
      </p>
    </template>
  </section>
</template>
