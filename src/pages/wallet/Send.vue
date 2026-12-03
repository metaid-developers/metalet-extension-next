<script lang="ts" setup>
import Decimal from 'decimal.js'
import { addSafeUtxo } from '@/lib/utxo'
import { allAssets } from '@/data/assets'
import { ref, computed, watch } from 'vue'
import { Transaction } from 'bitcoinjs-lib'
import { getSafeSpendableBtcUtxos, useSafeSpendableBtcUtxosQuery } from '@/queries/utxos'
import {
  MIN_BTC_SEND_AMOUNT_SATS,
  buildAndSignBtcSendTx,
  calculateMaxSendableBtc,
  formatSatsToBtcString,
} from '@/lib/btc-send'
import { useRoute, useRouter } from 'vue-router'
import { broadcastTx } from '@/queries/transaction'
import { useIconsStore } from '@/stores/IconsStore'
import { useBalanceQuery } from '@/queries/balance'
import { useQueryClient } from '@tanstack/vue-query'
import LoadingIcon from '@/components/LoadingIcon.vue'
import { type SymbolTicker } from '@/lib/asset-symbol'
import { prettifyBalanceFixed } from '@/lib/formatters'
import { CoinCategory } from '@/queries/exchange-rates'
import type { TransactionResult } from '@/global-types'
import { useChainWalletsStore } from '@/stores/ChainWalletsStore'
import { QuestionMarkCircleIcon } from '@heroicons/vue/24/outline'
import TransactionResultModal from './components/TransactionResultModal.vue'
import { Chain, ScriptType, getAddressFromScript } from '@metalet/utxo-wallet-service'
import { AssetLogo, Divider, FlexBox, FeeRateSelector, Button, LoadingText, MVCFeeRateSelector, DOGEFeeRateSelector } from '@/components'
import { Drawer, DrawerClose, DrawerContent, DrawerFooter, DrawerHeader } from '@/components/ui/drawer'
import { sleep } from '@/lib/helpers'
import { fetchDogeUtxos, broadcastDogeTx } from '@/queries/doge'
import DogeLogo from '@/assets/icons-v3/doge.svg?url'

const route = useRoute()
const recipient = ref('')
const error = ref<Error>()
const router = useRouter()
const cost = ref<number>()
const txHex = ref<string>()
const totalFee = ref<number>()
const queryClient = useQueryClient()
const currentRateFee = ref<number>()
const currentMVCRateFee = ref<number>()
const isOpenConfirmModal = ref(false)
const transactionResult = ref<TransactionResult>()
const address = ref(route.params.address as string)
const symbol = ref(route.params.symbol as SymbolTicker)
const asset = computed(() => allAssets.find((asset) => asset.symbol === symbol.value)!)

const { getIcon } = useIconsStore()
const logo = computed(() => {
  if (route.params.symbol === 'DOGE') {
    return DogeLogo
  }
  return getIcon(CoinCategory.Native, route.params.symbol as SymbolTicker) || ''
})

const { currentBTCWallet, currentDOGEWallet, initMvcWallet, updateWallet, getAddress } = useChainWalletsStore()
const dogeAddress = getAddress(Chain.DOGE)

// Initialize DOGE wallet if needed
if (symbol.value === 'DOGE') {
  updateWallet(Chain.DOGE)
}

// amount
const amount = ref<string | number>()
const isMaxMode = ref(false)
const isMaxLoading = ref(false)

const amountInSats = computed(() => {
  if (amount.value !== undefined && amount.value !== null && amount.value !== '') {
    try {
      const dec = new Decimal(amount.value)
      if (dec.isFinite() && dec.gt(0)) {
        return dec.mul(10 ** asset.value.decimal)
      }
    } catch {
      return new Decimal(0)
    }
  }
  return new Decimal(0)
})

// balance
const balanceQueryEnabled = computed(() => {
  return !asset.value.balance && !!address.value && !!symbol.value
})

const { data: balanceData } = useBalanceQuery(address, symbol, { enabled: balanceQueryEnabled })

const balance = computed(() => {
  if (balanceData.value) {
    return new Decimal(balanceData.value.total).div(10 ** asset.value.decimal).toNumber()
  }
})

