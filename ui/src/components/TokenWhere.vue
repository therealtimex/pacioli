<script setup lang="ts">
/**
 * Where the approver token is, on the sign-in page, as THIS server knows it
 * (GET /api/sign-in-help): the file it read, with a command that copies the
 * file to the clipboard without showing it; or, for a plugin install, the
 * setup page's reset steps. Never the token itself: the server sends a path,
 * and the button copies the command, not the token.
 *
 * Issue 414: at an address that isn't this computer none of that works. There
 * it says what the owner can do, and that everybody else asks the owner; at a
 * cloud address nobody else can be.
 */
import { onMounted, ref } from 'vue';
import {
  clipboardCommands,
  type SignInHelp,
  type SignInPlace,
} from '../lib/signin';
import { t } from '../lib/session';
import { api } from '../lib/useApi';
import Button from './ui/Button.vue';

defineProps<{ place: SignInPlace }>();

const help = ref<SignInHelp | null>(null);
const failed = ref(false);
const copied = ref<string | null>(null);
const copyError = ref(false);

onMounted(async () => {
  try {
    help.value = await api.signInHelp();
  } catch {
    failed.value = true;
  }
});

async function copy(command: string) {
  copyError.value = false;
  try {
    await navigator.clipboard.writeText(command);
    copied.value = command;
  } catch {
    copied.value = null;
    copyError.value = true;
  }
}
</script>

<template>
  <div class="space-y-2 text-text-muted" data-test="token-where">
    <p v-if="place === 'elsewhere'" data-test="token-where-others">
      {{ t('signin.where.elsewhere.others') }}
    </p>
    <p v-if="help?.fromEnv" data-test="token-where-env">
      {{ t('signin.where.env') }}
    </p>
    <p
      v-else-if="place !== 'here' && (failed || help)"
      data-test="token-where-elsewhere"
    >
      {{
        t(
          help?.mode === 'plugin'
            ? 'signin.where.elsewhere.plugin'
            : 'signin.where.elsewhere.source'
        )
      }}
    </p>
    <template v-else-if="help?.mode === 'plugin'">
      <p data-test="token-where-plugin">{{ t('signin.where.plugin') }}</p>
      <a
        v-if="help.setup"
        :href="help.setup"
        class="link"
        data-test="token-where-setup"
        >{{ t('signin.where.setupLink') }}</a
      >
    </template>
    <template v-else-if="help?.tokenFile">
      <p>{{ t('signin.where.file') }}</p>
      <p class="mono text-sm text-text" data-test="token-file">
        {{ help.tokenFile }}
      </p>
      <p>{{ t('signin.where.copy') }}</p>
      <div
        v-for="c in clipboardCommands(help)"
        :key="c.os"
        class="space-y-2"
        :data-os="c.os"
        data-test="token-command"
      >
        <p
          v-if="clipboardCommands(help).length > 1"
          class="text-xs font-semibold uppercase tracking-wide"
        >
          {{ t(`signin.os.${c.os}`) }}
        </p>
        <code
          class="
            block
            mono
            text-sm text-text
            rounded-md
            border border-border
            bg-surface-subtle
            px-3
            py-2
          "
          data-test="token-command-text"
          >{{ c.command }}</code
        >
        <Button
          variant="outline"
          size="sm"
          data-test="token-command-copy"
          @click="copy(c.command)"
        >
          {{ t('signin.where.copyButton') }}
        </Button>
      </div>
      <p v-if="copied" role="status" class="text-sm" data-test="token-copied">
        {{ t('signin.where.copied') }}
      </p>
      <p
        v-if="copyError"
        role="status"
        class="text-sm"
        data-test="token-copy-failed"
      >
        {{ t('signin.where.copyFailed') }}
      </p>
    </template>
    <p v-else-if="failed || help" data-test="token-where-unknown">
      {{ t('signin.where.unknown') }}
    </p>
  </div>
</template>
