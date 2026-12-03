<script lang="ts" setup>
import Pay from './Pay.vue'
import Merge from './Merge.vue'
import Connect from './Connect.vue'
import { computed, onMounted, ref } from 'vue'
import { toTx } from '@/lib/helpers'
import { clearAuthorizeParams, loadAuthorizeParams } from '@/lib/authorize-payload'
import Inscribe from './Inscribe.vue'
import DogeInscribe from './DogeInscribe.vue'
import CreatePin from './CreatePin.vue'
import { DEBUG } from '@/data/config'
import { useRoute } from 'vue-router'
import Transfer from './Transfer.vue'
import MRC20Mint from './MRC20Mint.vue'
import Disconnect from './Disconnect.vue'
import BTCTransfer from './BTCTransfer.vue'
import SignBTCPsbt from './SignBtcPsbt.vue'
import SignMessage from './SignMessage.vue'
import MRC20Deploy from './MRC20Deploy.vue'
import EciesEncrypt from './EciesEncrypt.vue'
import EciesDecrypt from './EciesDecrypt.vue'
import actions from '@/data/authorize-actions'
import SwitchNetwork from './SwitchNetwork.vue'
import MRC20Transfer from './MRC20Transfer.vue'
import MRC20TransferWithInscribe from './MRC20TransferWithInscribe.vue'
import TransferToken from './TransferToken.vue'
import SignBTCMessage from './SignBTCMessage.vue'
import SignDOGEMessage from './SignDOGEMessage.vue'
import SignDOGEPsbt from './SignDOGEPsbt.vue'
import DogeCompleteTx from './DogeCompleteTx.vue'
import DogeMRC20Transfer from './DogeMRC20Transfer.vue'
import { LinkIcon } from '@heroicons/vue/20/solid'
import SignTransaction from './SignTransaction.vue'
import { Chain } from '@metalet/utxo-wallet-service'
import SignTransactions from './SignTransactions.vue'
import UnlockP2PKHInput from './UnlockP2PKHInput.vue'
import { ArrowTopRightOnSquareIcon } from '@heroicons/vue/24/outline'
import { getBrowserHost } from '@/lib/host'
import AutoPayment from './AutoPayment.vue'
import TransferNFT from './TransferNFT.vue'
import TransferUtxo from './TransferUtxo.vue'
import SignPartialTx from './SignPartialTx.vue'
import OmniConnect from './OmniConnect.vue'

// 从query中获取数据
const route = useRoute()
const { host, actionName, nonce, tabId, icon, payloadKey } = route.query
const payloadKeyStr = typeof payloadKey === 'string' ? payloadKey : undefined

const logo = computed(() => {
  if (icon) return icon as string

  return null
})

type ActionType = keyof typeof actions
const action = actions[actionName as ActionType]

// 防止 params 非法 JSON 或未知 actionName 导致页面渲染/点击异常
const isSupportedAction = !!action && typeof action.process === 'function'
const params = ref<any>(
  !payloadKeyStr && typeof route.query.params === 'string'
    ? (() => {
        try {
          return JSON.parse(route.query.params as string)
        } catch (e) {
          return {}
        }
      })()
    : {}
)
const paramsReady = ref(!payloadKeyStr)

onMounted(async () => {
  if (payloadKeyStr) {
    params.value = await loadAuthorizeParams(route.query)
    paramsReady.value = true
  }
})

const exit = () => {
  if (!DEBUG) {
    window.close()
  }
}

const getHostAndToTx = async (txid: string) => {
  const host = await getBrowserHost()
  toTx(txid, host as string)
}

const running = ref(false)
const isFinished = ref(false)
const processTxids = ref([])

// 直接按 tabId 回发响应；不依赖 dApp 标签页恰好处于激活状态
const sendResponseToTab = async (res: any) => {
  const targetTabId = Number(tabId)
  if (!targetTabId || Number.isNaN(targetTabId)) return
  try {
    await chrome.tabs.sendMessage(targetTabId, {
      nonce,
      channel: 'from-metaidwallet',
      action: `respond-${actionName}`,
      host: host as string,
      res,
    })
  } catch (e) {
    console.error('sendResponseToTab failed', e)
  }
}

const runAction = async () => {
  if (!isSupportedAction || !paramsReady.value || running.value) return
  running.value = true

  const process = action.process
  const actionParams = params.value

  let processRes: any = null

  try {
    if (actionName === 'Connect') {
      actionParams.logo = logo.value
      processRes = await process(actionParams, host as string)
    } else {
      processRes = await process(actionParams, host as string)
    }

    if (processRes?.txids?.length) {
      processTxids.value = processRes.txids
    }
  } catch (e: any) {
    processTxids.value = []
    processRes = {
      error: e.message,
    }
  } finally {
    running.value = false
    isFinished.value = true
    await clearAuthorizeParams(payloadKeyStr)
  }

  await sendResponseToTab(processRes)

  if (isSupportedAction && 'closeAfterProcess' in action && action.closeAfterProcess) {
    exit()
  }
}

const cancelAction = async () => {
  await clearAuthorizeParams(payloadKeyStr)
  await sendResponseToTab({ status: 'canceled' })
  exit()
}
</script>

