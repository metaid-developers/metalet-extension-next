<script lang="ts" setup>
import Decimal from 'decimal.js'
import { useRouter } from 'vue-router'
import { BTCAsset, MetaContractAsset } from '@/data/assets'
import { toast } from '@/components/ui/toast'
import RunesMainBtn from './RunesMainBtn.vue'
import { calcBalance } from '@/lib/formatters'
import BridgeHistory from './BridgeHistory.vue'
import { SwapType } from '@/queries/runes/swap'
import GoToMerge from '@/components/GoToMerge.vue'
import { SymbolTicker } from '@/lib/asset-symbol'
import { useBridgeFeeQuoteQuery, useBridgeInfoQuery } from '@/queries/bridge'
import { useBTCBalanceQuery, useBalanceQuery } from '@/queries/balance'
import { CoinCategory } from '@/queries/exchange-rates'
import BridgeSelectPairs from './BridgeSelectPairs.vue'
import { computed, ref, toRaw, watchEffect } from 'vue'
import { assetReqReturnType } from '@/queries/types/bridge'
import BridgeFrictionStats from './BridgeFrictionStats.vue'
import BridgeSideWithInput from './BridgeSideWithInput.vue'
import { useMetaContractAssetsQuery } from '@/queries/tokens'
import BridgePriceDisclosure from './BridgePriceDisclosure.vue'
import { Chain, ScriptType } from '@metalet/utxo-wallet-service'
import { useChainWalletsStore } from '@/stores/ChainWalletsStore'
import { QuestionMarkCircleIcon } from '@heroicons/vue/24/outline'
import { useBTCUtxosQuery, useMVCUtxosQuery } from '@/queries/utxos'
import { ArrowDownIcon, ArrowUpDownIcon, Loader2Icon, AlertCircleIcon } from 'lucide-vue-next'
import {
  BRIDGE_MINT_PAUSED_MESSAGE,
  calcMintBtcInfo,
  calcRedeemBtcInfo,
  formatSat,
  mintBtc,
  redeemBtc,
} from '@/lib/bridge-utils'
import { Protocol } from '@/lib/types/protocol'

const open = ref(false)
const router = useRouter()
const loading = ref(false)
const hasAmount = ref(false)
const hasEnough = ref(false)
const serviceFee = ref<string>()
const networkFee = ref<string>()
const totalFee = ref<string>()
const flippedControl = ref(false)
const calculatingPay = ref(false)
const token1Amount = ref<string>()
const token2Amount = ref<string>()
const moreThanThreshold = ref(false)
const lessThanThreshold = ref(false)
const currentRateFee = ref<number>()
const calculatingReceive = ref(false)
const bridgeType = ref<SwapType>('1x')
const flipped = computed(() => ['2x', 'x1'].includes(bridgeType.value))
const direction = computed<'mint' | 'redeem'>(() => (flipped.value ? 'redeem' : 'mint'))
const calculating = computed(() => calculatingPay.value || calculatingReceive.value)

const { getAddress, currentBTCWallet, currentMVCWallet } = useChainWalletsStore()

const btcAddress = getAddress(Chain.BTC)
const mvcAddress = getAddress(Chain.MVC)
const spaceSymbol = ref<SymbolTicker>('SPACE')
const selectedPair = ref<assetReqReturnType>()
const originTokenId = computed(() => selectedPair.value?.originTokenId || '')
const genesis = computed(() => selectedPair.value?.targetTokenGenesis || '')
const codeHash = computed(() => selectedPair.value?.targetTokenCodeHash || '')

const { data: btcUtxos } = useBTCUtxosQuery(btcAddress, {
  useUnconfirmed: false,
  enabled: computed(() => !!btcAddress.value),
  needRawTx: currentBTCWallet.value?.getScriptType() === ScriptType.P2PKH,
})

const { data: mvcUtxos } = useMVCUtxosQuery(mvcAddress, {
  enabled: computed(() => !!mvcAddress.value),
})

const { data: bridgePairInfo } = useBridgeInfoQuery()
const bridgePairs = computed(() => bridgePairInfo.value?.assetList.filter((item) => item.network === 'BTC'))

const { data: feeQuote } = useBridgeFeeQuoteQuery('BTC', direction, originTokenId, {
  enabled: computed(() => !!selectedPair.value),
})

