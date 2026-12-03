import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as bitcoin from 'bitcoinjs-lib'
import * as ecc from '@bitcoinerlab/secp256k1'
import { AddressType, BtcWallet, CoinType, ScriptType, SignType } from '@metalet/utxo-wallet-service'
import {
  DEFAULT_FALLBACK_OUTPUT_BYTES,
  MIN_BTC_SEND_AMOUNT_SATS,
  MIN_SAFE_CHANGE_SATS,
  MIN_SPENDABLE_BTC_UTXO_SATS,
  buildAndSignBtcSendTx,
  calculateBtcFee,
  calculateMaxSendableBtc,
  estimateBtcTxVSize,
  filterSpendableBtcUtxos,
  formatSatsToBtcString,
  getRecipientOutputBytes,
  isSpendableBtcUtxo,
  outpointKey,
  selectBtcUtxosForSend,
} from '../btc-send'
import type { UTXO } from '@/queries/utxos'

bitcoin.initEccLib(ecc)

const TEST_MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'

function makeWallet(addressType: AddressType, network: 'mainnet' | 'testnet' = 'mainnet') {
  return new BtcWallet({
    mnemonic: TEST_MNEMONIC,
    network,
    coinType: CoinType.BTC,
    addressType,
    addressIndex: 0,
  })
}

function makeFakePrevTxHex(address: string, satoshis: number, outputIndex = 0): { txId: string; rawTx: string } {
  const tx = new bitcoin.Transaction()
  tx.version = 2
  tx.addInput(Buffer.alloc(32, 0xaa), 0)
  const outputScript = bitcoin.address.toOutputScript(address, bitcoin.networks.bitcoin)
  for (let i = 0; i <= outputIndex; i++) {
    tx.addOutput(outputScript, i === outputIndex ? satoshis : 1000)
  }
  return { txId: tx.getId(), rawTx: tx.toHex() }
}

function makeUtxosForWallet(wallet: BtcWallet, values: number[], confirmedFlags?: boolean[]): UTXO[] {
  const address = wallet.getAddress()
  const isLegacy = wallet.getScriptType() === ScriptType.P2PKH
  return values.map((satoshis, idx) => {
    const confirmed = confirmedFlags ? confirmedFlags[idx] : true
    if (isLegacy) {
      const { txId, rawTx } = makeFakePrevTxHex(address, satoshis, idx)
      return { txId, outputIndex: idx, satoshis, confirmed, rawTx }
    }
    const txId = `${(idx + 1).toString(16).padStart(2, '0')}`.repeat(32)
    return { txId, outputIndex: idx, satoshis, confirmed }
  })
}

