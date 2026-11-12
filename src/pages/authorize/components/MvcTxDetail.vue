<script lang="ts" setup>
import { computed } from 'vue'
import { Buffer } from 'buffer'
import { TxComposer } from 'meta-contract'

const props = defineProps<{
  txComposer: string
}>()

const tx = computed(() => {
  try {
    return TxComposer.deserialize(props.txComposer).getTx()
  } catch (e) {
    return null
  }
})

function isOpReturn(script: any): boolean {
  try {
    return !!(script?.isDataOut?.() || script?.isSafeDataOut?.())
  } catch (e) {
    return false
  }
}

function outputAddress(script: any): string {
  try {
    if (isOpReturn(script)) return ''
    return script?.toAddress?.().toString() || ''
  } catch (e) {
    return ''
  }
}

// 提取 OP_RETURN 数据内容的可读预览
function opReturnPreview(script: any): string {
  try {
    const chunks = script?.chunks || []
    const parts = chunks
      .filter((c: any) => c.buf && c.buf.length)
      .map((c: any) => Buffer.from(c.buf).toString('utf-8'))
      .filter((s: string) => /^[\x20-\x7e\s\u4e00-\u9fa5]*$/.test(s))
    return parts.join(' | ')
  } catch (e) {
    return ''
  }
}

const outputs = computed(() => {
  const t = tx.value
  if (!t) return []
  return (t.outputs || []).map((output: any, index: number) => ({
    index,
    satoshis: output.satoshis,
    address: outputAddress(output.script),
    isOpReturn: isOpReturn(output.script),
    data: opReturnPreview(output.script),
  }))
})

const inputsCount = computed(() => tx.value?.inputs?.length ?? 0)

// 所有输入都带 prev output 时才能估算手续费
const estimatedFee = computed(() => {
  const t = tx.value
  if (!t) return null
  const inputs = t.inputs || []
  if (inputs.some((i: any) => !i.output)) return null
  const totalIn = inputs.reduce((acc: number, i: any) => acc + i.output.satoshis, 0)
  const totalOut = (t.outputs || []).reduce((acc: number, o: any) => acc + o.satoshis, 0)
  const fee = totalIn - totalOut
  return fee >= 0 ? fee : null
})
</script>

<template>
  <div v-if="!tx" class="text-xs text-red-500">Failed to decode transaction</div>
  <div v-else class="space-y-3">
    <div class="flex justify-between">
      <div class="label">Inputs</div>
      <div class="value">{{ inputsCount }}</div>
    </div>

    <div>
      <div class="label mb-1">Outputs</div>
      <div class="space-y-2">
        <div
          v-for="output in outputs"
          :key="output.index"
          class="rounded border border-gray-200 bg-white p-2 text-xs"
        >
          <div v-if="output.isOpReturn">
            <div class="text-gray-500">OP_RETURN data</div>
            <div class="break-all">{{ output.data || '(binary data)' }}</div>
          </div>
          <div v-else>
            <div class="text-gray-500">{{ $t('Common.Address') }}</div>
            <div class="break-all">{{ output.address || '(unrecognized script)' }}</div>
            <div class="mt-1 text-gray-500">{{ $t('Common.Amount') }}</div>
            <div class="break-all">{{ output.satoshis }} sats</div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="estimatedFee !== null" class="flex justify-between">
      <div class="label">Miner Fee (est.)</div>
      <div class="value">{{ estimatedFee }} sats</div>
    </div>
  </div>
</template>
