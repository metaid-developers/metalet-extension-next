<script lang="ts" setup>
import { computed } from 'vue'
import { summarizeMvcTx } from '@/lib/mvc-tx-summary'

const props = defineProps<{
  txComposer?: string
  txHex?: string
  inputIndex?: number
  satoshis?: number
  scriptHex?: string
  sigtype?: number
}>()

const summary = computed(() =>
  summarizeMvcTx({
    txComposer: props.txComposer,
    txHex: props.txHex,
    inputIndex: props.inputIndex,
    satoshis: props.satoshis,
    scriptHex: props.scriptHex,
    sigtype: props.sigtype,
  })
)
</script>

<template>
  <div v-if="!summary" class="text-xs text-red-500">Failed to decode transaction</div>
  <div v-else class="space-y-3">
    <div class="flex justify-between">
      <div class="label">Version</div>
      <div class="value">v{{ summary.version }}</div>
    </div>

    <div class="flex justify-between">
      <div class="label">Inputs</div>
      <div class="value">{{ summary.inputsCount }}</div>
    </div>

    <div v-if="summary.signingInput" class="rounded border border-blue-100 bg-blue-50/50 p-2 text-xs space-y-1">
      <div class="font-medium text-blue-700">Signing Input #{{ summary.signingInput.inputIndex }}</div>
      <div v-if="summary.signingInput.satoshis !== undefined" class="flex justify-between gap-2">
        <span class="text-gray-500">Input Amount</span>
        <span class="font-medium">{{ summary.signingInput.satoshis }} sats</span>
      </div>
      <div class="flex justify-between gap-2">
        <span class="text-gray-500">SigHash</span>
        <span class="break-all text-right">{{ summary.signingInput.sigtypeLabel }}</span>
      </div>
      <div>
        <div class="text-gray-500">Locking Script</div>
        <div class="break-all">{{ summary.signingInput.scriptLabel }}</div>
      </div>
    </div>

    <div>
      <div class="label mb-1">Outputs ({{ summary.outputs.length }})</div>
      <div class="space-y-2">
        <div
          v-for="output in summary.outputs"
          :key="output.index"
          class="rounded border border-gray-200 bg-white p-2 text-xs"
        >
          <div v-if="output.kind === 'op_return'">
            <div class="text-gray-500">OP_RETURN data</div>
            <div class="break-all">{{ output.data || '(binary data)' }}</div>
          </div>
          <div v-else-if="output.kind === 'contract'">
            <div class="text-gray-500">Contract Output</div>
            <div class="break-all font-medium text-indigo-700">{{ output.label }}</div>
            <div class="mt-1 text-gray-500">{{ $t('Common.Amount') }}</div>
            <div class="break-all">{{ output.satoshis }} sats</div>
          </div>
          <div v-else>
            <div class="text-gray-500">{{ $t('Common.Address') }}</div>
            <div class="break-all">{{ output.address || output.label }}</div>
            <div class="mt-1 text-gray-500">{{ $t('Common.Amount') }}</div>
            <div class="break-all">{{ output.satoshis }} sats</div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="summary.estimatedFee !== null" class="flex justify-between">
      <div class="label">Miner Fee (est.)</div>
      <div class="value">{{ summary.estimatedFee }} sats</div>
    </div>
  </div>
</template>
