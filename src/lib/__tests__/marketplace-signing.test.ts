import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Buffer } from 'buffer'
import { BN, TxComposer, mvc } from 'meta-contract'

const sessionStore = new Map<string, any>()

const mocks = vi.hoisted(() => ({
  getNetwork: vi.fn(),
  getPassword: vi.fn(),
  getActiveWalletOnlyAccount: vi.fn(),
  getCurrentWallet: vi.fn(),
  getMvcRootPath: vi.fn(),
}))

vi.mock('@/lib/storage', () => ({
  default: () => ({
    get: vi.fn(async (key: string) => sessionStore.get(key)),
    set: vi.fn(async (key: string, val: any) => {
      sessionStore.set(key, val)
    }),
    delete: vi.fn(async (key: string) => {
      sessionStore.delete(key)
    }),
    clear: vi.fn(async () => {
      sessionStore.clear()
    }),
  }),
}))

vi.mock('@/lib/network', () => ({
  getNetwork: mocks.getNetwork,
}))

vi.mock('@/lib/lock', () => ({
  getPassword: mocks.getPassword,
}))

vi.mock('@/lib/wallet', () => ({
  getActiveWalletOnlyAccount: mocks.getActiveWalletOnlyAccount,
  getCurrentWallet: mocks.getCurrentWallet,
}))

vi.mock('@/lib/account', () => ({
  getMvcRootPath: mocks.getMvcRootPath,
}))

vi.mock('@/queries/transaction', () => ({
  getDefaultMVCTRate: vi.fn(async () => 1),
  fetchMvcTxHex: vi.fn(async () => undefined),
}))

vi.mock('@/queries/utxos', () => ({
  fetchUtxos: vi.fn(async () => []),
}))

vi.mock('@/lib/metadata', () => ({
  parseLocalTransaction: vi.fn(async () => ({ messages: [], outputIndex: null })),
}))

import {
  AUTHORIZE_PAYLOAD_URL_LIMIT,
  clearAuthorizeParams,
  loadAuthorizeParams,
  persistAuthorizeParams,
} from '../authorize-payload'
import { formatSigHashType, summarizeMvcTx } from '../mvc-tx-summary'
import { encrypt, signTransaction } from '../crypto'

const TEST_MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const TEST_PASSWORD = 'test-password-123456'
const TEST_ROOT_PATH = "m/44'/10001'/0'"
const TEST_DERIVE_PATH = `${TEST_ROOT_PATH}/0/0`

function buildSyntheticProtoScript(protoType: number, codeSize = 4446): mvc.Script {
  const code = Buffer.alloc(codeSize, 0x51)
  code[code.length - 1] = 0x6a // OP_RETURN
  const protoVersion = Buffer.alloc(4)
  protoVersion.writeUInt32LE(1, 0)
  const protoTypeBuf = Buffer.alloc(4)
  protoTypeBuf.writeUInt32LE(protoType, 0)
  const protoFlag = Buffer.from('metacontract', 'ascii')
  const tail = Buffer.from('56000000ff', 'hex')
  const payload = Buffer.concat([Buffer.alloc(64, 0x11), protoVersion, protoTypeBuf, protoFlag, tail])
  const push = Buffer.concat([Buffer.from([0x4c, payload.length]), payload])
  return mvc.Script.fromBuffer(Buffer.concat([code, push]))
}