describe('BTC protected UTXO filtering', () => {
  it('excludes <1000 sat UTXOs and allows >=1000 sat plain BTC UTXOs', () => {
    const utxos: UTXO[] = [
      { txId: '11'.repeat(32), outputIndex: 0, satoshis: 546, confirmed: true },
      { txId: '22'.repeat(32), outputIndex: 0, satoshis: 600, confirmed: true },
      { txId: '33'.repeat(32), outputIndex: 0, satoshis: 999, confirmed: true },
      { txId: '44'.repeat(32), outputIndex: 0, satoshis: 1000, confirmed: true },
      { txId: '55'.repeat(32), outputIndex: 1, satoshis: 50000, confirmed: false },
    ]

    const filtered = filterSpendableBtcUtxos(utxos)
    expect(filtered.map((u) => u.satoshis)).toEqual([1000, 50000])
    expect(MIN_SPENDABLE_BTC_UTXO_SATS).toBe(1000)
  })

  it('excludes UTXOs carrying inscriptions, MRC20, runes, atomicals, or pins even if >=1000 sats', () => {
    const utxos: UTXO[] = [
      { txId: 'aa'.repeat(32), outputIndex: 0, satoshis: 10000, confirmed: true, inscriptions: [{ id: 'ins1', num: 1 }] },
      { txId: 'bb'.repeat(32), outputIndex: 0, satoshis: 10000, confirmed: true, inscriptions: 'ins-id-1' as unknown as UTXO['inscriptions'] },
      { txId: 'cc'.repeat(32), outputIndex: 0, satoshis: 10000, confirmed: true, mrc20s: [{ tick: 'META' }] },
      {
        txId: 'dd'.repeat(32),
        outputIndex: 0,
        satoshis: 10000,
        confirmed: true,
        runes: [{ rune: 'TEST', runeId: '1:0', amount: '10', spacedRune: 'TEST', symbol: 'T', divisibility: 0 }],
      },
      { txId: 'ee'.repeat(32), outputIndex: 0, satoshis: 10000, confirmed: true, pins: [{ id: 'pin1' }] },
      // Empty / null markers should NOT be treated as protected
      { txId: '11'.repeat(32), outputIndex: 0, satoshis: 25000, confirmed: true, inscriptions: [] },
      { txId: '22'.repeat(32), outputIndex: 0, satoshis: 35000, confirmed: true, inscriptions: '' as unknown as UTXO['inscriptions'] },
      { txId: '33'.repeat(32), outputIndex: 0, satoshis: 45000, confirmed: true, inscriptions: null },
    ]

    const filtered = filterSpendableBtcUtxos(utxos)
    expect(filtered.map((u) => u.satoshis)).toEqual([25000, 35000, 45000])
  })

  it('excludes explicit protected MRC20 outpoints even when satoshis >= 1000 and deduplicates', () => {
    const mrc20TxId = 'ab'.repeat(32)
    const plainTxId = 'cd'.repeat(32)
    const protectedOutpoints = new Set([outpointKey(mrc20TxId, 1)])

    const utxos: UTXO[] = [
      { txId: mrc20TxId, outputIndex: 1, satoshis: 5000, confirmed: true },
      { txId: mrc20TxId, outputIndex: 0, satoshis: 5000, confirmed: true }, // different vout -> safe
      { txId: plainTxId, outputIndex: 0, satoshis: 100000, confirmed: true },
      { txId: plainTxId, outputIndex: 0, satoshis: 100000, confirmed: true }, // duplicate
    ]

    expect(isSpendableBtcUtxo(utxos[0], protectedOutpoints)).toBe(false)
    expect(isSpendableBtcUtxo(utxos[1], protectedOutpoints)).toBe(true)

    const filtered = filterSpendableBtcUtxos(utxos, protectedOutpoints)
    expect(filtered).toHaveLength(2)
    expect(filtered.map((u) => `${u.txId}:${u.outputIndex}`)).toEqual([
      `${mrc20TxId}:0`,
      `${plainTxId}:0`,
    ])
  })
})

describe('BTC fee & vSize calculations', () => {
  it('computes exact output bytes for all standard BTC address types and falls back to 43', () => {
    const p2pkh = makeWallet(AddressType.Legacy).getAddress()
    const p2sh = makeWallet(AddressType.NestedSegwit).getAddress()
    const p2wpkh = makeWallet(AddressType.NativeSegwit).getAddress()
    const p2tr = makeWallet(AddressType.Taproot).getAddress()

    expect(getRecipientOutputBytes(p2pkh, bitcoin.networks.bitcoin)).toBe(34)
    expect(getRecipientOutputBytes(p2sh, bitcoin.networks.bitcoin)).toBe(32)
    expect(getRecipientOutputBytes(p2wpkh, bitcoin.networks.bitcoin)).toBe(31)
    expect(getRecipientOutputBytes(p2tr, bitcoin.networks.bitcoin)).toBe(43)
    expect(getRecipientOutputBytes('', bitcoin.networks.bitcoin)).toBe(DEFAULT_FALLBACK_OUTPUT_BYTES)
    expect(getRecipientOutputBytes('not-an-address', bitcoin.networks.bitcoin)).toBe(DEFAULT_FALLBACK_OUTPUT_BYTES)
  })

  it('uses Decimal ceil for fee calculation without IEEE-754 float artifacts', () => {
    // 110 * 1.1 in JS float is 121.00000000000001 -> Math.ceil would erroneously return 122!
    expect(calculateBtcFee(110, 1.1)).toBe(121)
    expect(calculateBtcFee(111, 1.5)).toBe(167)
    expect(calculateBtcFee(141, 10)).toBe(1410)
    expect(calculateBtcFee(110, 0)).toBe(0)
    expect(calculateBtcFee(110, -5)).toBe(0)
  })

  it('formats satoshis cleanly to non-scientific BTC decimal string', () => {
    expect(formatSatsToBtcString(1000)).toBe('0.00001')
    expect(formatSatsToBtcString(998220)).toBe('0.0099822')
    expect(formatSatsToBtcString(100000000)).toBe('1')
    expect(formatSatsToBtcString(0)).toBe('0')
  })
})