const { data: balance } = useBTCBalanceQuery(btcAddress, {
  useUnconfirmed: false,
  enabled: computed(() => !!btcAddress.value),
  needRawTx: currentBTCWallet.value?.getScriptType() === ScriptType.P2PKH,
})

const { data: spaceBalance } = useBalanceQuery(mvcAddress, spaceSymbol, {
  enabled: computed(() => !!mvcAddress.value),
})

const btcAsset = computed(() => {
  if (balance.value) {
    return { ...BTCAsset, balance: toRaw(balance.value) }
  }
  return BTCAsset
})

const { data: metaContractAssets } = useMetaContractAssetsQuery(mvcAddress, {
  genesis,
  codehash: codeHash,
  enabled: computed(() => !!mvcAddress.value && !!codeHash.value && !!genesis.value),
  autoRefresh: computed(() => !!mvcAddress.value && !!codeHash.value && !!genesis.value),
})

const metaContractAsset = computed(() => {
  if (metaContractAssets.value?.length) {
    return metaContractAssets.value[0]
  } else {
    return {
      symbol: selectedPair.value?.targetSymbol,
      tokenName: selectedPair.value?.targetName,
      isNative: false,
      chain: 'mvc',
      queryable: true,
      decimal: 8,
      balance: {
        confirmed: new Decimal(0),
        unconfirmed: new Decimal(0),
        total: new Decimal(0),
      },
      contract: CoinCategory.MetaContract,
      protocol: Protocol.MetaContract,
      codeHash: codeHash.value,
      genesis: genesis.value,
      sensibleId: '',
    } as MetaContractAsset
  }
})

const sourceAmount = computed(() => {
  return bridgeType.value.includes('1') ? token1Amount.value : token2Amount.value
})

const sourceSymbol = computed(() => {
  return bridgeType.value.includes('1') ? btcAsset.value.symbol : (metaContractAsset.value?.symbol ?? '')
})

const isMintPaused = computed(() => {
  if (flipped.value) return false
  return Boolean(bridgePairInfo.value?.mintPaused || selectedPair.value?.isEnableMint === false)
})

const mintPausedText = computed(() => {
  return bridgePairInfo.value?.mintPausedMessage || BRIDGE_MINT_PAUSED_MESSAGE
})

const serviceFeeSummary = computed(() => {
  if (!flipped.value) {
    const sats = Number(feeQuote.value?.btcFeeSats ?? 800)
    return `${formatSat(sats, 8)} BTC`
  }
  const mvcSats = Number(feeQuote.value?.mvcFeeSats ?? 50000)
  const btcSats = Number(feeQuote.value?.btcFeeSats ?? 880)
  return `${formatSat(mvcSats, 8)} SPACE + ${formatSat(btcSats, 8)} BTC`
})

/**
 * Dual-chain native coin balance validation:
 * - Mint: checks BTC covers principal + BTC bridge fee + BTC miner fee (0 SPACE allowed).
 * - Redeem: checks WBTC balance AND SPACE balance AND BTC balance!
 */
const gasWarningMessage = computed(() => {
  if (!sourceAmount.value || Number(sourceAmount.value) <= 0) return ''
  const availBtcSats = balance.value?.total ? Number(balance.value.total.toFixed(0)) : 0
  const availSpaceSats = spaceBalance.value?.total ? Number(spaceBalance.value.total.toFixed(0)) : 0
  const btcRate = Math.max(
    1,
    Math.ceil(Number(currentRateFee.value || feeQuote.value?.btcFeeRate || bridgePairInfo.value?.feeBtc || 2))
  )

  if (!flipped.value) {
    const principalSats = Number(sourceAmount.value)
    const bridgeFeeSats = Number(feeQuote.value?.btcFeeSats ?? 800)
    const estMinerSats = Math.ceil(180 * btcRate)
    const requiredBtc = principalSats + bridgeFeeSats + estMinerSats
    if (availBtcSats < requiredBtc) {
      return `Insufficient BTC for amount + bridge & miner fee (need ~${formatSat(requiredBtc, 8)} BTC)`
    }
    return ''
  }

  const mvcFeeSats = Number(feeQuote.value?.mvcFeeSats ?? 50000)
  const requiredSpace = mvcFeeSats + 6000
  if (availSpaceSats < requiredSpace) {
    return `Insufficient SPACE for Redeem fee: need >= ${formatSat(requiredSpace, 8)} SPACE, available ${formatSat(availSpaceSats, 8)} SPACE`
  }

  const btcFeeSats = Number(feeQuote.value?.btcFeeSats ?? 880)
  const requiredBtc = btcFeeSats + Math.ceil(150 * btcRate)
  if (availBtcSats < requiredBtc) {
    return `Insufficient BTC for Redeem payout fee: need >= ${formatSat(requiredBtc, 8)} BTC, available ${formatSat(availBtcSats, 8)} BTC`
  }

  return ''
})