// BTC safe spendable UTXOs (excludes <1000 sat carriers, inscriptions, BRC20/Runes/Pins, and explicit MRC20 outpoints)
const safeBtcUtxosEnabled = computed(() => asset.value?.chain === 'btc' && !!address.value)
const {
  data: safeBtcUtxos,
  refetch: refetchSafeBtcUtxos,
} = useSafeSpendableBtcUtxosQuery(address, {
  needRawTx: false,
  useUnconfirmed: true,
  enabled: safeBtcUtxosEnabled,
})

const btcMaxEstimate = computed(() => {
  if (
    asset.value?.chain !== 'btc' ||
    !currentBTCWallet.value ||
    !currentRateFee.value ||
    currentRateFee.value <= 0 ||
    !safeBtcUtxos.value
  ) {
    return undefined
  }
  return calculateMaxSendableBtc({
    utxos: safeBtcUtxos.value,
    scriptType: currentBTCWallet.value.getScriptType(),
    feeRate: currentRateFee.value,
    recipientAddress: recipient.value,
    network: currentBTCWallet.value.getNetwork(),
  })
})

const maxInputValue = computed(() => {
  if (asset.value?.chain === 'btc') {
    if (btcMaxEstimate.value !== undefined) {
      return new Decimal(btcMaxEstimate.value.maxSendableSats).div(1e8).toNumber()
    }
    return undefined
  }
  if (balanceData.value?.confirmed !== undefined) {
    return new Decimal(balanceData.value.confirmed).div(10 ** asset.value.decimal).toNumber()
  }
  return undefined
})

const onAmountManualInput = () => {
  isMaxMode.value = false
}

const handleFillMaxBtc = async () => {
  if (asset.value?.chain !== 'btc' || isMaxLoading.value) return
  if (!currentRateFee.value || currentRateFee.value <= 0) {
    transactionResult.value = {
      status: 'warning',
      message: 'Please select fee rate.',
    }
    isOpenResultModal.value = true
    return
  }
  if (!currentBTCWallet.value) {
    transactionResult.value = {
      status: 'warning',
      message: 'BTC wallet is not ready.',
    }
    isOpenResultModal.value = true
    return
  }

  isMaxLoading.value = true
  try {
    const res = await refetchSafeBtcUtxos()
    if (res.error && !safeBtcUtxos.value) {
      throw res.error
    }
    const utxos = res.data ?? safeBtcUtxos.value ?? []
    const maxResult = calculateMaxSendableBtc({
      utxos,
      scriptType: currentBTCWallet.value.getScriptType(),
      feeRate: currentRateFee.value,
      recipientAddress: recipient.value,
      network: currentBTCWallet.value.getNetwork(),
    })

    if (maxResult.maxSendableSats < MIN_BTC_SEND_AMOUNT_SATS) {
      isMaxMode.value = false
      transactionResult.value = {
        status: 'warning',
        message: 'Insufficient available balance to cover minimum transfer amount (0.00001 BTC) and network fee.',
      }
      isOpenResultModal.value = true
      return
    }

    isMaxMode.value = true
    amount.value = formatSatsToBtcString(maxResult.maxSendableSats)
  } catch (err) {
    console.error('Error calculating max BTC transfer amount:', err)
    transactionResult.value = {
      status: 'failed',
      message: err instanceof Error ? err.message : String(err),
    }
    isOpenResultModal.value = true
  } finally {
    isMaxLoading.value = false
  }
}

// Keep max amount synced when user changes fee rate or recipient address while in Max mode
watch(btcMaxEstimate, (estimate) => {
  if (!isMaxMode.value || asset.value?.chain !== 'btc') return
  if (estimate && estimate.maxSendableSats >= MIN_BTC_SEND_AMOUNT_SATS) {
    amount.value = formatSatsToBtcString(estimate.maxSendableSats)
  } else if (currentRateFee.value && currentRateFee.value > 0 && safeBtcUtxos.value) {
    isMaxMode.value = false
    amount.value = undefined
  }
})

// btn disabled
const btnDisabled = computed(() => {
  return (
    !recipient.value ||
    amountInSats.value.lte(0) ||
    operationLock.value ||
    ((asset.value.chain === 'btc' || asset.value.chain === 'doge') && (!currentRateFee.value || currentRateFee.value <= 0))
  )
})