describe('calculateMaxSendableBtc', () => {
  const recipientP2wpkh = makeWallet(AddressType.NativeSegwit).getAddress()

  it('computes exact max transferable BTC for 1,000,000 safe sats while excluding MRC20/BRC20/546-sat UTXOs', () => {
    const mrc20TxId = 'ff'.repeat(32)
    const utxos: UTXO[] = [
      { txId: '11'.repeat(32), outputIndex: 0, satoshis: 600000, confirmed: true },
      { txId: '22'.repeat(32), outputIndex: 0, satoshis: 400000, confirmed: true },
      // Protected carriers that must NEVER be counted or spent
      { txId: '33'.repeat(32), outputIndex: 0, satoshis: 546, confirmed: true }, // BRC20/PIN carrier
      { txId: '44'.repeat(32), outputIndex: 0, satoshis: 546, confirmed: true }, // MRC20 carrier
      { txId: '55'.repeat(32), outputIndex: 0, satoshis: 2000, confirmed: true, inscriptions: [{ id: 'ins', num: 1 }] },
      { txId: mrc20TxId, outputIndex: 0, satoshis: 5000, confirmed: true }, // explicitly marked MRC20 >=1000
    ]

    const result = calculateMaxSendableBtc({
      utxos,
      scriptType: ScriptType.P2WPKH,
      feeRate: 10,
      recipientAddress: recipientP2wpkh,
      network: bitcoin.networks.bitcoin,
      protectedOutpoints: new Set([outpointKey(mrc20TxId, 0)]),
    })

    // 2 P2WPKH inputs + 1 P2WPKH output:
    // header = 42 WU, inputs = 2 * 272 = 544 WU, output = 31 * 4 = 124 WU -> total = 710 WU -> ceil(710/4) = 178 vB
    expect(result.spendableTotalSats).toBe(1000000)
    expect(result.estimatedVSize).toBe(178)
    expect(result.estimatedFeeSats).toBe(1780)
    expect(result.maxSendableSats).toBe(1000000 - 1780)
    expect(result.selectedUtxos).toHaveLength(2)
    expect(result.excludedUneconomicalCount).toBe(0)
  })

  it('excludes uneconomical small UTXOs at high fee rates to maximize net transferable amount', () => {
    const utxos: UTXO[] = [
      { txId: '11'.repeat(32), outputIndex: 0, satoshis: 1000000, confirmed: true },
      { txId: '22'.repeat(32), outputIndex: 0, satoshis: 1200, confirmed: true }, // costs 68*50 = 3400 sats!
    ]

    const result = calculateMaxSendableBtc({
      utxos,
      scriptType: ScriptType.P2WPKH,
      feeRate: 50,
      recipientAddress: recipientP2wpkh,
      network: bitcoin.networks.bitcoin,
    })

    // Spending only 1,000,000 (110 vB * 50 = 5500 fee -> net 994,500) beats spending both (178 vB * 50 = 8900 -> net 992,300)
    expect(result.selectedUtxos).toHaveLength(1)
    expect(result.selectedUtxos[0].satoshis).toBe(1000000)
    expect(result.estimatedVSize).toBe(110)
    expect(result.estimatedFeeSats).toBe(5500)
    expect(result.maxSendableSats).toBe(994500)
    expect(result.excludedUneconomicalCount).toBe(1)
  })

  it('returns 0 when spendable balance minus fee is below 1000 sats minimum', () => {
    const utxos: UTXO[] = [
      { txId: '11'.repeat(32), outputIndex: 0, satoshis: 1500, confirmed: true },
    ]

    const result = calculateMaxSendableBtc({
      utxos,
      scriptType: ScriptType.P2WPKH,
      feeRate: 10,
      recipientAddress: recipientP2wpkh,
      network: bitcoin.networks.bitcoin,
    })

    expect(result.maxSendableSats).toBe(0)
    expect(result.selectedUtxos).toHaveLength(0)
  })

  it('handles >253 inputs across varint boundary accurately', () => {
    const utxos: UTXO[] = Array.from({ length: 260 }, (_, i) => ({
      txId: i.toString(16).padStart(64, '0'),
      outputIndex: 0,
      satoshis: 10000,
      confirmed: true,
    }))

    const result = calculateMaxSendableBtc({
      utxos,
      scriptType: ScriptType.P2TR,
      feeRate: 2,
      recipientAddress: recipientP2wpkh,
      network: bitcoin.networks.bitcoin,
    })

    const expectedVSize = estimateBtcTxVSize({
      scriptType: ScriptType.P2TR,
      inputCount: 260,
      outputBytesList: [31],
    })
    expect(result.estimatedVSize).toBe(expectedVSize)
    expect(result.maxSendableSats).toBe(260 * 10000 - expectedVSize * 2)
  })
})

