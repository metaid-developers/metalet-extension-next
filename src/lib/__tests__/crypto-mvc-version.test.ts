import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BN, mvc } from 'meta-contract'

const TEST_MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const TEST_PASSWORD = 'test-password-123456'
const TEST_ROOT_PATH = "m/44'/10001'/0'"
const TEST_DERIVE_PATH = `${TEST_ROOT_PATH}/0/0`

const mocks = vi.hoisted(() => ({
  getNetwork: vi.fn(),
  getPassword: vi.fn(),
  getActiveWalletOnlyAccount: vi.fn(),
  getCurrentWallet: vi.fn(),
  getMvcRootPath: vi.fn(),
  fetchMvcTxHex: vi.fn(),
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
  fetchMvcTxHex: mocks.fetchMvcTxHex,
}))

vi.mock('@/queries/utxos', () => ({
  fetchUtxos: vi.fn(async () => []),
}))

vi.mock('@/lib/metadata', () => ({
  parseLocalTransaction: vi.fn(async () => ({ messages: [], outputIndex: null })),
}))

import {
  MIN_MVC_TX_VERSION,
  assertValidMvcTxVersion,
  encrypt,
  signTransaction,
  signTransactions,
} from '../crypto'
import * as SignTransactionAction from '../actions/sign-transaction'
import * as SignTransactionsAction from '../actions/sign-transactions'
import * as PreviewTransactionAction from '../actions/preview-transaction'

function deriveTestKey() {
  const mneObj = mvc.Mnemonic.fromString(TEST_MNEMONIC)
  const hdpk = mneObj.toHDPrivateKey('', 'mainnet')
  const privateKey = hdpk.deriveChild(TEST_DERIVE_PATH).privateKey
  const publicKey = privateKey.toPublicKey()
  const address = publicKey.toAddress('mainnet').toString()
  const lockingScript = mvc.Script.buildPublicKeyHashOut(address)
  return { privateKey, publicKey, address, lockingScript }
}

function buildUnsignedMvcTx({
  version,
  prevTxId,
  outputIndex = 0,
  inputSatoshis = 10000,
  outputSatoshis = 9000,
  toAddress,
}: {
  version: number
  prevTxId: string
  outputIndex?: number
  inputSatoshis?: number
  outputSatoshis?: number
  toAddress: string
}) {
  const tx = new mvc.Transaction()
  tx.version = version
  tx.addInput(
    new mvc.Transaction.Input({
      prevTxId,
      outputIndex,
      script: mvc.Script.empty(),
    }),
    mvc.Script.buildPublicKeyHashOut(toAddress),
    inputSatoshis
  )
  tx.addOutput(
    new mvc.Transaction.Output({
      script: mvc.Script.buildPublicKeyHashOut(toAddress),
      satoshis: outputSatoshis,
    })
  )
  return tx
}