<template>
  <div class="flex h-full flex-col items-center overflow-y-auto">
    <!-- backdrop -->
    <div
      class="absolute inset-0 z-10 flex h-full w-full items-center justify-center rounded-lg bg-white/40 backdrop-blur"
      v-show="running"
    >
      <div>Processing...</div>
    </div>
    <div
      class="absolute inset-0 z-10 flex h-full w-full flex-col items-center justify-center rounded-lg bg-white p-6"
      v-show="isFinished"
    >
      <div class="gradient-text text-base">Task Finished</div>

      <div class="mt-8 space-y-4 text-sm">
        <div v-for="txid in processTxids" :key="txid" class="space-y-1">
          <div class="label flex items-center gap-x-2">
            <div>Transaction ID</div>
            <button @click="getHostAndToTx(txid)" class="h-5 w-5">
              <ArrowTopRightOnSquareIcon class="h-5 w-5 hover:text-blue-primary" />
            </button>
          </div>
          <div class="value break-all">{{ txid }}</div>
        </div>
      </div>

      <div class="mt-8">
        <button class="main-btn-bg w-48 rounded-lg py-3 text-base text-sky-100" @click="exit">OK</button>
      </div>
    </div>

    <!-- header -->
    <div class="gradient-text mt-6 text-lg tracking-wide">AUTHORIZE</div>

    <!-- logo -->
    <div class="mt-4 flex h-24 w-24 items-center justify-center rounded-xl bg-gray-50 shadow-inner shadow-gray-300">
      <img class="w-full object-contain rounded-xl" :src="logo" alt="logo" v-if="logo" />
      <LinkIcon class="h-16 w-16 text-gray-300" v-else />
    </div>

    <!-- website -->
    <div class="mt-4 text-sm text-gray-500">{{ host }} would like to:</div>

    <!-- details -->
    <div class="my-4 grow self-stretch overflow-y-auto rounded-lg bg-gray-50 px-4 py-6 text-sm">
      <div v-if="!paramsReady" class="py-8 text-center text-sm text-gray-500">Loading transaction...</div>
      <template v-else>
      <TransferToken v-if="actionName === 'TokenTransfer'" :params="params" />
      <Transfer v-if="actionName === 'Transfer'" :params="params" />
      <Connect v-if="actionName === 'Connect' || actionName === 'ConnectBTC'" />
      <AutoPayment v-if="actionName === 'AutoPayment'" />
      <Disconnect v-if="actionName === 'Disconnect'" />
      <Merge v-if="actionName === 'Merge'" />
      <SwitchNetwork v-if="actionName === 'SwitchNetwork'" />
      <EciesEncrypt v-if="actionName === 'EciesEncrypt'" :params="params" />
      <EciesDecrypt v-if="actionName === 'EciesDecrypt'" :params="params" />
      <SignTransaction v-if="actionName === 'SignTransaction'" :params="params" />
      <SignTransactions v-if="actionName === 'SignTransactions'" :params="params" />
      <UnlockP2PKHInput v-if="actionName === 'UnlockP2PKHInput'" :params="params" />
      <Pay v-if="actionName === 'Pay'" :params="params" />
      <SignBTCPsbt v-if="actionName === 'SignBTCPsbt'" :params="params" />
      <SignDOGEPsbt v-if="actionName === 'SignDOGEPsbt'" :params="params" />
      <SignMessage v-if="actionName === 'SignMessage'" :params="params" />
      <SignBTCMessage v-if="actionName === 'SignBTCMessage'" :params="params" />
      <SignDOGEMessage v-if="actionName === 'SignDOGEMessage'" :params="params" />
      <Inscribe v-if="actionName === 'Inscribe'" :params="params" />
      <DogeInscribe v-if="actionName === 'DogeInscribe'" :params="params" />
      <CreatePin v-if="actionName === 'CreatePin'" :params="params" />
      <BTCTransfer v-if="actionName === 'BTCTransfer'" :params="params" />
      <MRC20Deploy v-if="actionName === 'MRC20Deploy'" :params="params" />
      <MRC20Mint v-if="actionName === 'MRC20Mint'" :params="params" />
      <MRC20Transfer v-if="actionName === 'MRC20Transfer'" :params="params" />
      <MRC20TransferWithInscribe v-if="actionName === 'MRC20TransferWithInscribe'" :params="params" />
      <DogeMRC20Transfer v-if="actionName === 'DogeMRC20Transfer'" :params="params" />
      <DogeCompleteTx v-if="actionName === 'DogeCompleteTx'" :params="params" />
      <TransferNFT v-if="actionName === 'TransferNFT'" :params="params" />
      <TransferUtxo v-if="actionName === 'TransferUtxo'" :params="params" />
      <SignPartialTx v-if="actionName === 'SignPartialTx'" :params="params" />
      <OmniConnect v-if="actionName === 'OmniConnect'" />
      <div v-if="!isSupportedAction" class="text-sm text-red-500">Unsupported action: {{ actionName }}</div>
      </template>
    </div>

    <!-- buttons -->
    <div class="flex items-center justify-center gap-2">
      <button class="w-30 rounded-3xl bg-blue-light py-4 text-ss text-blue-primary" @click="cancelAction">
        Cancel
      </button>
      <button
        class="w-30 rounded-3xl py-4 text-ss"
        :class="isSupportedAction && paramsReady && !running ? 'bg-blue-primary text-white' : 'bg-gray-300 text-gray-500'"
        :disabled="!isSupportedAction || !paramsReady || running"
        @click="runAction"
      >
        {{ $t('Common.Confirm') }}
      </button>
    </div>
  </div>
</template>

<style lang="css" scoped>
:deep(.label) {
  @apply text-sm text-gray-500;
}

:deep(.value) {
  @apply break-all text-xs;
}
</style>