describe('buildAndSignBtcSendTx across all 4 BTC script types', () => {
  const walletTypes = [
    { name: 'P2PKH (Legacy)', type: AddressType.Legacy },
    { name: 'P2SH-P2WPKH (Nested SegWit)', type: AddressType.NestedSegwit },
    { name: 'P2WPKH (Native SegWit)', type: AddressType.NativeSegwit },
    { name: 'P2TR (Taproot)', type: AddressType.Taproot },
  ]

  const recipientAddresses = [
    { name: 'P2PKH', address: makeWallet(AddressType.Legacy).getAddress() },
    { name: 'P2SH', address: makeWallet(AddressType.NestedSegwit).getAddress() },
    { name: 'P2WPKH', address: makeWallet(AddressType.NativeSegwit).getAddress() },
    { name: 'P2TR', address: makeWallet(AddressType.Taproot).getAddress() },
  ]

  for (const { name, type } of walletTypes) {
    it(`sweeps exact max transferable BTC cleanly for ${name} across all recipient types and never spends protected UTXOs`, () => {
      const wallet = makeWallet(type)
      const safeUtxos = makeUtxosForWallet(wallet, [600000, 400000])
      const protectedSmall = makeUtxosForWallet(wallet, [546])[0]
      protectedSmall.txId = '99'.repeat(32)
      protectedSmall.outputIndex = 7
      const protectedMrc20 = makeUtxosForWallet(wallet, [5000])[0]
      protectedMrc20.txId = '88'.repeat(32)
      protectedMrc20.outputIndex = 3
      const protectedOutpoints = new Set([outpointKey(protectedMrc20.txId, protectedMrc20.outputIndex)])

      const allUtxos = [...safeUtxos, protectedSmall, protectedMrc20]
      const feeRate = 10

      for (const recipient of recipientAddresses) {
        const maxEst = calculateMaxSendableBtc({
          utxos: allUtxos,
          scriptType: wallet.getScriptType(),
          feeRate,
          recipientAddress: recipient.address,
          network: wallet.getNetwork(),
          protectedOutpoints,
        })

        expect(maxEst.maxSendableSats).toBeGreaterThan(990000)

        // Verify the old SDK signTx(SignType.SEND) would have failed on this exact max amount due to ghost change output!
        expect(() =>
          wallet.signTx(SignType.SEND, {
            utxos: safeUtxos,
            feeRate,
            outputs: [{ address: recipient.address, satoshis: maxEst.maxSendableSats }],
          })
        ).toThrow(/Insufficient funds/)

        // Our builder succeeds cleanly with 1 output (no change left behind) and fee >= ceil(vSize * feeRate)!
        const signed = buildAndSignBtcSendTx({
          wallet,
          utxos: allUtxos,
          recipient: recipient.address,
          amountSats: maxEst.maxSendableSats,
          feeRate,
          protectedOutpoints,
        })

        const decoded = bitcoin.Transaction.fromHex(signed.rawTx)
        expect(decoded.outs).toHaveLength(1)
        expect(decoded.outs[0].value).toBe(maxEst.maxSendableSats)
        expect(decoded.virtualSize()).toBeLessThanOrEqual(maxEst.estimatedVSize)
        expect(signed.vSize).toBe(decoded.virtualSize())
        expect(signed.fee).toBe(1000000 - maxEst.maxSendableSats)
        expect(signed.fee).toBeGreaterThanOrEqual(calculateBtcFee(decoded.virtualSize(), feeRate))

        // Confirm neither protected UTXO was included as an input
        const spentTxIds = decoded.ins.map((input) => Buffer.from(input.hash).reverse().toString('hex'))
        expect(spentTxIds).not.toContain(protectedSmall.txId)
        expect(spentTxIds).not.toContain(protectedMrc20.txId)
      }
    })
  }

  it('max estimated before recipient is entered (fallback 43B) is always sendable to any recipient address type', () => {
    const wallet = makeWallet(AddressType.Taproot)
    const utxos = makeUtxosForWallet(wallet, [500000, 500000])
    const feeRate = 12

    // User clicks Max BEFORE typing recipient address
    const fallbackMax = calculateMaxSendableBtc({
      utxos,
      scriptType: wallet.getScriptType(),
      feeRate,
      recipientAddress: '',
      network: wallet.getNetwork(),
    })

    for (const recipient of recipientAddresses) {
      const signed = buildAndSignBtcSendTx({
        wallet,
        utxos,
        recipient: recipient.address,
        amountSats: fallbackMax.maxSendableSats,
        feeRate,
      })
      const decoded = bitcoin.Transaction.fromHex(signed.rawTx)
      expect(decoded.outs).toHaveLength(1)
      expect(decoded.outs[0].value).toBe(fallbackMax.maxSendableSats)
      expect(signed.fee).toBeGreaterThanOrEqual(calculateBtcFee(decoded.virtualSize(), feeRate))
    }
  })

  it('produces a clean >=1000 sat change output on normal partial transfers and never creates trapped 546..999 sat change', () => {
    const wallet = makeWallet(AddressType.NativeSegwit)
    const recipient = makeWallet(AddressType.Taproot).getAddress()
    const utxos = makeUtxosForWallet(wallet, [500000])
    const feeRate = 10

    // Normal partial transfer (change >> 1000 sats)
    const normalSigned = buildAndSignBtcSendTx({
      wallet,
      utxos,
      recipient,
      amountSats: 200000,
      feeRate,
    })
    const normalTx = bitcoin.Transaction.fromHex(normalSigned.rawTx)
    expect(normalTx.outs).toHaveLength(2)
    expect(normalTx.outs[0].value).toBe(200000)
    expect(normalTx.outs[1].value).toBeGreaterThanOrEqual(MIN_SAFE_CHANGE_SATS)
    expect(normalSigned.fee).toBe(calculateBtcFee(normalTx.virtualSize(), feeRate))

    // Edge transfer where 2-output change would land in the trapped 546..999 sat zone:
    // 1-in-2-out (P2WPKH->P2TR+P2WPKH) is ~153 vB -> 1530 sat fee.
    // Sending 497,700 leaves 500000 - 497700 - 1530 = 770 sats (<1000!)
    const nearSweepSigned = buildAndSignBtcSendTx({
      wallet,
      utxos,
      recipient,
      amountSats: 497700,
      feeRate,
    })
    const nearSweepTx = bitcoin.Transaction.fromHex(nearSweepSigned.rawTx)
    expect(nearSweepTx.outs).toHaveLength(1)
    expect(nearSweepTx.outs[0].value).toBe(497700)
    expect(nearSweepSigned.fee).toBe(2300)
  })

  it('selects an extra UTXO when doing so creates >=1000 sat change at a lower total fee than burning residual sats', () => {
    const wallet = makeWallet(AddressType.NativeSegwit)
    const recipient = makeWallet(AddressType.NativeSegwit).getAddress()
    const utxos = makeUtxosForWallet(wallet, [500000, 500000])
    const feeRate = 1

    // With 1 input [500000] and amount=499200:
    // 1-in-2-out fee=141 -> change=659 (<1000!). Dropping change would pay 800 sat fee.
    // With 2 inputs [500000, 500000]: 2-in-2-out fee=209 -> change=500591 >= 1000! Fee 209 < 800!
    const selection = selectBtcUtxosForSend({
      utxos,
      amountSats: 499200,
      scriptType: ScriptType.P2WPKH,
      feeRate,
      recipientAddress: recipient,
      network: bitcoin.networks.bitcoin,
    })

    expect(selection.selectedUtxos).toHaveLength(2)
    expect(selection.hasChange).toBe(true)
    expect(selection.estimatedFeeSats).toBeLessThan(800)
    expect(selection.changeSats).toBeGreaterThanOrEqual(MIN_SAFE_CHANGE_SATS)
  })

  it('rejects amounts below 1000 sats, invalid recipient, and amounts exceeding maxSendableSats', () => {
    const wallet = makeWallet(AddressType.NativeSegwit)
    const recipient = makeWallet(AddressType.NativeSegwit).getAddress()
    const utxos = makeUtxosForWallet(wallet, [10000])

    expect(() =>
      buildAndSignBtcSendTx({
        wallet,
        utxos,
        recipient,
        amountSats: MIN_BTC_SEND_AMOUNT_SATS - 1,
        feeRate: 5,
      })
    ).toThrow(/Minimum amount/)

    expect(() =>
      buildAndSignBtcSendTx({
        wallet,
        utxos,
        recipient: 'invalid-btc-address',
        amountSats: 5000,
        feeRate: 5,
      })
    ).toThrow(/Invalid recipient/)

    const maxEst = calculateMaxSendableBtc({
      utxos,
      scriptType: wallet.getScriptType(),
      feeRate: 5,
      recipientAddress: recipient,
      network: wallet.getNetwork(),
    })

    expect(() =>
      buildAndSignBtcSendTx({
        wallet,
        utxos,
        recipient,
        amountSats: maxEst.maxSendableSats + 1,
        feeRate: 5,
      })
    ).toThrow(/Insufficient funds/)
  })

  it('signs exact max-sweep cleanly on testnet as well', () => {
    const testnetWallet = makeWallet(AddressType.NativeSegwit, 'testnet')
    const testnetRecipient = makeWallet(AddressType.Taproot, 'testnet').getAddress()
    const utxos: UTXO[] = [
      { txId: 'ab'.repeat(32), outputIndex: 0, satoshis: 100000, confirmed: true },
    ]
    const feeRate = 5
    const maxEst = calculateMaxSendableBtc({
      utxos,
      scriptType: testnetWallet.getScriptType(),
      feeRate,
      recipientAddress: testnetRecipient,
      network: testnetWallet.getNetwork(),
    })

    const signed = buildAndSignBtcSendTx({
      wallet: testnetWallet,
      utxos,
      recipient: testnetRecipient,
      amountSats: maxEst.maxSendableSats,
      feeRate,
    })

    const decoded = bitcoin.Transaction.fromHex(signed.rawTx)
    expect(decoded.outs).toHaveLength(1)
    expect(decoded.outs[0].value).toBe(maxEst.maxSendableSats)
    expect(signed.fee).toBeGreaterThanOrEqual(calculateBtcFee(decoded.virtualSize(), feeRate))
  })
})

