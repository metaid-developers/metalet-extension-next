import { payTransactionsWithUtxos } from '../crypto'
import type { SA_utxo } from '../crypto'

interface SignPartialTxParams {
  // 兼容两种参数名：SDK 端发送 transactions，历史实现读取 toPayTransactions
  transactions?: {
    txComposer: string
    message?: string
  }[]
  toPayTransactions?: {
    txComposer: string
    message?: string
  }[]
  utxos: SA_utxo[]
  signType?: number
  hasMetaid?: boolean
}

export async function process(params: SignPartialTxParams) {
  const toPayTransactions = params.toPayTransactions ?? params.transactions
  if (!toPayTransactions?.length) {
    throw new Error('Missing transactions to sign')
  }
  if (!params.utxos || toPayTransactions.length !== params.utxos.length) {
    throw new Error('The number of transactions must match the number of UTXOs')
  }
  const utxos = params.utxos
  const signType = params.signType || 0x01
  const payedTransactions = await payTransactionsWithUtxos(toPayTransactions, utxos, signType, params.hasMetaid)

  return { payedTransactions }
} 