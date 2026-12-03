<script setup lang="ts">
import { computed } from 'vue'
import { Chain } from '@metalet/utxo-wallet-service'
import BTCNetworkLogo from '@/assets/icons-v3/network_btc.svg'
import MVCNetworkLogo from '@/assets/icons-v3/network_mvc.svg'
import DOGENetworkLogo from '@/assets/icons-v3/network_doge.svg'

const props = withDefaults(
  defineProps<{
    chain?: Chain | string
    variant?: 'pill' | 'corner'
    size?: 'xs' | 'sm'
  }>(),
  {
    variant: 'pill',
    size: 'sm',
  }
)

const normalizedChain = computed(() => String(props.chain || 'btc').trim().toLowerCase())

const label = computed(() => {
  if (normalizedChain.value === 'mvc') return 'MVC'
  if (normalizedChain.value === 'doge') return 'DOGE'
  return 'BTC'
})

const badgeClasses = computed(() => {
  if (props.variant === 'corner') {
    if (normalizedChain.value === 'mvc') {
      return 'bg-[#2563EB]/90 text-white shadow-sm backdrop-blur-[2px]'
    }
    if (normalizedChain.value === 'doge') {
      return 'bg-[#C2A633]/90 text-white shadow-sm backdrop-blur-[2px]'
    }
    return 'bg-[#F7931A]/95 text-white shadow-sm backdrop-blur-[2px]'
  }

  if (normalizedChain.value === 'mvc') {
    return 'bg-[#EEF2FF] text-[#2563EB] border border-[#BFDBFE]'
  }
  if (normalizedChain.value === 'doge') {
    return 'bg-[#FEF9E7] text-[#A17E1A] border border-[#FDE68A]'
  }
  return 'bg-[#FFF4E5] text-[#D97706] border border-[#FDE68A]'
})

const sizeClasses = computed(() => {
  if (props.size === 'xs') {
    return 'px-1.5 py-0.5 text-[10px] leading-none gap-0.5'
  }
  return 'px-2 py-0.5 text-xs leading-tight gap-1'
})

const iconSizeClass = computed(() => (props.size === 'xs' ? 'size-3 shrink-0' : 'size-3.5 shrink-0'))
</script>

<template>
  <span
    :title="`${label} Network`"
    :class="[
      'inline-flex items-center rounded-full font-semibold tracking-wide select-none whitespace-nowrap',
      badgeClasses,
      sizeClasses,
    ]"
  >
    <MVCNetworkLogo v-if="normalizedChain === 'mvc'" :class="[iconSizeClass, variant === 'corner' ? 'rounded-full bg-white/90 p-[1px]' : '']" />
    <DOGENetworkLogo v-else-if="normalizedChain === 'doge'" :class="[iconSizeClass, variant === 'corner' ? 'rounded-full bg-white/90 p-[1px]' : '']" />
    <BTCNetworkLogo v-else :class="[iconSizeClass, variant === 'corner' ? 'rounded-full bg-white/90 p-[1px]' : '']" />
    <span>{{ label }}</span>
  </span>
</template>
