<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Chain } from '@metalet/utxo-wallet-service'
import { getMetaFileUrlCandidates } from '@/lib/mrc721'

const props = withDefaults(
  defineProps<{
    src?: string
    candidates?: string[]
    chain?: Chain | string
    alt?: string
    imgClass?: string
  }>(),
  {
    alt: '',
    imgClass: 'w-full h-full object-contain',
  }
)

const resolvedCandidates = computed(() => {
  if (props.candidates && props.candidates.length > 0) {
    return props.candidates
  }
  return getMetaFileUrlCandidates(props.src, { chain: props.chain })
})

const candidateIndex = ref(0)
const exhausted = ref(false)

watch(
  resolvedCandidates,
  () => {
    candidateIndex.value = 0
    exhausted.value = false
  },
  { immediate: true }
)

const activeUrl = computed(() => {
  if (exhausted.value) return ''
  return resolvedCandidates.value[candidateIndex.value] || ''
})

const handleError = () => {
  if (candidateIndex.value + 1 < resolvedCandidates.value.length) {
    candidateIndex.value += 1
  } else {
    exhausted.value = true
  }
}
</script>

<template>
  <img v-if="activeUrl" :src="activeUrl" :alt="alt" :class="imgClass" @error="handleError" />
  <slot v-else name="fallback" />
</template>
