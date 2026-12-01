<script lang="ts" setup>
import Decimal from 'decimal.js'
import { useRouter } from 'vue-router'
import RunesMainBtn from './RunesMainBtn.vue'
import { toast } from '@/components/ui/toast'
import { Protocol } from '@/lib/types/protocol'
import { SwapType } from '@/queries/runes/swap'
import BridgeHistory from './BridgeHistory.vue'
import { SymbolTicker } from '@/lib/asset-symbol'
import { computed, ref, watchEffect } from 'vue'
import { Chain, ScriptType } from '@metalet/utxo-wallet-service'
import { useBridgeFeeQuoteQuery, useBridgeInfoQuery } from '@/queries/bridge'
import { useBTCBalanceQuery, useBalanceQuery } from '@/queries/balance'
import { useMRC20DetailQuery } from '@/queries/mrc20'
import { CoinCategory } from '@/queries/exchange-rates'
import BridgeSideWithInput from './BridgeSideWithInput.vue'
import BridgeFrictionStats from './BridgeFrictionStats.vue'
import { assetReqReturnType } from '@/queries/types/bridge'
import { useMetaContractAssetsQuery } from '@/queries/tokens'
import { MetaContractAsset, MRC20Asset } from '@/data/assets'
import BridgePriceDisclosure from './BridgePriceDisclosure.vue'
import { useChainWalletsStore } from '@/stores/ChainWalletsStore'
import BridgeSelectPairs from './BridgeSelectPairs.vue'
import { ArrowDownIcon, ArrowUpDownIcon, Loader2Icon, AlertCircleIcon } from 'lucide-vue-next'
import {
  BRIDGE_MINT_PAUSED_MESSAGE,
  calcMintMRC20Info,
  calcRedeemMrc20Info,
  formatSat,
  mintMrc20,
  redeemMrc20,
} from '@/lib/bridge-utils'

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
const currentRateFee = ref<number>()
const moreThanThreshold = ref(false)
const lessThanThreshold = ref(false)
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
const mrc20Id = computed(() => selectedPair.value?.originTokenId || '')
const genesis = computed(() => selectedPair.value?.targetTokenGenesis || '')
const codeHash = computed(() => selectedPair.value?.targetTokenCodeHash || '')

const { data: bridgePairInfo } = useBridgeInfoQuery()

const { data: feeQuote } = useBridgeFeeQuoteQuery('MRC20', direction, mrc20Id, {
  enabled: computed(() => !!selectedPair.value),
})

const { data: btcBalance } = useBTCBalanceQuery(btcAddress, {
  useUnconfirmed: false,
  enabled: computed(() => !!btcAddress.value),
  needRawTx: currentBTCWallet.value?.getScriptType() === ScriptType.P2PKH,
})

const { data: spaceBalance } = useBalanceQuery(mvcAddress, spaceSymbol, {
  enabled: computed(() => !!mvcAddress.value),
})

const { data: _mrc20Asset } = useMRC20DetailQuery(btcAddress, mrc20Id, {
  enabled: computed(() => !!btcAddress.value && !!mrc20Id.value),
})

const mrc20Asset = computed(
  () =>
    _mrc20Asset.value ||
    ({
      symbol: selectedPair.value?.originSymbol,
      tokenName: selectedPair.value?.originName,
      isNative: false,
      chain: 'btc',
      queryable: true,
      decimal: selectedPair.value?.decimals ?? 8,
      balance: {
        confirmed: new Decimal(0),
        unconfirmed: new Decimal(0),
        total: new Decimal(0),
      },
      contract: CoinCategory.MRC20,
      protocol: Protocol.MRC20,
      mrc20Id: mrc20Id.value,
      deployAddress: '',
      deployName: '',
      deployAvatar: '',
    } as MRC20Asset)
)

