import { describe, it, expect, vi } from 'vitest'
import { BN, mvc } from 'meta-contract'

vi.mock('@/lib/storage', () => {
  const store = new Map<string, any>()
  return {
    default: () => ({
      get: vi.fn(async (key: string) => store.get(key)),
      set: vi.fn(async (key: string, val: any) => {
        store.set(key, val)
      }),
      delete: vi.fn(async (key: string) => {
        store.delete(key)
      }),
      clear: vi.fn(async () => {
        store.clear()
      }),
    }),
  }
})
import {
  buildMvcMrc721TransferTx,
  isValidMvcAddress,
  parseOutpoint,
} from '../mrc721-transfer'

function createKeyPair() {
  const privateKey = new mvc.PrivateKey()
  const publicKey = privateKey.toPublicKey()
  const address = publicKey.toAddress('livenet').toString()
  return {
    privateKey,
    wif: privateKey.toWIF(),
    publicKey,
    address,
    lockingScript: mvc.Script.buildPublicKeyHashOut(address),
  }
}

describe('MVC MRC721 on-chain transfer builder', () => {
  const sender = createKeyPair()
  const recipient = createKeyPair()
  const halfN = mvc.crypto.Point.getN().div(new BN(2))

  it('validates MVC addresses and outpoints properly', () => {
    expect(isValidMvcAddress(sender.address, 'mainnet')).toBe(true)
    expect(isValidMvcAddress('12ghVWG1yAgNjzXj4mr3qK9DgyornMUikZ', 'mainnet')).toBe(true)
    expect(isValidMvcAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'mainnet')).toBe(false)
    expect(isValidMvcAddress('not-an-address', 'mainnet')).toBe(false)

    expect(parseOutpoint(`${'ab'.repeat(32)}:0`)).toEqual({ txid: 'ab'.repeat(32), vout: 0 })
    expect(() => parseOutpoint('invalid-outpoint')).toThrow('Invalid MRC721 outpoint')
  })

  it('builds a valid v10 transaction spending a 1-sat MRC721 UTXO at input 0 to recipient output 0', () => {
    const itemTxid = '9bbdd4ff256869adc7dc45dbfb3e6301773b8e0c274707c60aa97c05fe396c57'
    const fundTxid = '11'.repeat(32)
    const built = buildMvcMrc721TransferTx({
      senderWif: sender.wif,
      senderAddress: sender.address,
      recipientAddress: recipient.address,
      itemOutpoint: `${itemTxid}:0`,
      itemOutputValue: 1,
      fundingUtxos: [
        // Include item UTXO in funding list to ensure deduplication works
        { txId: itemTxid, outputIndex: 0, satoshis: 1, height: 100 },
        { txId: fundTxid, outputIndex: 1, satoshis: 5000, height: 120 },
      ],
      feeRate: 1,
      network: 'mainnet',
    })

    const tx = new mvc.Transaction(built.rawTx)
    expect(tx.version).toBe(10)
    expect(built.txId).toBe(tx.id)
    expect(built.outputValue).toBe(1)

    // Input 0 must be the MRC721 item UTXO; Input 1 is the funding UTXO
    expect(tx.inputs).toHaveLength(2)
    expect(tx.inputs[0].prevTxId.toString('hex')).toBe(itemTxid)
    expect(tx.inputs[0].outputIndex).toBe(0)
    expect(tx.inputs[1].prevTxId.toString('hex')).toBe(fundTxid)
    expect(tx.inputs[1].outputIndex).toBe(1)

    // Output 0 must pay exact 1 sat to recipient; Output 1 is change back to sender
    expect(tx.outputs).toHaveLength(2)
    expect(tx.outputs[0].satoshis).toBe(1)
    expect(tx.outputs[0].script.toAddress('livenet').toString()).toBe(recipient.address)
    expect(tx.outputs[1].script.toAddress('livenet').toString()).toBe(sender.address)
    expect(tx.outputs[1].satoshis).toBe(built.changeSatoshis)
    expect(built.fee).toBe(1 + 5000 - 1 - built.changeSatoshis)
    expect(built.fee).toBeGreaterThan(0)
    expect(built.changeOutpoint).toBe(`${built.txId}:1`)

    // Cryptographically verify every input signature (ECDSA + low-S + SIGHASH_ALL|FORKID)
    const sigtype = mvc.crypto.Signature.SIGHASH_ALL | mvc.crypto.Signature.SIGHASH_FORKID
    const inputValues = [1, 5000]
    for (let i = 0; i < tx.inputs.length; i++) {
      const chunks = tx.inputs[i].script.chunks
      expect(chunks).toHaveLength(2)
      const sigChunk = chunks[0].buf as Buffer
      expect(sigChunk[sigChunk.length - 1]).toBe(sigtype)
      const sigObj = mvc.crypto.Signature.fromDER(sigChunk.subarray(0, -1))
      expect(sigObj.s.lte(halfN)).toBe(true)
      const sighash = mvc.Transaction.Sighash.sighash(tx, sigtype, i, sender.lockingScript, new BN(inputValues[i]))
      expect(mvc.crypto.ECDSA.verify(sighash, sigObj, sender.publicKey, 'little')).toBe(true)
    }
  })

  it('preserves 546-sat outputValue and prefers confirmed funding UTXOs over unconfirmed ones', () => {
    const itemTxid = 'aa'.repeat(32)
    const unconfirmedTxid = 'bb'.repeat(32)
    const confirmedTxid = 'cc'.repeat(32)

    const built = buildMvcMrc721TransferTx({
      senderWif: sender.wif,
      senderAddress: sender.address,
      recipientAddress: recipient.address,
      itemOutpoint: `${itemTxid}:2`,
      itemOutputValue: 546,
      fundingUtxos: [
        { txId: unconfirmedTxid, outputIndex: 0, satoshis: 9000, height: 0 },
        { txId: confirmedTxid, outputIndex: 0, satoshis: 2000, height: 200000 },
      ],
      feeRate: 1,
      network: 'mainnet',
    })

    const tx = new mvc.Transaction(built.rawTx)
    expect(tx.version).toBe(10)
    expect(tx.outputs[0].satoshis).toBe(546)
    expect(tx.inputs[1].prevTxId.toString('hex')).toBe(confirmedTxid)
  })

  it('rejects insufficient SPACE balance and invalid BTC recipient addresses', () => {
    const itemTxid = 'dd'.repeat(32)

    expect(() =>
      buildMvcMrc721TransferTx({
        senderWif: sender.wif,
        senderAddress: sender.address,
        recipientAddress: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        itemOutpoint: `${itemTxid}:0`,
        itemOutputValue: 1,
        fundingUtxos: [{ txId: 'ee'.repeat(32), outputIndex: 0, satoshis: 5000, height: 10 }],
        feeRate: 1,
      })
    ).toThrow('Invalid recipient MVC address')

    expect(() =>
      buildMvcMrc721TransferTx({
        senderWif: sender.wif,
        senderAddress: sender.address,
        recipientAddress: recipient.address,
        itemOutpoint: `${itemTxid}:0`,
        itemOutputValue: 1,
        fundingUtxos: [],
        feeRate: 1,
      })
    ).toThrow('Insufficient SPACE balance')
  })
})