const popConfirm = async (retryTimes = 0) => {
  if (!recipient.value?.trim()) {
    transactionResult.value = {
      status: 'warning',
      message: "Please input recipient's address.",
    }
    isOpenResultModal.value = true
    return
  }
  if (amount.value === undefined || amount.value === null || amount.value === '' || amountInSats.value.lte(0)) {
    transactionResult.value = {
      status: 'warning',
      message: 'Please enter the amount.',
    }
    isOpenResultModal.value = true
    return
  }
  if ((asset.value.chain === 'btc' || asset.value.chain === 'doge') && (!currentRateFee.value || currentRateFee.value <= 0)) {
    transactionResult.value = {
      status: 'warning',
      message: 'Please select fee rate.',
    }
    isOpenResultModal.value = true
    return
  }
  // <1000 聪的输出会被钱包侧的铭文载体保护规则冻结，收款方将无法花费；1000 聪整可转
  if (asset.value.chain === 'btc' && amountInSats.value.lt(MIN_BTC_SEND_AMOUNT_SATS)) {
    transactionResult.value = {
      status: 'warning',
      message: 'Minimum amount is 0.00001 BTC (1000 sats).',
    }
    isOpenResultModal.value = true
    return
  }
  if (asset.value.chain === 'btc' && !amountInSats.value.isInteger()) {
    transactionResult.value = {
      status: 'warning',
      message: 'BTC amount cannot have more than 8 decimal places.',
    }
    isOpenResultModal.value = true
    return
  }

  operationLock.value = true
  if (symbol.value === 'BTC') {
    if (address.value !== currentBTCWallet.value!.getAddress()) {
      transactionResult.value = {
        status: 'warning',
        message: 'You are not the owner of this address.',
      }
      isOpenResultModal.value = true
      operationLock.value = false
      return
    }
    try {
      const needRawTx = currentBTCWallet.value!.getScriptType() === ScriptType.P2PKH
      const utxos = await getSafeSpendableBtcUtxos(address.value, needRawTx, true)

      const maxResult = calculateMaxSendableBtc({
        utxos,
        scriptType: currentBTCWallet.value!.getScriptType(),
        feeRate: currentRateFee.value!,
        recipientAddress: recipient.value.trim(),
        network: currentBTCWallet.value!.getNetwork(),
      })

      // 余额预检查需包含手续费：可花费安全 UTXO 总额必须覆盖 金额+矿工费
      if (amountInSats.value.gt(maxResult.maxSendableSats)) {
        transactionResult.value = {
          status: 'warning',
          message: 'Insufficient balance (including fee).',
        }
        isOpenResultModal.value = true
        operationLock.value = false
        return
      }

      const { fee, rawTx } = buildAndSignBtcSendTx({
        wallet: currentBTCWallet.value!,
        utxos,
        recipient: recipient.value.trim(),
        amountSats: amountInSats.value.toNumber(),
        feeRate: currentRateFee.value!,
      })
      cost.value = amountInSats.value.add(fee).toNumber()
      txHex.value = rawTx
      totalFee.value = Number(fee)
      isOpenConfirmModal.value = true
    } catch (error) {
      console.error('Error in BTC transaction:', error)
      transactionResult.value = {
        status: 'failed',
        message: error instanceof Error ? error.message : String(error),
      }
      isOpenResultModal.value = true
    } finally {
      operationLock.value = false
    }
  } else if (symbol.value === 'DOGE') {
    // DOGE transfer logic
    if (!currentDOGEWallet.value) {
      await updateWallet(Chain.DOGE)
    }
    if (address.value !== dogeAddress.value) {
      transactionResult.value = {
        status: 'warning',
        message: 'You are not the owner of this address.',
      }
      isOpenResultModal.value = true
      operationLock.value = false
      return
    }
    // Minimum transfer amount: 0.01 DOGE = 1,000,000 satoshis
    const MIN_DOGE_TRANSFER = 1000000
    if (amountInSats.value.lt(MIN_DOGE_TRANSFER)) {
      transactionResult.value = {
        status: 'warning',
        message: 'Minimum transfer amount is 0.01 DOGE',
      }
      isOpenResultModal.value = true
      operationLock.value = false
      return
    }
    try {
      // Fetch UTXOs with raw transaction data (required for P2PKH signing)
      const utxos = await fetchDogeUtxos(address.value, true)
      const feeRate = currentRateFee.value || 1000000 // DOGE default fee rate (0.01 DOGE/KB)

      const { rawTx, fee } = await currentDOGEWallet.value!.signTransaction({
        utxos,
        outputs: [{ address: recipient.value.trim(), satoshis: amountInSats.value.toNumber() }],
        feeRate,
      })

      cost.value = amountInSats.value.add(fee).toNumber()
      txHex.value = rawTx
      totalFee.value = fee
      isOpenConfirmModal.value = true
    } catch (error: any) {
      console.error('Error in DOGE transaction:', error)
      transactionResult.value = {
        status: 'failed',
        message: error.message || String(error),
      }
      isOpenResultModal.value = true
    } finally {
      operationLock.value = false
    }
  } else {
    const walletInstance = initMvcWallet(currentMVCRateFee.value!)
    const sentRes = await walletInstance
      .send(recipient.value, amountInSats.value.toNumber(), { noBroadcast: true })
      .catch(async (err: any) => {
        if (err.message.indexOf(`null (reading 'list')`) > -1 && retryTimes < 3) {
          console.warn('Retrying MVC transaction with default fee rate...')
          await sleep(5000)
          return popConfirm(++retryTimes)
        }
        operationLock.value = false
        isOpenConfirmModal.value = false
        transactionResult.value = {
          status: 'failed',
          message: err.message.indexOf(`null (reading 'list')`) > -1 ? 'The service is currently busy. Please try again later.' : err.message,
        }
        isOpenResultModal.value = true
      })
    if (sentRes) {
      const fee = Transaction.fromHex(sentRes.txHex).virtualSize()
      totalFee.value = fee * currentMVCRateFee.value!
      cost.value = amountInSats.value.add(fee).toNumber()
      txHex.value = sentRes.txHex
      isOpenConfirmModal.value = true
      operationLock.value = false
    }
  }
}