// Price-decoupled filtering: show all online MRC20 pairs regardless of external price!
const bridgePairs = computed(() => bridgePairInfo.value?.assetList.filter((item) => item.network === 'MRC20'))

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
    const targetDec = selectedPair.value
      ? Math.max(0, selectedPair.value.decimals - selectedPair.value.trimDecimals)
      : 8
    return {
      symbol: selectedPair.value?.targetSymbol,
      tokenName: selectedPair.value?.targetName,
      isNative: false,
      chain: 'mvc',
      queryable: true,
      decimal: targetDec,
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
  return bridgeType.value.includes('1') ? mrc20Asset.value.symbol : (metaContractAsset.value?.symbol ?? '')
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
    const sats = Number(feeQuote.value?.btcFeeSats ?? 1000)
    return `${formatSat(sats, 8)} BTC`
  }
  const mvcSats = Number(feeQuote.value?.mvcFeeSats ?? 50000)
  const btcSats = Number(feeQuote.value?.btcFeeSats ?? 2066)
  return `${formatSat(mvcSats, 8)} SPACE + ${formatSat(btcSats, 8)} BTC`
})

/**
 * Dual-chain native coin balance validation:
 * - MRC20 Mint: checks BTC covers BTC bridge fee + Commit/Reveal postage & miner fee (0 SPACE allowed).
 * - MRC20 Redeem: checks MetaContract balance AND SPACE balance AND BTC balance!
 */
