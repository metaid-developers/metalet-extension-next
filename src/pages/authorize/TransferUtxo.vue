<script lang="ts" setup>
import { CheckBadgeIcon } from '@heroicons/vue/24/solid'

import actions from '@/data/authorize-actions'
const action = actions.TransferUtxo

const props = defineProps<{
  params: {
    recipient: string
    transferUTXOs?: { txId: string; outputIndex: number; satoshis: number }[]
    changeAddress?: string
    options?: { noBroadcast?: boolean; feeRate?: string | number }
  }
}>()
</script>

<template>
  <h3 class="text-base">{{ action.title }}</h3>

  <ul class="mt-6 space-y-4">
    <li class="flex items-start gap-x-2">
      <CheckBadgeIcon class="h-6 w-6 text-blue-primary shrink-0" />
      <div class="text-sm text-gray-700">
        Spend the specific UTXOs selected by the site and send them to the recipient below
      </div>
    </li>
  </ul>

  <div class="mt-6 space-y-2">
    <div class="label">Recipient Address</div>
    <div class="value break-all">{{ params?.recipient }}</div>

    <template v-if="params?.transferUTXOs?.length">
      <div class="label mt-4">UTXOs to spend ({{ params.transferUTXOs.length }})</div>
      <div v-for="(utxo, index) in params.transferUTXOs" :key="index" class="value break-all">
        {{ utxo.txId }}:{{ utxo.outputIndex }} — {{ utxo.satoshis }} sats
      </div>
    </template>

    <div class="label mt-4">Fee Rate</div>
    <div class="value">{{ params?.options?.feeRate ?? '(default)' }}</div>

    <div class="label mt-4">Change Address</div>
    <div class="value break-all">{{ params?.changeAddress || '(wallet default)' }}</div>
  </div>
</template>
