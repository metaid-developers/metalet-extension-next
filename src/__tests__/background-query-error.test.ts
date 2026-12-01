import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mvc } from 'meta-contract'

const bgMocks = vi.hoisted(() => {
  let onMessageListener: ((msg: any, sender: any) => Promise<any>) | undefined
  return {
    getOnMessageListener: () => onMessageListener,
    setOnMessageListener: (fn: (msg: any, sender: any) => Promise<any>) => {
      onMessageListener = fn
    },
    previewProcess: vi.fn(),
  }
})

vi.mock('webextension-polyfill', () => ({
  default: {
    windows: {
      onRemoved: {
        addListener: vi.fn(),
      },
      getLastFocused: vi.fn(),
      create: vi.fn(),
    },
    runtime: {
      onMessage: {
        addListener: vi.fn((fn: any) => {
          bgMocks.setOnMessageListener(fn)
        }),
      },
      getURL: vi.fn((p: string) => p),
    },
    tabs: {
      sendMessage: vi.fn(),
      query: vi.fn(async () => []),
    },
    action: {
      setBadgeText: vi.fn(),
    },
  },
}))

vi.mock('@/lib/storage', () => ({
  default: () => ({
    get: vi.fn(async () => true),
    set: vi.fn(async () => undefined),
  }),
}))

vi.mock('@/lib/lock', () => ({
  isLocked: vi.fn(async () => false),
  getPassword: vi.fn(async () => 'hashed-pw'),
}))

vi.mock('@/lib/connector', () => ({
  default: {
    isConnected: vi.fn(async () => true),
  },
}))

vi.mock('@/lib/network', () => ({
  network: { value: 'mainnet' },
  getNetwork: vi.fn(async () => 'mainnet'),
}))

vi.mock('@/lib/password', () => ({
  getTempPassword: vi.fn(async () => 'temp-pw'),
}))

vi.mock('@/lib/account', () => ({
  getCurrentAccountId: vi.fn(async () => 'account-1'),
  getMvcRootPath: vi.fn(async () => "m/44'/10001'/0'"),
}))

vi.mock('@/lib/wallet', () => ({
  getCurrentWalletId: vi.fn(async () => 'wallet-1'),
  hasWallets: vi.fn(async () => true),
  getCurrentWallet: vi.fn(),
  getActiveWalletOnlyAccount: vi.fn(),
}))

vi.mock('@/stores/PasswordStore', () => ({
  default: () => ({
    password: { value: 'pw' },
    setPassword: vi.fn(),
  }),
}))

vi.mock('@/data/extension-actions', () => ({
  default: {},
}))

vi.mock('@/data/query-actions', async () => {
  const PreviewTransaction = await import('../lib/actions/preview-transaction')
  return {
    default: {
      PreviewTransaction,
    },
  }
})

import '../background'

describe('background query action error propagation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns structured error response when PreviewTransaction rejects a v1 MVC tx', async () => {
    const listener = bgMocks.getOnMessageListener()
    expect(listener).toBeTypeOf('function')

    const v1Tx = new mvc.Transaction()
    v1Tx.version = 1

    const response = await listener!(
      {
        nonce: 'nonce-v1-preview',
        channel: 'to-metaidwallet',
        action: 'query-PreviewTransaction',
        host: 'dapp.example.com',
        params: {
          transaction: {
            txHex: v1Tx.toString(),
            scriptHex: '',
            inputIndex: 0,
            satoshis: 1000,
          },
        },
      },
      {
        url: 'https://dapp.example.com/app',
      }
    )

    expect(response).toEqual({
      nonce: 'nonce-v1-preview',
      channel: 'from-metaidwallet',
      action: 'respond-PreviewTransaction',
      host: 'dapp.example.com',
      res: {
        error: 'Unsupported MVC transaction version 1: minimum required version is 10',
      },
    })
  })
})