describe('MRC721 marketplace signing readiness', () => {
  const mneObj = mvc.Mnemonic.fromString(TEST_MNEMONIC)
  const hdpk = mneObj.toHDPrivateKey('', 'mainnet')
  const privateKey = hdpk.deriveChild(TEST_DERIVE_PATH).privateKey
  const publicKey = privateKey.toPublicKey()
  const address = publicKey.toAddress('mainnet').toString()
  const encryptedMnemonic = encrypt(TEST_MNEMONIC, TEST_PASSWORD)

  beforeEach(() => {
    vi.clearAllMocks()
    sessionStore.clear()
    mocks.getNetwork.mockResolvedValue('mainnet')
    mocks.getPassword.mockResolvedValue(TEST_PASSWORD)
    mocks.getActiveWalletOnlyAccount.mockResolvedValue({ mnemonic: encryptedMnemonic })
    mocks.getCurrentWallet.mockResolvedValue({
      getPath: () => TEST_DERIVE_PATH,
      getAddress: () => address,
    })
    mocks.getMvcRootPath.mockResolvedValue(TEST_ROOT_PATH)
  })

  describe('authorize session payload handoff', () => {
    it('keeps small payloads inline in query params', async () => {
      const small = { message: 'hello metaid.market' }
      const persisted = await persistAuthorizeParams('nonce-small', small)
      expect(persisted.payloadKey).toBeUndefined()
      expect(persisted.inlineParams).toBe(JSON.stringify(small))
      expect(persisted.inlineParams!.length).toBeLessThanOrEqual(AUTHORIZE_PAYLOAD_URL_LIMIT)

      const loaded = await loadAuthorizeParams({ params: persisted.inlineParams })
      expect(loaded).toEqual(small)
    })

    it('offloads large MRC721 contract payloads to session storage and cleans up cleanly', async () => {
      const largePayload = {
        transaction: {
          txHex: 'aa'.repeat(28000), // 56KB hex (typical FT Settle/Refund scale)
          scriptHex: 'bb'.repeat(4600), // 9.2KB hex contract lockingScript
          inputIndex: 0,
          satoshis: 65000,
          sigtype: 0x41,
        },
      }
      const persisted = await persistAuthorizeParams('nonce-large', largePayload)
      expect(persisted.inlineParams).toBeUndefined()
      expect(persisted.payloadKey).toBe('authorize_payload:nonce-large')

      const loaded = await loadAuthorizeParams({ payloadKey: persisted.payloadKey })
      expect(loaded).toEqual(largePayload)

      await clearAuthorizeParams(persisted.payloadKey)
      const afterClear = await loadAuthorizeParams({ payloadKey: persisted.payloadKey })
      expect(afterClear).toEqual({})
    })
  })

  describe('summarizeMvcTx preview for raw txHex and TxComposer', () => {
    it('decodes raw txHex with MRC721 Sell (SPACE), Sell (FT), Buy Escrow, OP_FALSE OP_RETURN padding, and P2PKH', () => {
      const spaceSellScript = buildSyntheticProtoScript(104, 4446)
      const ftSellScript = buildSyntheticProtoScript(105, 4620)
      const buyEscrowScript = buildSyntheticProtoScript(106, 6800)

      const tx = new mvc.Transaction()
      tx.version = 10
      tx.addInput(
        new mvc.Transaction.Input({
          prevTxId: '22'.repeat(32),
          outputIndex: 0,
          script: mvc.Script.empty(),
        }),
        spaceSellScript,
        546
      )
      tx.addOutput(new mvc.Transaction.Output({ script: mvc.Script.buildPublicKeyHashOut(address), satoshis: 546 }))
      tx.addOutput(new mvc.Transaction.Output({ script: mvc.Script.fromHex('006a'), satoshis: 0 }))
      tx.addOutput(new mvc.Transaction.Output({ script: spaceSellScript, satoshis: 546 }))
      tx.addOutput(new mvc.Transaction.Output({ script: ftSellScript, satoshis: 546 }))
      tx.addOutput(new mvc.Transaction.Output({ script: buyEscrowScript, satoshis: 65000 }))

      const summary = summarizeMvcTx({
        txHex: tx.toString(),
        inputIndex: 0,
        satoshis: 546,
        scriptHex: spaceSellScript.toHex(),
        sigtype: 0x41,
      })

      expect(summary).not.toBeNull()
      expect(summary!.version).toBe(10)
      expect(summary!.inputsCount).toBe(1)
      expect(summary!.signingInput?.inputIndex).toBe(0)
      expect(summary!.signingInput?.satoshis).toBe(546)
      expect(summary!.signingInput?.sigtypeLabel).toBe('ALL | FORKID (0x41)')
      expect(summary!.signingInput?.scriptKind).toBe('contract')
      expect(summary!.signingInput?.scriptLabel).toContain('MRC721 Sell (SPACE)')

      expect(summary!.outputs[0].kind).toBe('p2pkh')
      expect(summary!.outputs[0].address).toBe(address)
      expect(summary!.outputs[1].kind).toBe('op_return')
      expect(summary!.outputs[1].data).toBe('(padding output)')
      expect(summary!.outputs[2].kind).toBe('contract')
      expect(summary!.outputs[2].label).toContain('MRC721 Sell (SPACE)')
      expect(summary!.outputs[3].label).toContain('MRC721 Sell (FT)')
      expect(summary!.outputs[4].label).toContain('MRC721 Buy Escrow')
    })

    it('still decodes TxComposer serialized transactions and formats sighash flags', () => {
      const composer = new TxComposer()
      composer.tx.version = 10
      composer.appendP2PKHInput({
        address: new mvc.Address(address, 'livenet'),
        txId: '33'.repeat(32),
        outputIndex: 0,
        satoshis: 5000,
      })
      composer.appendP2PKHOutput({
        address: new mvc.Address(address, 'livenet'),
        satoshis: 4500,
      })
      const summary = summarizeMvcTx({ txComposer: composer.serialize() })
      expect(summary).not.toBeNull()
      expect(summary!.estimatedFee).toBe(500)
      expect(formatSigHashType(0xc1)).toBe('ALL | FORKID | ANYONECANPAY (0xc1)')
    })
  })

  describe('signTransaction against large MRC721 contract scriptHex', () => {
    it('signs a CancelTx contract input with low-S DER+0x41 signature verified by ECDSA', async () => {
      const contractScript = buildSyntheticProtoScript(104, 4446)
      const tx = new mvc.Transaction()
      tx.version = 10
      tx.addInput(
        new mvc.Transaction.Input({
          prevTxId: '44'.repeat(32),
          outputIndex: 0,
          script: mvc.Script.empty(),
        }),
        contractScript,
        546
      )
      tx.addOutput(
        new mvc.Transaction.Output({
          script: mvc.Script.buildPublicKeyHashOut(address),
          satoshis: 546,
        })
      )

      const res = await signTransaction({
        txHex: tx.toString(),
        scriptHex: contractScript.toHex(),
        inputIndex: 0,
        satoshis: 546,
        sigtype: 0x41,
      })

      expect('sig' in res).toBe(true)
      if (!('sig' in res) || !res.sig) return

      expect(res.publicKey).toBe(publicKey.toString())
      expect(res.sigtype).toBe(0x41)
      expect(res.sig.endsWith('41')).toBe(true)
      expect(res.txid).toBe(tx.id)

      const sigBuf = Buffer.from(res.sig, 'hex')
      expect(sigBuf[sigBuf.length - 1]).toBe(0x41)
      const sigObj = mvc.crypto.Signature.fromDER(sigBuf.subarray(0, -1))
      const halfN = mvc.crypto.Point.getN().div(new BN(2))
      expect(sigObj.s.lte(halfN)).toBe(true)

      const expectedSighash = mvc.Transaction.Sighash.sighash(tx, 0x41, 0, contractScript, new BN(546))
      expect(mvc.crypto.ECDSA.verify(expectedSighash, sigObj, publicKey, 'little')).toBe(true)
    })

    it('rejects out-of-range inputIndex, missing scriptHex, and negative satoshis', async () => {
      const tx = new mvc.Transaction()
      tx.version = 10
      tx.addInput(
        new mvc.Transaction.Input({
          prevTxId: '55'.repeat(32),
          outputIndex: 0,
          script: mvc.Script.empty(),
        }),
        mvc.Script.buildPublicKeyHashOut(address),
        546
      )

      await expect(
        signTransaction({ txHex: tx.toString(), scriptHex: '76a914', inputIndex: 2, satoshis: 546 })
      ).rejects.toThrow('Invalid inputIndex 2')

      await expect(
        signTransaction({ txHex: tx.toString(), scriptHex: '', inputIndex: 0, satoshis: 546 })
      ).rejects.toThrow('Missing scriptHex')

      await expect(
        signTransaction({ txHex: tx.toString(), scriptHex: '76a914', inputIndex: 0, satoshis: -1 })
      ).rejects.toThrow('Invalid satoshis amount')
    })
  })
})
