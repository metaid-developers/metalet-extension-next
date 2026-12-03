import hash from 'object-hash'
import { isLocked } from './lib/lock'
import connector from './lib/connector'
import { network } from '@/lib/network'
import actions from './data/query-actions'
import browser from 'webextension-polyfill'
import exActions from './data/extension-actions'
import { getTempPassword } from './lib/password'
import { getCurrentAccountId } from './lib/account'
import { Chain } from '@metalet/utxo-wallet-service'
import usePasswordStore from '@/stores/PasswordStore'
import { NOTIFICATION_HEIGHT, NOTIFICATION_WIDTH } from './data/config'
import { getCurrentWalletId, hasWallets, getCurrentWallet } from './lib/wallet'
import useStorage from './lib/storage'
import { PASSWORD_TEMP_KEY } from './lib/storage/key'
import { EnabledAutoPaymentKey } from './lib/actions/auto-payment'
import { clearAuthorizeParams, persistAuthorizeParams } from './lib/authorize-payload'

// const browser = window.browser as typeof chromex

/**
 * 老版本升级兼容：SmallPay 自动支付全局开关在新版默认关闭（安全默认值），
 * 但"从老版本升级"的安装要保持旧行为（开启），避免升级后依赖小额支付的 dApp 突然失效。
 * 识别方式：老版本解锁时会把临时密码明文写入 local 的 password_temp，新版本只写 session——
 * local 里存在 password_temp 即为老版本安装特征（至少解锁过一次）。新装用户不会有该键。
 */
async function migrateAutoPaymentForUpgrade() {
  const storage = useStorage()
  const MIGRATED_FLAG = 'auto_payment_upgrade_migrated'
  try {
    if (await storage.get(MIGRATED_FLAG)) return
    if (await storage.get(PASSWORD_TEMP_KEY)) {
      // 老版本升级：沿用旧行为，保持自动支付开启
      await storage.set(EnabledAutoPaymentKey, true)
    }
    await storage.set(MIGRATED_FLAG, true)
  } catch (e) {
    console.error('migrateAutoPaymentForUpgrade failed', e)
  }
}
migrateAutoPaymentForUpgrade()

/**
 * 从消息发送方的真实来源提取 host。
 * 页面 postMessage 里的 msg.host 是不可信的（可被伪造以冒充已连接站点/授权弹窗显示），
 * 因此一律以 content-script 所在页面的真实 origin 为准，msg.host 仅作兜底。
 */
function getSenderHost(sender: browser.Runtime.MessageSender): string | undefined {
  try {
    // content-script 消息的 sender.url 即所在页面的 URL，其 origin 才是可信来源
    const url = sender.url || sender.tab?.url
    if (!url) return undefined
    const { protocol, host } = new URL(url)
    if (protocol === 'chrome-extension:') return undefined
    return host || undefined
  } catch {
    return undefined
  }
}

// 记录待处理的授权弹窗，window 关闭时统一回发 canceled（单一监听器，避免泄漏）
const pendingAuthorizePopups = new Map<
  number,
  { nonce: string; host: string; actionName: string; tabId?: number; payloadKey?: string }
>()
browser.windows.onRemoved.addListener(async (windowId) => {
  const pending = pendingAuthorizePopups.get(windowId)
  if (!pending) return
  pendingAuthorizePopups.delete(windowId)
  await clearAuthorizeParams(pending.payloadKey)
  if (!pending.tabId) return
  try {
    await browser.tabs.sendMessage(pending.tabId, {
      nonce: pending.nonce,
      channel: 'from-metaidwallet',
      action: `respond-${pending.actionName}`,
      host: pending.host,
      res: { status: 'canceled' },
    })
  } catch (e) {
    // tab 已关闭等场景，忽略
  }
})

