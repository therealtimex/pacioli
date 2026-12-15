<script setup lang="ts">
/**
 * issue 139 (task hh5, Product/UX hh5 ask 1 Q2): card 4 of the Landlord
 * page, last: where the figures come from, to check when one looks wrong.
 * The leases (property, tenant, term, rent each period, who files, the
 * deposit as a full amount, S4-3), then the properties. One line under it
 * says leases and properties are added and changed through the agent
 * (S4-2). Read-only: the agent records them (list_leases).
 */
import { t } from '../lib/session';
import { amt, day } from '../lib/format';
import type { LandlordLease, LandlordProperty } from '../lib/landlord';
import Card from './ui/Card.vue';

const props = defineProps<{
  leases: LandlordLease[];
  properties: LandlordProperty[];
}>();
const money = (v: string) => amt(v, 'VND');
const address = (name: string) =>
  props.properties.find((p) => p.name === name)?.address ?? name;
const rentText = (l: LandlordLease) =>
  l.rentEvery > 12
    ? t('landlord.reg.rentAhead', {
        amount: money(l.rent),
        months: String(l.rentEvery),
      })
    : l.rentEvery === 1
    ? t('landlord.reg.rentMonthly', { amount: money(l.rent) })
    : t('landlord.reg.rentEvery', {
        amount: money(l.rent),
        months: String(l.rentEvery),
      });
/** A locale key never ends in .other (ui issue 23 reads it as a plural). */
const typeKey = (type: string) =>
  `landlord.reg.prop.${type === 'other' ? 'otherKind' : type}`;
const share = (p: LandlordProperty) =>
  `${new Intl.NumberFormat().format(p.ownerShare)}%`;
</script>

<template>
  <Card class="p-4 space-y-3 ll-reg" data-test="landlord-register">
    <h2 class="text-lg font-semibold">{{ t('landlord.reg.title') }}</h2>
    <p class="text-sm text-text-muted" data-test="landlord-register-agent">
      {{ t('landlord.reg.agent') }}
    </p>

    <h3 class="font-medium">{{ t('landlord.reg.leases') }}</h3>
    <table class="tbl tbl-cards tbl-cards-md" role="table">
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">{{ t('landlord.reg.lease') }}</th>
          <th role="columnheader">{{ t('landlord.reg.term') }}</th>
          <th role="columnheader" class="th-wrap">
            {{ t('landlord.reg.rent') }}
          </th>
          <th role="columnheader">{{ t('landlord.reg.files') }}</th>
          <th role="columnheader" class="num">
            {{ t('landlord.reg.deposit') }}
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr
          v-for="l in leases"
          :key="l.name"
          role="row"
          data-test="landlord-lease"
          :data-lease="l.name"
        >
          <td role="cell" class="ll-bk-lead">
            <span class="block font-medium">{{ address(l.property) }}</span>
            <span class="block text-sm text-text-muted"
              >{{ l.tenant }} ·
              {{ t(`landlord.reg.kind.${l.tenantKind}`) }}</span
            >
          </td>
          <td role="cell" :data-label="t('landlord.reg.term')">
            <span class="whitespace-nowrap">{{ day(l.fromDate) }}</span>
            –
            <span class="whitespace-nowrap">{{ day(l.toDate) }}</span>
          </td>
          <td role="cell" :data-label="t('landlord.reg.rent')">
            {{ rentText(l) }}
          </td>
          <td role="cell" :data-label="t('landlord.reg.files')">
            {{
              t(
                l.tenantFiles
                  ? 'landlord.reg.tenantFiles'
                  : 'landlord.reg.youFile'
              )
            }}
          </td>
          <td
            role="cell"
            :class="l.deposit ? 'num ll-fig' : 'cell-none'"
            :data-label="l.deposit ? t('landlord.reg.deposit') : undefined"
            data-test="landlord-lease-deposit"
          >
            {{ l.deposit ? money(l.deposit) : '' }}
          </td>
        </tr>
      </tbody>
    </table>

    <h3 class="font-medium">{{ t('landlord.reg.properties') }}</h3>
    <table class="tbl tbl-cards tbl-cards-wide" role="table">
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader">{{ t('landlord.reg.property') }}</th>
          <th role="columnheader">{{ t('landlord.reg.typeCol') }}</th>
          <th role="columnheader" class="num">
            {{ t('landlord.reg.share') }}
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        <tr
          v-for="p in properties"
          :key="p.name"
          role="row"
          data-test="landlord-property"
          :data-property="p.name"
        >
          <td role="cell" class="ll-bk-lead">
            <span class="block font-medium">{{ p.name }}</span>
            <span class="block text-sm text-text-muted">{{ p.address }}</span>
            <span class="block text-sm text-text-muted">{{
              p.ward ? `${p.ward} · ${p.province}` : p.province
            }}</span>
          </td>
          <td role="cell" :data-label="t('landlord.reg.typeCol')">
            {{ t(typeKey(p.propertyType)) }}
          </td>
          <td role="cell" class="num" :data-label="t('landlord.reg.share')">
            {{ share(p) }}
          </td>
        </tr>
      </tbody>
    </table>
  </Card>
</template>
