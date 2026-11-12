<script lang="ts" setup>
import { CheckBadgeIcon } from '@heroicons/vue/24/solid'

import actions from '@/data/authorize-actions'
import MvcTxDetail from './components/MvcTxDetail.vue'
const action = actions.SignPartialTx

const props = defineProps<{
  params: {
    transactions?: { txComposer: string; message?: string }[]
    utxos?: { txId: string; outputIndex: number; satoshis: number }[]
  }
}>()
</script>

<template>
  <h3 class="text-base">{{ action.title }}</h3>

  <ul class="mt-6 space-y-4">
    <li v-for="(access, index) in action.description" :key="index" class="flex items-start gap-x-2">
      <CheckBadgeIcon class="h-6 w-6 text-blue-primary shrink-0" />
      <div class="text-sm text-gray-700">{{ access }}</div>
    </li>
  </ul>

  <div class="mt-6 space-y-4">
    <div v-for="(tx, index) in params?.transactions || []" :key="index" class="rounded bg-white p-2">
      <div class="label mb-1">Transaction #{{ index + 1 }}<span v-if="tx.message"> — {{ tx.message }}</span></div>
      <MvcTxDetail :tx-composer="tx.txComposer" />
    </div>

    <template v-if="params?.utxos?.length">
      <div class="label">UTXOs used for payment ({{ params.utxos.length }})</div>
      <div v-for="(utxo, index) in params.utxos" :key="index" class="value break-all">
        {{ utxo.txId }}:{{ utxo.outputIndex }} — {{ utxo.satoshis }} sats
      </div>
    </template>
  </div>
</template>