browser.runtime.onMessage.addListener(async (msg, sender) => {
  const { password, setPassword } = usePasswordStore()
  const tempPassword = await getTempPassword()
  try {
    if (msg.channel === 'to-bg') {
      if (msg.eventName === 'networkChanged') {
        network.value = msg.args[0]
      } else if (msg.eventName === 'getPassword') {
        return password.value || tempPassword
      } else if (msg.eventName === 'setPassword') {
        if (!msg.args[0]) {
          return { code: 0 }
        } else {
          setPassword(msg.args[0])
          return { code: 1 }
        }
      } else if (msg.eventName === 'ping') {
        return 'pong'
      }
      return
    }

    if (msg.channel === 'inter-metaidwallet') {
      if (msg.eventName === 'lock') {
        return await browser.action.setBadgeText({ text: '🔒' })
      } else if (msg.eventName === 'unlock') {
        return await browser.action.setBadgeText({ text: null })
      }
      return await exActions[msg.fn](...msg.args)
    }

    const actionName = msg.action
      .replace('authorize-', '')
      .replace('query-', '')
      .replace('event-', '')
      .replace('inscribe-', '')
    if (msg.action?.startsWith('query') && actionName === 'Ping') {
      const response = {
        nonce: msg.nonce,
        channel: 'from-metaidwallet',
        action: `respond-${actionName}`,
        host: msg.host as string,
        res: 'pong',
      }
      return response
    }

    const currentWalletId = await getCurrentWalletId()
    const currentAccountId = await getCurrentAccountId()

    // 以发送方真实 origin 作为 host（防伪造），页面声称的 msg.host 仅作兜底
    const host = getSenderHost(sender) || (msg.host as string)

    // 如果连接状态为未连接，且请求的 action 不是connect或者IsConnected，则返回错误
    let failedStatus: string = ''
    const _isLocked = await isLocked();
    // console.log('browser.runtime.onMessage', _isLocked, (!password.value && !tempPassword))
    if (_isLocked ) {
      failedStatus = 'locked'
      const rawUrl = 'popup.html#/lock'
      let popupUrl = browser.runtime.getURL(rawUrl)
      let top = 0
      let left = 0
      const lastFocused = await browser.windows.getLastFocused()
      top = lastFocused.top!
      left = lastFocused.left! + lastFocused.width! - NOTIFICATION_WIDTH
      await browser.windows.create({
        url: popupUrl,
        type: 'popup',
        width: NOTIFICATION_WIDTH,
        height: NOTIFICATION_HEIGHT,
        top,
        left,
      })
    } else if (!(await hasWallets())) {
      failedStatus = 'no-wallets'
    } else if (!currentWalletId || !currentAccountId) {
      failedStatus = 'not-logged-in'
    } else if (
      !(await connector.isConnected(currentAccountId, host)) &&
      !['Connect', 'IsConnected', 'ConnectBTC'].includes(actionName)
    ) {
      failedStatus = 'not-connected'
    }

    if (!!failedStatus) {
      const response = {
        nonce: msg.nonce,
        channel: 'from-metaidwallet',
        action: `respond-${actionName}`,
        host: host,
        res: {
          status: failedStatus,
        },
      }

      return response
    }

    if (msg.action?.startsWith('inscribe')) {
      if (actionName === 'InscribeTransfer') {
        const rawUrl = 'popup.html#/wallet/inscribe'
        let popupUrl = browser.runtime.getURL(rawUrl)
        const wallet = await getCurrentWallet(Chain.BTC)
        const address = wallet.getAddress()
        popupUrl += `/${msg.params}/${address}`
        let top = 0
        let left = 0
        const lastFocused = await browser.windows.getLastFocused()
        top = lastFocused.top!
        left = lastFocused.left! + lastFocused.width! - NOTIFICATION_WIDTH
        const popupWindow = await browser.windows.create({
          url: popupUrl,
          type: 'popup',
          width: NOTIFICATION_WIDTH,
          height: NOTIFICATION_HEIGHT,
          top,
          left,
        })
        // 用户关闭弹窗时向 dApp 回发 canceled（InscribeTransfer 此前没有响应路径）
        if (popupWindow.id) {
          pendingAuthorizePopups.set(popupWindow.id, {
            nonce: msg.nonce,
            host: host,
            actionName: actionName,
            tabId: sender.tab?.id,
          })
        }
      }
      return
    }

    // authorize actions
    if (msg.action?.startsWith('authorize')) {
      const icon = sender.tab?.favIconUrl || msg.icon || ''
      const rawUrl = 'popup.html#authorize'
      // 拼接授权页的参数（host 为发送方真实 origin，不可信 msg.host）
      // 大体积交易载荷（如 MRC721 合约交易 txHex / scriptHex）通过 session storage 传递，避免 URL 长度限制
      const { inlineParams, payloadKey } = await persistAuthorizeParams(msg.nonce, msg.params)
      const params = new URLSearchParams()
      params.append('host', host)
      params.append('icon', icon)
      params.append('actionName', actionName)
      params.append('nonce', msg.nonce)
      if (payloadKey) {
        params.append('payloadKey', payloadKey)
      } else {
        params.append('params', inlineParams ?? '{}')
      }

      // 在弹窗创建前，先存储发起请求的tab id
      if (sender.tab?.id) {
        params.append('tabId', sender.tab.id.toString())
      }

      let popupUrl = browser.runtime.getURL(rawUrl)
      popupUrl += `?${params.toString()}`

      // To avoid repeating pop-ups of 'sign btc message'
      let isClose = false
      const tabs = await browser.tabs.query({ active: true })
      tabs.forEach((tab) => {
        isClose =
          (tab.url?.includes('actionName=SignBTCMessage') || false) &&
          (tab.url?.includes(`params=%22${msg.params}%22`) || false)
      })
      if (isClose) {
        await clearAuthorizeParams(payloadKey)
        return
      }

      let top = 0
      let left = 0
      const lastFocused = await browser.windows.getLastFocused()
      top = lastFocused.top!
      left = lastFocused.left! + lastFocused.width! - NOTIFICATION_WIDTH
      // open authorize page in a popup window
      const popupWindow = await browser.windows.create({
        url: popupUrl,
        type: 'popup',
        width: NOTIFICATION_WIDTH,
        height: NOTIFICATION_HEIGHT,
        top,
        left,
      })

      if (popupWindow.id) {
        // 用户关闭弹窗时向发起请求的 tab 回发 canceled 并清理 session 载荷
        pendingAuthorizePopups.set(popupWindow.id, {
          nonce: msg.nonce,
          host: host,
          actionName: actionName,
          tabId: sender.tab?.id,
          payloadKey,
        })
      }

      return true
    }

    // query actions
    if (msg.action?.startsWith('query')) {
      // call corresponding process function
      const action = actions[actionName]
      if (action) {
        // console.log('bg', hash(password.value || tempPassword), password.value, tempPassword)
        let processed: any
        try {
          processed = await action.process(msg.params, {
            host: host,
            password: hash(password.value || tempPassword),
          })
        } catch (error) {
          console.error(`query action ${actionName} failed`, error)
          processed = {
            error: error instanceof Error ? error.message : String(error),
          }
        }

        const response = {
          nonce: msg.nonce,
          channel: 'from-metaidwallet',
          action: `respond-${actionName}`,
          host: host,
          res: processed,
        }

        return response
      }
    }

    return true
  } catch (error) {
    console.error('browser.runtime.onMessage', error)
  }
})