const bridge = async () => {
  if (isMintPaused.value) {
    toast({ toastType: 'fail', title: mintPausedText.value })
    return
  }
  if (gasWarningMessage.value) {
    toast({ toastType: 'fail', title: gasWarningMessage.value })
    return
  }
  loading.value = true
  try {
    if (
      sourceAmount.value &&
      selectedPair.value &&
      bridgePairInfo.value &&
      currentBTCWallet.value &&
      currentMVCWallet.value &&
      metaContractAsset.value
    ) {
      const effectiveFeeRate = Number(currentRateFee.value || bridgePairInfo.value.feeBtc || 2)
      const { txId, recipient } = !flipped.value
        ? await mintBtc(
            sourceAmount.value,
            selectedPair.value.originTokenId,
            currentBTCWallet.value.getScriptType(),
            currentBTCWallet.value,
            currentMVCWallet.value,
            effectiveFeeRate
          )
        : await redeemBtc(
            sourceAmount.value,
            selectedPair.value,
            currentBTCWallet.value.getScriptType(),
            currentBTCWallet.value,
            currentMVCWallet.value,
            effectiveFeeRate
          )

      router.replace({
        name: 'SendSuccess',
        params: {
          txId,
          chain: !flipped.value ? btcAsset.value.chain : metaContractAsset.value.chain,
          symbol: !flipped.value ? btcAsset.value.symbol : metaContractAsset.value.symbol,
          amount: new Decimal(sourceAmount.value)
            .div(10 ** (!flipped.value ? btcAsset.value.decimal : metaContractAsset.value.decimal))
            .toFixed(),
          address: recipient,
          coinCategory: !flipped.value ? CoinCategory.Native : CoinCategory.MetaContract,
        },
      })
    }
  } catch (err: any) {
    toast({ toastType: 'fail', title: err?.message || String(err) })
  } finally {
    loading.value = false
  }
}

const conditions = ref<
  {
    condition: string
    message: string
    priority: number
    met: boolean
    handler?: Function
  }[]
>([
  {
    condition: 'mint-paused',
    message: BRIDGE_MINT_PAUSED_MESSAGE,
    priority: 0,
    met: false,
  },
  {
    condition: 'enter-amount',
    message: 'Enter an amount',
    priority: 1,
    met: false,
  },
  {
    condition: 'insufficient-balance',
    message: 'Insufficient balance',
    priority: 2,
    met: false,
  },
  {
    condition: 'insufficient-gas',
    message: 'Insufficient native gas fee',
    priority: 3,
    met: false,
  },
  {
    condition: 'merge-utxo',
    message: 'Please merge your utxos',
    priority: 4,
    met: false,
  },
  {
    condition: 'less-than-threshold',
    message: 'Amount too small',
    priority: 5,
    met: false,
  },
  {
    condition: 'more-than-threshold',
    message: 'Amount too large',
    priority: 6,
    met: false,
  },
])

const hasUnmet = computed(() => conditions.value.some((c) => c.met))
const unmet = computed(() => conditions.value.filter((c) => c.met).sort((a, b) => a.priority - b.priority)[0])

const flipAsset = async () => {
  flippedControl.value = !flippedControl.value

  switch (bridgeType.value) {
    case '1x':
      bridgeType.value = '2x'
      break
    case '2x':
      bridgeType.value = '1x'
      break
    case 'x1':
      bridgeType.value = '1x'
      break
    case 'x2':
      bridgeType.value = '2x'
      break
    default:
      bridgeType.value = '1x'
      break
  }

  hasAmount.value = false
  token1Amount.value = undefined
  token2Amount.value = undefined
  lessThanThreshold.value = false
  moreThanThreshold.value = false
}