const gasWarningMessage = computed(() => {
  if (!sourceAmount.value || Number(sourceAmount.value) <= 0) return ''
  const availBtcSats = btcBalance.value?.total ? Number(btcBalance.value.total.toFixed(0)) : 0
  const availSpaceSats = spaceBalance.value?.total ? Number(spaceBalance.value.total.toFixed(0)) : 0
  const btcRate = Math.max(
    1,
    Math.ceil(Number(currentRateFee.value || feeQuote.value?.btcFeeRate || bridgePairInfo.value?.feeBtc || 2))
  )

  if (!flipped.value) {
    const bridgeFeeSats = Number(feeQuote.value?.btcFeeSats ?? 1000)
    const requiredBtc = bridgeFeeSats + 546 + Math.ceil(320 * btcRate)
    if (availBtcSats < requiredBtc) {
      return `Insufficient BTC for bridge & commit/reveal fee: need ~${formatSat(requiredBtc, 8)} BTC, available ${formatSat(availBtcSats, 8)} BTC`
    }
    return ''
  }

  const mvcFeeSats = Number(feeQuote.value?.mvcFeeSats ?? 50000)
  const requiredSpace = mvcFeeSats + 6000
  if (availSpaceSats < requiredSpace) {
    return `Insufficient SPACE for Redeem fee: need >= ${formatSat(requiredSpace, 8)} SPACE, available ${formatSat(availSpaceSats, 8)} SPACE`
  }

  const btcFeeSats = Number(feeQuote.value?.btcFeeSats ?? 2066)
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
        ? await mintMrc20(
            sourceAmount.value,
            selectedPair.value,
            currentBTCWallet.value.getScriptType(),
            currentBTCWallet.value,
            currentMVCWallet.value,
            effectiveFeeRate
          )
        : await redeemMrc20(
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
          chain: !flipped.value ? mrc20Asset.value.chain : metaContractAsset.value.chain,
          symbol: !flipped.value ? mrc20Asset.value.symbol : metaContractAsset.value.symbol,
          amount: new Decimal(sourceAmount.value)
            .div(10 ** (!flipped.value ? mrc20Asset.value.decimal : metaContractAsset.value.decimal))
            .toFixed(),
          address: recipient,
          coinCategory: !flipped.value ? CoinCategory.MRC20 : CoinCategory.MetaContract,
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
    condition: 'less-than-threshold',
    message: 'Amount too small',
    priority: 4,
    met: false,
  },
  {
    condition: 'more-than-threshold',
    message: 'Amount too large',
    priority: 5,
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
  if (!sourceAmount.value || !bridgePairInfo.value || !selectedPair.value) {
    if (!sourceAmount.value) {
      token1Amount.value = undefined
      token2Amount.value = undefined
    }
    return
  }

  calculatingReceive.value = true
  try {
    if (!flipped.value) {
      const info = calcMintMRC20Info(
        sourceAmount.value,
        bridgePairInfo.value,
        selectedPair.value,
        feeQuote.value,
        currentRateFee.value
      )
      serviceFee.value = info.bridgeFee
      networkFee.value = info.minerFee
      totalFee.value = info.totalFee

      token2Amount.value = new Decimal(10)
        .pow(metaContractAsset.value!.decimal)
        .mul(info.receiveAmount)
        .toFixed(0)
    } else {
      const info = calcRedeemMrc20Info(
        sourceAmount.value,
        bridgePairInfo.value,
        selectedPair.value,
        feeQuote.value,
        currentRateFee.value
      )
      serviceFee.value = info.bridgeFee
      networkFee.value = info.minerFee
      totalFee.value = info.totalFee

      token1Amount.value = new Decimal(10)
        .pow(mrc20Asset.value!.decimal)
        .mul(info.receiveAmount)
        .toFixed(0)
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
      <BridgeHistory protocolType="mrc20" :bridgeType="!flipped ? 'mint' : 'redeem'" />
      <BridgeSelectPairs :bridgePairs="bridgePairs" v-model:selectedPair="selectedPair" />
    </div>
    <div class="w-full">
      <BridgeSideWithInput
        v-if="!flipped"
        :asset="mrc20Asset"
        :side="$t('Common.Pay')"
        :calculating="calculatingPay"
        v-model:amount="token1Amount"
        @became-source="bridgeType = '1x'"
        :coinCategory="CoinCategory.MRC20"
        @has-amount="(_hasAmount: boolean) => (hasAmount = _hasAmount)"
        @has-enough="(_hasEnough: boolean) => (hasEnough = _hasEnough)"
        @less-than-threshold="(_lessThanThreshold: boolean) => (lessThanThreshold = _lessThanThreshold)"
        @more-than-threshold="(_moreThanThreshold: boolean) => (moreThanThreshold = _moreThanThreshold)"
      />
      <BridgeSideWithInput
        v-else-if="flipped"
        :side="$t('Common.Pay')"
        :asset="metaContractAsset"
        :calculating="calculatingPay"
        v-model:amount="token2Amount"
        @became-source="bridgeType = '2x'"
        :coinCategory="CoinCategory.MetaContract"
        @has-amount="(_hasAmount: boolean) => (hasAmount = _hasAmount)"
        @has-enough="(_hasEnough: boolean) => (hasEnough = _hasEnough)"
        @less-than-threshold="(_lessThanThreshold: boolean) => (lessThanThreshold = _lessThanThreshold)"
        @more-than-threshold="(_moreThanThreshold: boolean) => (moreThanThreshold = _moreThanThreshold)"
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
            <ArrowUpDownIcon class="h-4 w-4" />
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
        :asset="mrc20Asset"
        :side="$t('Common.Receive')"
        v-model:amount="token1Amount"
        :calculating="calculatingReceive"
        @became-source="bridgeType = 'x1'"
        :coinCategory="CoinCategory.MRC20"
      />

      <BridgePriceDisclosure
        :symbol="sourceSymbol"
        :service-fee="serviceFee"
        :network-fee="networkFee"
        :total-fee="totalFee"
        :calculating="calculating"
        :decimal="selectedPair?.decimals"
        :token1-symbol="mrc20Asset!.symbol"
        :token2-symbol="metaContractAsset.symbol"
        v-if="!!Number(sourceAmount) && !hasUnmet && metaContractAsset"
      />

      <BridgeFrictionStats
        @fee-rate-onchange="(_currentRateFee: number) => (currentRateFee = _currentRateFee)"
        :service-fee-summary="serviceFeeSummary"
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

    <RunesMainBtn v-else-if="loading" :disabled="loading" :class="['disabled']">Loading...</RunesMainBtn>

    <RunesMainBtn v-else @click="bridge">Bridge</RunesMainBtn>
  </div>
</template>

<style lang="css" scoped>
.label {
  @apply text-sm text-gray-500;
}
</style>