describe('MVC transaction version guard', () => {
  const { publicKey, address, lockingScript } = deriveTestKey()
  const encryptedMnemonic = encrypt(TEST_MNEMONIC, TEST_PASSWORD)

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getNetwork.mockResolvedValue('mainnet')
    mocks.getPassword.mockResolvedValue(TEST_PASSWORD)
    mocks.getActiveWalletOnlyAccount.mockResolvedValue({
      mnemonic: encryptedMnemonic,
    })
    mocks.getCurrentWallet.mockResolvedValue({
      getPath: () => TEST_DERIVE_PATH,
      getAddress: () => address,
    })
    mocks.getMvcRootPath.mockResolvedValue(TEST_ROOT_PATH)
    mocks.fetchMvcTxHex.mockResolvedValue(undefined)
  })

  describe('assertValidMvcTxVersion', () => {
    it('rejects versions below MIN_MVC_TX_VERSION', () => {
      expect(MIN_MVC_TX_VERSION).toBe(10)

      for (const version of [-1, 0, 1, 2, 9]) {
        const tx = new mvc.Transaction()
        tx.version = version
        expect(() => assertValidMvcTxVersion(tx)).toThrow(
          `Unsupported MVC transaction version ${version}: minimum required version is 10`
        )
      }
    })

    it('accepts version >= 10', () => {
      for (const version of [10, 11]) {
        const tx = new mvc.Transaction()
        tx.version = version
        expect(() => assertValidMvcTxVersion(tx)).not.toThrow()
      }
    })
  })

  describe('signTransaction', () => {
    const dummyPrevTxId = '11'.repeat(32)

    it('rejects version 1 and version 2 before accessing wallet keys', async () => {
      for (const version of [1, 2]) {
        const tx = buildUnsignedMvcTx({
          version,
          prevTxId: dummyPrevTxId,
          toAddress: address,
        })

        await expect(
          signTransaction({
            txHex: tx.toString(),
            scriptHex: lockingScript.toHex(),
            inputIndex: 0,
            satoshis: 10000,
          })
        ).rejects.toThrow(
          `Unsupported MVC transaction version ${version}: minimum required version is 10`
        )

        expect(mocks.getActiveWalletOnlyAccount).not.toHaveBeenCalled()
      }
    })

    it('signs a valid version 10 transaction and produces verifiable signature', async () => {
      const tx = buildUnsignedMvcTx({
        version: 10,
        prevTxId: dummyPrevTxId,
        toAddress: address,
      })
      const sigtype = mvc.crypto.Signature.SIGHASH_ALL | mvc.crypto.Signature.SIGHASH_FORKID

      const sigResult = await signTransaction({
        txHex: tx.toString(),
        scriptHex: lockingScript.toHex(),
        inputIndex: 0,
        satoshis: 10000,
      })

      expect(sigResult).toHaveProperty('sig')
      expect(sigResult).toHaveProperty('publicKey', publicKey.toString())
      expect(sigResult.txid).toBe(tx.id)

      const signedTxResult = await signTransaction(
        {
          txHex: tx.toString(),
          scriptHex: lockingScript.toHex(),
          inputIndex: 0,
          satoshis: 10000,
        },
        true
      )

      expect('txHex' in signedTxResult && signedTxResult.txHex).toBeTruthy()
      const parsedSigned = new mvc.Transaction((signedTxResult as { txHex: string }).txHex)
      expect(parsedSigned.version).toBe(10)
      expect(signedTxResult.txid).toBe(parsedSigned.id)

      const sighashBuf = mvc.Transaction.Sighash.sighash(
        tx,
        sigtype,
        0,
        lockingScript,
        new BN(10000)
      )
      const sigTxBuf = Buffer.from((sigResult as { sig: string }).sig, 'hex')
      expect(sigTxBuf[sigTxBuf.length - 1]).toBe(sigtype)
      const sigObj = mvc.crypto.Signature.fromDER(sigTxBuf.subarray(0, -1))
      expect(mvc.crypto.ECDSA.verify(sighashBuf, sigObj, publicKey, 'little')).toBe(true)
    })

    it('propagates version errors through sign-transaction and preview-transaction actions', async () => {
      const v1Tx = buildUnsignedMvcTx({
        version: 1,
        prevTxId: dummyPrevTxId,
        toAddress: address,
      })
      const params = {
        transaction: {
          txHex: v1Tx.toString(),
          scriptHex: lockingScript.toHex(),
          inputIndex: 0,
          satoshis: 10000,
        },
      }

      await expect(SignTransactionAction.process(params)).rejects.toThrow(
        'Unsupported MVC transaction version 1: minimum required version is 10'
      )
      await expect(
        PreviewTransactionAction.process(params, { password: TEST_PASSWORD })
      ).rejects.toThrow('Unsupported MVC transaction version 1: minimum required version is 10')
    })
  })

  describe('signTransactions', () => {
    const fundingPrevTxId = '22'.repeat(32)

    it('rejects single version 1 and version 2 transactions', async () => {
      for (const version of [1, 2]) {
        const tx = buildUnsignedMvcTx({
          version,
          prevTxId: fundingPrevTxId,
          toAddress: address,
        })

        await expect(
          signTransactions([
            {
              txHex: tx.toString(),
              scriptHex: lockingScript.toHex(),
              inputIndex: 0,
              satoshis: 10000,
            },
          ])
        ).rejects.toThrow(
          `Unsupported MVC transaction version ${version}: minimum required version is 10`
        )
      }
    })

    it('atomically rejects an entire batch [v10Tx, v2Tx] before signing any transaction', async () => {
      const v10Tx = buildUnsignedMvcTx({
        version: 10,
        prevTxId: fundingPrevTxId,
        toAddress: address,
      })
      const v2Tx = buildUnsignedMvcTx({
        version: 2,
        prevTxId: '33'.repeat(32),
        toAddress: address,
      })

      await expect(
        SignTransactionsAction.process({
          transactions: [
            {
              txHex: v10Tx.toString(),
              scriptHex: lockingScript.toHex(),
              inputIndex: 0,
              satoshis: 10000,
            },
            {
              txHex: v2Tx.toString(),
              scriptHex: lockingScript.toHex(),
              inputIndex: 0,
              satoshis: 10000,
            },
          ],
        })
      ).rejects.toThrow(
        'Unsupported MVC transaction version 2: minimum required version is 10'
      )

      expect(mocks.getActiveWalletOnlyAccount).not.toHaveBeenCalled()
      expect(mocks.fetchMvcTxHex).not.toHaveBeenCalled()
    })

    it('allows signing a version 10 tx spending a historical version 1 preTx UTXO', async () => {
      // Historical on-chain v=1 parent transaction whose output pays to our address
      const historicalPreTx = buildUnsignedMvcTx({
        version: 1,
        prevTxId: '44'.repeat(32),
        inputSatoshis: 20000,
        outputSatoshis: 15000,
        toAddress: address,
      })
      expect(historicalPreTx.version).toBe(1)

      mocks.fetchMvcTxHex.mockImplementation(async (txid: string) => {
        if (txid === historicalPreTx.id) {
          return historicalPreTx.toString()
        }
        return undefined
      })

      const v10SpendingTx = buildUnsignedMvcTx({
        version: 10,
        prevTxId: historicalPreTx.id,
        outputIndex: 0,
        inputSatoshis: 15000,
        outputSatoshis: 14000,
        toAddress: address,
      })

      const results = await signTransactions([
        {
          txHex: v10SpendingTx.toString(),
          scriptHex: lockingScript.toHex(),
          inputIndex: 0,
          satoshis: 15000,
        },
      ])

      expect(mocks.fetchMvcTxHex).toHaveBeenCalledWith(historicalPreTx.id)
      expect(results).toHaveLength(1)

      const signedTx = new mvc.Transaction(results[0].txHex)
      expect(signedTx.version).toBe(10)
      expect(results[0].txid).toBe(signedTx.id)
      expect(signedTx.inputs[0].script.chunks).toHaveLength(2)

      const sigtype = mvc.crypto.Signature.SIGHASH_ALL | mvc.crypto.Signature.SIGHASH_FORKID
      const sighashBuf = mvc.Transaction.Sighash.sighash(
        signedTx,
        sigtype,
        0,
        lockingScript,
        new BN(15000)
      )
      const sigChunkBuf = signedTx.inputs[0].script.chunks[0].buf as Buffer
      expect(sigChunkBuf[sigChunkBuf.length - 1]).toBe(sigtype)
      const sigObj = mvc.crypto.Signature.fromDER(sigChunkBuf.subarray(0, -1))
      expect(mvc.crypto.ECDSA.verify(sighashBuf, sigObj, publicKey, 'little')).toBe(true)
    })

    it('signs dependent version 10 batch transactions in order when spending a v1 preTx', async () => {
      const historicalPreTx = buildUnsignedMvcTx({
        version: 1,
        prevTxId: '55'.repeat(32),
        inputSatoshis: 30000,
        outputSatoshis: 20000,
        toAddress: address,
      })

      mocks.fetchMvcTxHex.mockImplementation(async (txid: string) => {
        if (txid === historicalPreTx.id) {
          return historicalPreTx.toString()
        }
        return undefined
      })

      const tx1 = buildUnsignedMvcTx({
        version: 10,
        prevTxId: historicalPreTx.id,
        outputIndex: 0,
        inputSatoshis: 20000,
        outputSatoshis: 15000,
        toAddress: address,
      })
      const tx2 = buildUnsignedMvcTx({
        version: 10,
        prevTxId: tx1.id,
        outputIndex: 0,
        inputSatoshis: 15000,
        outputSatoshis: 10000,
        toAddress: address,
      })

      const results = await signTransactions([
        {
          txHex: tx1.toString(),
          scriptHex: lockingScript.toHex(),
          inputIndex: 0,
          satoshis: 20000,
        },
        {
          txHex: tx2.toString(),
          scriptHex: lockingScript.toHex(),
          inputIndex: 0,
          satoshis: 15000,
        },
      ])

      expect(results).toHaveLength(2)
      const signed1 = new mvc.Transaction(results[0].txHex)
      const signed2 = new mvc.Transaction(results[1].txHex)
      expect(signed1.version).toBe(10)
      expect(signed2.version).toBe(10)
      expect(signed2.inputs[0].prevTxId.toString('hex')).toBe(signed1.id)
      expect(signed1.inputs[0].script.toBuffer().length).toBeGreaterThan(0)
      expect(signed2.inputs[0].script.toBuffer().length).toBeGreaterThan(0)
    })
  })
})