watch(amountInSats, (newAmountInSats) => {
  if (balanceData.value?.total && newAmountInSats && newAmountInSats.gt(balanceData.value.total)) {
    error.value = new Error('Insufficient balance')
  } else {
    error.value = undefined
  }
})

const isOpenResultModal = ref(false)

const operationLock = ref(false)

async function sendBTC(chain: Chain) {
  if (txHex.value) {
    const address = currentBTCWallet.value!.getAddress()
    const txId = await broadcastTx(txHex.value, chain).catch((err: Error) => {
      isOpenConfirmModal.value = false
      transactionResult.value = {
        status: 'failed',
        message: err.message,
      }
      isOpenResultModal.value = true
      operationLock.value = false
      throw err
    })
    const tx = Transaction.fromHex(txHex.value)
    if (
      tx.outs.length > 1 &&
      getAddressFromScript(tx.outs[tx.outs.length - 1].script, currentBTCWallet.value!.getNetwork()) === address
    ) {
      await addSafeUtxo(address, `${txId}:${tx.outs.length - 1}`)
    }
    return { txId }
  } else {
    isOpenConfirmModal.value = false
    transactionResult.value = {
      status: 'failed',
      message: 'No Psbt',
    }
    isOpenResultModal.value = true
    operationLock.value = false
  }
}

async function sendDOGE() {
  if (txHex.value) {
    try {
      const txId = await broadcastDogeTx(txHex.value)
      return { txId }
    } catch (err: any) {
      isOpenConfirmModal.value = false
      transactionResult.value = {
        status: 'failed',
        message: err.message,
      }
      isOpenResultModal.value = true
      operationLock.value = false
      throw err
    }
  } else {
    isOpenConfirmModal.value = false
    transactionResult.value = {
      status: 'failed',
      message: 'No transaction hex',
    }
    isOpenResultModal.value = true
    operationLock.value = false
  }
}