describe('getSafeSpendableBtcUtxos API integration', () => {
  const apiMocks = vi.hoisted(() => ({
    getMap: new Map<string, any>(),
    rawTxMock: vi.fn(),
  }))

  vi.mock('@/lib/network', () => ({
    getNet: () => 'livenet',
  }))

  vi.mock('@/queries/transaction', () => ({
    fetchBtcTxHex: apiMocks.rawTxMock,
  }))

  vi.mock('@/queries/request', () => ({
    mempoolApi: vi.fn(),
    metaletApiV4: vi.fn(),
    metaletApiV3: (path: string) => ({
      get: async (params: Record<string, string>) => {
        const handler = apiMocks.getMap.get(path)
        if (!handler) return []
        return handler(params)
      },
    }),
  }))

  beforeEach(() => {
    apiMocks.getMap.clear()
    apiMocks.rawTxMock.mockReset()
  })

  it('excludes <1000 sat carriers, inscription UTXOs, and explicit MRC20 outpoints', async () => {
    const { getSafeSpendableBtcUtxos } = await import('@/queries/utxos')

    const mrc20TxId = '12'.repeat(32)
    const txPointTxId = '34'.repeat(32)
    const safeTxId = '56'.repeat(32)

    apiMocks.getMap.set('/address/btc-utxo', () => [
      { txId: 'aa'.repeat(32), outputIndex: 0, satoshis: 546, confirmed: true },
      { txId: 'bb'.repeat(32), outputIndex: 0, satoshis: 5000, confirmed: true, inscriptions: [{ inscriptionId: 'ins1' }] },
      { txId: mrc20TxId, outputIndex: 0, satoshis: 2000, confirmed: true }, // MRC20 carrier >=1000 sat!
      { txId: txPointTxId, outputIndex: 2, satoshis: 3000, confirmed: true }, // MRC20 via txPoint!
      { txId: safeTxId, outputIndex: 0, satoshis: 100000, confirmed: true },
    ])

    apiMocks.getMap.set('/mrc20/address/balance-list', () => ({
      total: 1,
      list: [{ mrc20Id: 'tick-1' }],
    }))

    apiMocks.getMap.set('/mrc20/address/utxo', () => ({
      total: 1,
      list: [
        {
          txId: mrc20TxId,
          outputIndex: 0,
          mrc20s: [{ txPoint: `${txPointTxId}:2` }],
        },
      ],
    }))

    const utxos = await getSafeSpendableBtcUtxos('bc1qtest', false, true)
    expect(utxos).toHaveLength(1)
    expect(utxos[0].txId).toBe(safeTxId)
    expect(utxos[0].satoshis).toBe(100000)
  })

  it('falls back gracefully to <1000 sat and inscription filtering if MRC20 endpoint fails', async () => {
    const { getSafeSpendableBtcUtxos } = await import('@/queries/utxos')
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const safeTxId = '78'.repeat(32)
    apiMocks.getMap.set('/address/btc-utxo', () => [
      { txId: 'aa'.repeat(32), outputIndex: 0, satoshis: 546, confirmed: true },
      { txId: 'bb'.repeat(32), outputIndex: 0, satoshis: 1500, confirmed: true, inscriptions: ['ins'] },
      { txId: safeTxId, outputIndex: 1, satoshis: 80000, confirmed: true },
    ])
    apiMocks.getMap.set('/mrc20/address/balance-list', () => {
      throw new Error('MRC20 service unavailable')
    })

    const utxos = await getSafeSpendableBtcUtxos('bc1qtest', false, true)
    expect(utxos).toHaveLength(1)
    expect(utxos[0].txId).toBe(safeTxId)
    expect(warnSpy).toHaveBeenCalled()
    warnSpy.mockRestore()
  })
})
