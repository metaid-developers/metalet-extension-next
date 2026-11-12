import { payTransactions } from '../crypto'
import { PayParams, PayTransactionsParams } from './small-pay'
import { clearChunkData, getChunkData } from './storage-chunk'

export async function process(params: PayParams, host?: string) {
  try {
    let _params: PayTransactionsParams
    if (params.useChunk && params.chunkKey) {
      const chunkData = await getChunkData(params.chunkKey, host)
      if (!chunkData) {
        return {
          status: 'error',
          message: 'Chunk data not found',
        }
      }
      _params = JSON.parse(chunkData) as PayTransactionsParams
    } else {
      _params = {
        transactions: params.transactions || [],
        hasMetaid: params.hasMetaid,
        feeb: params.feeb,
      }
    }

    const toPayTransactions = _params.transactions
    const payedTransactions = await payTransactions(toPayTransactions, _params.hasMetaid, _params.feeb)
    if (params.useChunk && params.chunkKey) {
      await clearChunkData(params.chunkKey, host)
    }

    return { payedTransactions }
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Unknown error occurred during payment',
    }
  }
}
