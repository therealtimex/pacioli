<script setup lang="ts">
/**
 * Issue 360: a company's passkeys, each with its device and the time it was
 * added: whoever misses their own, or finds one that nobody knows, knows
 * that the company file was changed or somebody else came in.
 */
import type { PasskeyShown } from '../lib/device';
import { when } from '../lib/format';
import { t } from '../lib/session';
import { waitingWhat } from '../lib/waitingWords';
import Badge from './ui/Badge.vue';

defineProps<{ passkeys: PasskeyShown[] }>();
const standing = (p: PasskeyShown) =>
  p.revokedAt || p.halfRevoked
    ? 'device.passkey.revoked'
    : 'device.passkey.notCounted';
</script>

<template>
  <p v-if="!passkeys.length">{{ t('device.passkeys.none') }}</p>
  <template v-else>
    <ul class="space-y-3">
      <li
        v-for="p in passkeys"
        :key="p.name"
        class="flex flex-wrap items-center justify-between gap-2"
        data-test="passkey-row"
      >
        <div class="min-w-0">
          <p class="font-medium break-words">
            {{ p.deviceName }} <span class="id">{{ p.name }}</span>
            {{ ' ' }}
            <Badge v-if="!p.counts" variant="outline">{{
              t(standing(p))
            }}</Badge>
          </p>
          <p class="text-sm text-text-muted break-words">
            {{
              t(
                p.approverCredential === 'owner'
                  ? 'passkeys.row.owner'
                  : 'passkeys.row.person',
                {
                  at: when(p.addedAt),
                  host: p.rpId,
                  who: p.approverCredential,
                }
              )
            }}
            <template v-if="p.backupEligible">{{
              t('device.passkey.copies')
            }}</template>
          </p>
        </div>
        <slot name="action" :passkey="p" />
        <details v-if="p.signed.length" class="basis-full text-sm">
          <summary>{{ t('device.passkey.signed') }}</summary>
          <ul class="space-y-1 pt-2" data-test="passkey-signed">
            <li v-for="c in p.signed" :key="c.change" class="break-words">
              {{ when(c.at) }}: {{ waitingWhat(c, t) }}
              <span class="id">{{ c.change }}</span>
            </li>
          </ul>
        </details>
      </li>
    </ul>
    <p class="text-sm">{{ t('device.passkeys.missing') }}</p>
  </template>
</template>