async function send() {
  if (operationLock.value) return

  operationLock.value = true

  let sendRes
  if (symbol.value === 'DOGE') {
    sendRes = await sendDOGE()
  } else {
    sendRes = await sendBTC(asset.value.chain as Chain)
  }
  
  if (!sendRes || !sendRes.txId) {
    transactionResult.value = {
      status: 'failed',
      message: 'Send failed',
    }
    operationLock.value = false
    return
  }

  isOpenConfirmModal.value = false
  operationLock.value = false
  queryClient.invalidateQueries({
    queryKey: ['balance', { address: address.value, symbol: symbol.value }],
  })
  if (asset.value.chain === 'btc') {
    queryClient.invalidateQueries({
      queryKey: ['safeBtcUtxos', { address: address.value }],
    })
  }
  router.replace({
    name: 'SendSuccess',
    params: {
      txId: sendRes.txId,
      chain: asset.value.chain,
      symbol: symbol.value,
      amount: amount.value,
      address: recipient.value,
      coinCategory: CoinCategory.Native,
    },
  })
}
</script>

<template>
  <div v-if="asset" class="flex flex-col items-center w-full relative min-h-full">
    <TransactionResultModal v-model:is-open-result="isOpenResultModal" :result="transactionResult" />

    <div class="grow w-full space-y-3">
      <div class="space-y-3 w-full">
        <FlexBox d="col" ai="center" :gap="3">
          <AssetLogo :logo="logo" :symbol="symbol" :chain="asset.chain" class="w-15"
            :type="asset.isNative ? undefined : 'network'" />
          <div class="text-base">{{ symbol }}</div>
        </FlexBox>

        <Divider />
      </div>

      <div class="space-y-2 w-full">
        <div>{{ $t('Common.Receiver') }}</div>
        <textarea v-model="recipient"
          class="w-full rounded-lg p-3 text-xs border border-gray-soft focus:border-blue-primary focus:outline-none break-all" />
      </div>

      <div class="space-y-2 w-full">
        <div class="flex items-center justify-between">
          <span>{{ $t('Common.Amount') }}</span>
          <span class="text-gray-primary text-xs">
            <span>{{ $t('Common.Max') }}:</span>
            <span v-if="asset.chain === 'btc'">
              <span v-if="btcMaxEstimate !== undefined">
                {{ prettifyBalanceFixed(btcMaxEstimate.maxSendableSats, symbol, asset.decimal) }}
              </span>
              <span v-else>--</span>
            </span>
            <span v-else-if="balance !== undefined">
              {{ prettifyBalanceFixed(balanceData?.total.toNumber() || 0, symbol, asset.decimal) }}
            </span>
            <span v-else>--</span>
          </span>
        </div>
        <div class="relative mt-2 flex items-center">
          <input
            min="0"
            type="number"
            :step="asset.chain === 'btc' ? '0.00000001' : '0.00001'"
            v-model="amount"
            :max="maxInputValue"
            @input="onAmountManualInput"
            :class="[
              'w-full rounded-lg p-3 text-xs border border-gray-soft focus:border-blue-primary focus:outline-none',
              asset.chain === 'btc' ? 'pr-16' : '',
            ]"
          />
          <button
            v-if="asset.chain === 'btc'"
            type="button"
            @click="handleFillMaxBtc"
            :disabled="isMaxLoading"
            class="absolute right-2 px-2.5 py-1 rounded text-xs font-medium text-blue-primary hover:bg-blue-primary/10 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <LoadingIcon v-if="isMaxLoading" class="w-3.5 h-3.5" />
            <span v-else>{{ $t('Common.Max') }}</span>
          </button>
        </div>
      </div>
      <div class="flex flex-col w-full gap-2" v-if="asset.chain === 'btc' || asset.chain === 'doge'">
        <!-- <div class="flex items-center justify-between w-full">
          <span class="text-sm">Total</span>
          <span class="text-xs text-gray-primary">
            {{ prettifyBalanceFixed(balanceData?.total.toNumber() || 0, symbol, asset.decimal) }}
          </span>
        </div> -->
        <div class="flex items-center justify-between w-full">
          <span class="text-xs text-gray-primary flex items-end gap-1">
            <span>{{ $t('Common.Pending') }}</span>
            <span v-tooltip="'Unconfirmed utxo may include inscription, brc20, rune, and future versions will support the use of these assets.'
              ">
              <QuestionMarkCircleIcon class="w-3.5" />
            </span>
          </span>
          <span class="text-xs text-gray-primary">
            {{ prettifyBalanceFixed(balanceData?.unconfirmed.toNumber() || 0, symbol, asset.decimal) }}
          </span>
        </div>
        <div class="flex items-center justify-between w-full">
          <span class="text-xs text-gray-primary">{{ $t('Common.Available') }}</span>
          <span class="text-xs text-gray-primary">
            {{ prettifyBalanceFixed(balanceData?.confirmed.toNumber() || 0, symbol, asset.decimal) }}
          </span>
        </div>
      </div>

      <FeeRateSelector class="w-full" v-model:currentRateFee="currentRateFee" v-if="asset.chain === 'btc'" />
      <DOGEFeeRateSelector class="w-full" v-model:currentRateFee="currentRateFee" v-else-if="asset.chain === 'doge'" />
      <MVCFeeRateSelector class="w-full" v-model:currentMVCRateFee="currentMVCRateFee"
        v-else-if="asset.chain === 'mvc'" />
      <!-- <div class="flex items-center justify-between w-full" v-else-if="asset.chain === 'mvc'">
        <span class="text-sm">{{ $t('Common.FeeRate') }}</span>
        <span class="text-xs text-gray-primary">1 sat/vB</span>
      </div> -->
      <Drawer v-model:open="isOpenConfirmModal">
        <DrawerContent class="bg-white">
          <DrawerHeader>
            <FlexBox d="col" ai="center" :gap="4">
              <AssetLogo :logo="logo" :symbol="symbol" :chain="asset.chain" type="network" class="w-15" />
              <div class="text-base">{{ amount }} {{ symbol }}</div>
            </FlexBox>
          </DrawerHeader>
          <Divider class="mt-2" />
          <div class="p-4 space-y-4 text-ss">
            <FlexBox ai="center" jc="between">
              <div class="text-gray-primary">{{ $t('Common.From') }}</div>
              <div class="break-all w-[228px]">{{ address }}</div>
            </FlexBox>
            <FlexBox ai="center" jc="between">
              <div class="text-gray-primary">{{ $t('Common.To') }}</div>
              <div class="break-all w-[228px]">{{ recipient }}</div>
            </FlexBox>
            <FlexBox ai="center" jc="between">
              <div class="text-gray-primary">{{ $t('Common.Amount') }}</div>
              <div class="break-all">{{ prettifyBalanceFixed(amount, symbol) }}</div>
            </FlexBox>
            <FlexBox ai="center" jc="between">
              <div class="text-gray-primary">{{ $t('Common.Fee') }} ({{ $t('Common.Estimated') }})</div>
              <div>{{ prettifyBalanceFixed(totalFee, symbol, asset.decimal) }}</div>
            </FlexBox>
            <Divider />
            <FlexBox ai="center" jc="between">
              <div class="text-gray-primary">{{ $t('Common.Total') }}</div>
              <div>{{ prettifyBalanceFixed(cost || 0, symbol, asset.decimal) }}</div>
            </FlexBox>
          </div>
          <DrawerFooter>
            <FlexBox ai="center" jc="center" :gap="2">
              <DrawerClose>
                <Button type="light" class="w-[119px] h-12" @click="operationLock = false">
                  {{ $t('Common.Cancel') }}
                </Button>
              </DrawerClose>
              <Button @click="send" type="primary"
                :class="['w-[119px] h-12', { 'opacity-50 cursor-not-allowed space-x-1': btnDisabled }]">
                <LoadingIcon v-if="operationLock" />
                <span>{{ $t('Common.Confirm') }}</span>
              </Button>
            </FlexBox>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </div>
    <Button type="primary" @click="popConfirm(0)" :disabled="btnDisabled"
      :class="[{ 'opacity-50 cursor-not-allowed': btnDisabled }, 'my-6 w-61.5 h-12']">
      <div class="flex items-center gap-2" v-if="operationLock">
        <LoadingIcon />
        <span>Loading...</span>
      </div>
      <span v-else>{{ $t('Common.Next') }}</span>
    </Button>
  </div>
  <LoadingText text="Asset Loading..." v-else />
</template>

<style lang="css" scoped>
.label {
  @apply text-sm text-gray-500;
}
</style>