watchEffect(() => {
  if (!sourceAmount.value || !bridgePairInfo.value) {
    if (!sourceAmount.value) {
      token1Amount.value = undefined
      token2Amount.value = undefined
    }
    return
  }

  calculatingReceive.value = true
  try {
    const info = !flipped.value
      ? calcMintBtcInfo(sourceAmount.value, bridgePairInfo.value, feeQuote.value, currentRateFee.value)
      : calcRedeemBtcInfo(sourceAmount.value, bridgePairInfo.value, feeQuote.value, currentRateFee.value)

    serviceFee.value = info.bridgeFee
    networkFee.value = info.minerFee
    totalFee.value = info.totalFee

    // 1:1 full amount arrival
    if (!flipped.value) {
      token2Amount.value = new Decimal(10)
        .pow(metaContractAsset.value?.decimal || 8)
        .mul(info.receiveAmount)
        .toFixed(0)
    } else {
      token1Amount.value = new Decimal(10).pow(btcAsset.value.decimal).mul(info.receiveAmount).toFixed(0)
    }
  } catch {
    if (!flipped.value) {
      token2Amount.value = undefined
    } else {
      token1Amount.value = undefined
    }
  } finally {
    calculatingReceive.value = false
  }
})

watchEffect(() => {
  conditions.value.forEach((c) => {
    if (c.condition === 'mint-paused') {
      c.met = isMintPaused.value
      c.message = mintPausedText.value
    }
    if (c.condition === 'enter-amount') {
      c.met = !sourceAmount.value || Number(sourceAmount.value) <= 0
    }
    if (c.condition === 'insufficient-balance') {
      c.met = !hasEnough.value
    }
    if (c.condition === 'insufficient-gas') {
      c.met = Boolean(gasWarningMessage.value)
      if (gasWarningMessage.value) {
        c.message = flipped.value
          ? gasWarningMessage.value.includes('SPACE')
            ? 'Insufficient SPACE for fee'
            : 'Insufficient BTC for fee'
          : 'Insufficient BTC for fee'
      }
    }
    if (c.condition === 'merge-utxo') {
      c.met = !flipped.value ? (btcUtxos.value?.length || 0) >= 50 : (mvcUtxos.value?.length || 0) >= 5
    }
    if (c.condition === 'less-than-threshold') {
      c.met = lessThanThreshold.value
    }
    if (c.condition === 'more-than-threshold') {
      c.met = moreThanThreshold.value
    }
  })
})
</script>

<template>
  <div class="flex flex-col items-center gap-y-4">
    <div class="flex flex-row-reverse w-full items-center justify-between h-8">
      <BridgeHistory protocolType="btc" :bridgeType="!flipped ? 'mint' : 'redeem'" />
      <BridgeSelectPairs :bridgePairs="bridgePairs" v-model:selectedPair="selectedPair" />
    </div>
    <div class="w-full">
      <GoToMerge v-model:open="open" />
      <BridgeSideWithInput
        :side="$t('Common.Pay')"
        v-if="!flipped"
        :asset="btcAsset"
        :calculating="calculatingPay"
        v-model:amount="token1Amount"
        @became-source="bridgeType = '1x'"
        :coinCategory="CoinCategory.Native"
        :limit-maximum="bridgePairInfo?.amountLimitMaximum"
        :limit-minimum="bridgePairInfo?.amountLimitMinimum"
        @has-amount="(_hasAmount: boolean) => (hasAmount = _hasAmount)"
        @has-enough="(_hasEnough: boolean) => (hasEnough = _hasEnough)"
        @less-than-threshold="(_lessThanThreshold: boolean) => (lessThanThreshold = _lessThanThreshold)"
        @more-than-threshold="(_moreThanThreshold: boolean) => (moreThanThreshold = _moreThanThreshold)"
      />
      <BridgeSideWithInput
        :side="$t('Common.Pay')"
        v-else-if="flipped"
        :asset="metaContractAsset"
        :calculating="calculatingPay"
        v-model:amount="token2Amount"
        @became-source="bridgeType = '2x'"
        :coinCategory="CoinCategory.MetaContract"
        :limit-maximum="bridgePairInfo?.amountLimitMaximum"
        :limit-minimum="bridgePairInfo?.amountLimitMinimum"
        @has-amount="(_hasAmount: boolean) => (hasAmount = _hasAmount)"
        @has-enough="(_hasEnough: boolean) => (hasEnough = _hasEnough)"
        @more-than-threshold="(_moreThanThreshold: boolean) => (moreThanThreshold = _moreThanThreshold)"
        @less-than-threshold="(_lessThanThreshold: boolean) => (lessThanThreshold = _lessThanThreshold)"
      />

      <div class="relative z-30 my-0.5 flex h-0 justify-center">
        <div
          class="group absolute -translate-y-1/2 rounded-xl bg-white p-1 transition-all duration-500 hover:scale-110 lg:duration-150 text-gray-line"
        >
          <ArrowDownIcon class="box-content inline h-4 w-4 rounded-lg bg-gray-soft p-2 group-hover:hidden" />

          <button
            @click="flipAsset"
            :class="[
              'box-content hidden rounded-lg bg-gray-secondary p-2 shadow-sm shadow-bridge/80 transition-all duration-500 group-hover:inline lg:duration-200',
              { 'rotate-180': flippedControl },
            ]"
          >
            <ArrowUpDownIcon class="h-4 w-4 text-bridge" />
          </button>
        </div>
      </div>

      <BridgeSideWithInput
        v-if="!flipped"
        :asset="metaContractAsset"
        :side="$t('Common.Receive')"
        v-model:amount="token2Amount"
        :calculating="calculatingReceive"
        @became-source="bridgeType = 'x2'"
        :coinCategory="CoinCategory.MetaContract"
      />

      <BridgeSideWithInput
        v-if="flipped"
        :asset="btcAsset"
        :side="$t('Common.Receive')"
        v-model:amount="token1Amount"
        :calculating="calculatingReceive"
        @became-source="bridgeType = 'x1'"
        :coinCategory="CoinCategory.Native"
      />

      <BridgePriceDisclosure
        :service-fee="serviceFee"
        :network-fee="networkFee"
        :total-fee="totalFee"
        :symbol="btcAsset.symbol"
        :calculating="calculating"
        :decimal="btcAsset.decimal"
        :token1-symbol="btcAsset.symbol"
        :token2-symbol="metaContractAsset.symbol"
        v-if="!!Number(sourceAmount) && !hasUnmet && metaContractAsset"
      />

      <BridgeFrictionStats
        @fee-rate-onchange="(_currentRateFee: number) => (currentRateFee = _currentRateFee)"
        :service-fee-summary="serviceFeeSummary"
        :limit-minimum="calcBalance(Number(bridgePairInfo?.amountLimitMinimum || 0), btcAsset.decimal, sourceSymbol)"
        :limit-maximum="calcBalance(Number(bridgePairInfo?.amountLimitMaximum || 0), btcAsset.decimal, sourceSymbol)"
      />
    </div>

    <div
      v-if="isMintPaused"
      class="flex w-full items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800"
    >
      <AlertCircleIcon class="h-4 w-4 shrink-0 text-amber-600" />
      <span>{{ mintPausedText }}</span>
    </div>

    <div
      v-if="gasWarningMessage"
      class="flex w-full items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800"
    >
      <AlertCircleIcon class="h-4 w-4 shrink-0 text-amber-600" />
      <span>{{ gasWarningMessage }}</span>
    </div>

    <RunesMainBtn class="disabled" v-if="calculating" :disabled="true">
      <Loader2Icon class="mx-auto animate-spin text-zinc-400" />
    </RunesMainBtn>
    <RunesMainBtn
      v-else-if="unmet"
      :disabled="!unmet.handler"
      :class="[!unmet?.handler && 'disabled']"
      @click="!!unmet?.handler && unmet?.handler()"
    >
      {{ unmet.message || '' }}
    </RunesMainBtn>
    <RunesMainBtn v-else-if="loading" :disabled="loading" class="disabled">Loading...</RunesMainBtn>
    <RunesMainBtn v-else @click="bridge">Bridge</RunesMainBtn>

    <RouterLink
      :to="`/settings/toolkit/${!flipped ? 'btc' : 'space'}-merge`"
      v-if="unmet?.condition === 'merge-utxo'"
      class="text-xs underline text-gray-primary flex items-center gap-x-1"
    >
      <span>Go to {{ !flipped ? 'BTC' : 'MVC' }} Merge</span>
      <QuestionMarkCircleIcon
        class="w-3.5"
        v-tooltip="'Too many UTXOs can cause transaction failures. Please use the tool to merge these UTXOs.'"
      />
    </RouterLink>
  </div>
</template>

<style lang="css" scoped>
.label {
  @apply text-sm text-gray-500;
}
</style>
