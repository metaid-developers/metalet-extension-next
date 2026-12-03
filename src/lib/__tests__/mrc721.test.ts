import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Chain } from '@metalet/utxo-wallet-service'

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
  extractMetafilePinId,
  getMetaFileUrl,
  getMetaFileUrlCandidates,
  normalizeMvcMrc721Collection,
  normalizeMvcMrc721Item,
  resolveMrc721ItemCoverCandidates,
} from '../mrc721'
import { fetchMvcMRC721Collections, fetchMvcMRC721CollectionItems } from '@/queries/mrc721'
import { network } from '@/lib/network'

describe('MRC721 artwork URL resolution & MVC normalization', () => {
  const originalNet = network.value

  beforeEach(() => {
    network.value = 'mainnet'
  })

  afterEach(() => {
    network.value = originalNet
    vi.restoreAllMocks()
  })

  it('extracts canonical pinId and strips file extensions from metafile URIs', () => {
    const plainPin = 'db3f32ad6ac59384ca4c7dcf0e86c290719a949b15acc74378ed4baa34016edai0'
    const extPin = 'ee6966335e77f206f477293007f0606b7f4cf46652095f44198c02aa11099e7di0'

    expect(extractMetafilePinId(`metafile://${plainPin}`)).toBe(plainPin)
    expect(extractMetafilePinId(`metafile://${extPin}.jpg`)).toBe(extPin)
    expect(extractMetafilePinId(`/content/${extPin}.png?preview=1`)).toBe(extPin)
    expect(extractMetafilePinId('https://example.com/a.png')).toBeNull()
  })

  it('orders file.metaid.io before man.metaid.io for MVC covers and strips .jpg suffix', () => {
    const extPin = 'ee6966335e77f206f477293007f0606b7f4cf46652095f44198c02aa11099e7di0'
    const candidates = getMetaFileUrlCandidates(`metafile://${extPin}.jpg`, {
      chain: Chain.MVC,
      net: 'mainnet',
    })

    expect(candidates).toEqual([
      `https://file.metaid.io/metafile-indexer/api/v1/files/accelerate/content/${extPin}`,
      `https://file.metaid.io/metafile-indexer/api/v1/files/content/${extPin}`,
      `https://man.metaid.io/content/${extPin}`,
    ])
    expect(getMetaFileUrl(`metafile://${extPin}.jpg`, { chain: Chain.MVC, net: 'mainnet' })).toBe(candidates[0])
  })

  it('orders man.metaid.io first with file.metaid.io fallback for BTC covers', () => {
    const pin = 'db3f32ad6ac59384ca4c7dcf0e86c290719a949b15acc74378ed4baa34016edai0'
    const candidates = getMetaFileUrlCandidates(`metafile://${pin}`, {
      chain: Chain.BTC,
      net: 'mainnet',
    })

    expect(candidates).toEqual([
      `https://man.metaid.io/content/${pin}`,
      `https://file.metaid.io/metafile-indexer/api/v1/files/accelerate/content/${pin}`,
      `https://file.metaid.io/metafile-indexer/api/v1/files/content/${pin}`,
    ])
  })

  it('uses man-test.metaid.io on testnet', () => {
    const pin = 'db3f32ad6ac59384ca4c7dcf0e86c290719a949b15acc74378ed4baa34016edai0'
    const candidates = getMetaFileUrlCandidates(`metafile://${pin}`, {
      chain: Chain.BTC,
      net: 'testnet',
    })
    expect(candidates[0]).toBe(`https://man-test.metaid.io/content/${pin}`)
  })

  it('normalizes live so.metaid.io MVC collection and item responses', () => {
    const rawCollection = {
      pinid: 'a3e4439bbb7f93f1864793efa6c094784a7fb8c0eefa222b4e484961b518eed5i0',
      collectionName: 'aming-demo-20261117',
      collectionname: 'aming-demo-20261117',
      name: '啊明的 AI 助手表情包 · 20261117',
      desc: '三枚一套的 AI 助手表情包收藏',
      cover: 'metafile://71096afc9e64298c81991a859cf29aaae68cfc0ebc294a831b7ce770c0b5273di0',
      totalSupply: 5,
      totalnum: 3,
      ownnum: 1,
      createTime: 1794858488,
      chainName: 'mvc',
      createAddress: '1LtJF6QZhpPzsfXS3qnYLXyKX5qjgqscFp',
      createMetaId: 'idq1mgwl7ekmfdnu07lapcnjrja4r9pk66xxxxeflk',
    }
    const collection = normalizeMvcMrc721Collection(rawCollection)
    expect(collection.chain).toBe(Chain.MVC)
    expect(collection.pinId).toBe(rawCollection.pinid)
    expect(collection.name).toBe(rawCollection.name)
    expect(collection.totalNum).toBe(3)
    expect(collection.totalSupply).toBe(5)
    expect(collection.ownNum).toBe(1)

    const rawItem = {
      itemPinId: '44fa4c80a95d14feaa38e9c20353129f1628ee93ca830036e2d2ad12271df07bi0',
      collectionPinId: rawCollection.pinid,
      collectionName: 'aming-demo-20261117',
      name: '02 · 想问题',
      desc: '歪头举着一颗问号灯泡',
      cover: 'metafile://db3f32ad6ac59384ca4c7dcf0e86c290719a949b15acc74378ed4baa34016edai0',
      itemPinNumber: 2,
      output: '9bbdd4ff256869adc7dc45dbfb3e6301773b8e0c274707c60aa97c05fe396c57:0',
      outputValue: 1,
      ownerAddress: '12ghVWG1yAgNjzXj4mr3qK9DgyornMUikZ',
      ownerMetaId: 'idq1zfazvxaq69uw6txe3ewce30ewyhy9a7mzykgv0',
      genesisTx: '44fa4c80a95d14feaa38e9c20353129f1628ee93ca830036e2d2ad12271df07b',
      burned: false,
      confirmed: true,
      createTime: 1794858488,
      chainName: 'mvc',
    }
    const item = normalizeMvcMrc721Item(rawItem)
    expect(item.chain).toBe(Chain.MVC)
    expect(item.itemPinId).toBe(rawItem.itemPinId)
    expect(item.itemPinNumber).toBe(2)
    expect(item.outpoint).toBe(rawItem.output)
    expect(item.outValue).toBe(1)
    expect(item.address).toBe('12ghVWG1yAgNjzXj4mr3qK9DgyornMUikZ')
    expect(item.genesisTx).toBe(rawItem.genesisTx)
    expect(resolveMrc721ItemCoverCandidates(item)[0]).toContain(
      'https://file.metaid.io/metafile-indexer/api/v1/files/accelerate/content/db3f32ad6ac59384ca4c7dcf0e86c290719a949b15acc74378ed4baa34016edai0'
    )
  })

  it('handles MetaSo-P2P pagination, code 100 empty state, burned filtering, and testnet guard', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    // Page 1 of 2 collections
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        code: 1,
        message: 'ok',
        data: {
          list: [{ pinid: 'aa'.repeat(32) + 'i0', name: 'Col 1', totalnum: 2, ownnum: 1 }],
          total: 2,
        },
      }),
    })
    const page1 = await fetchMvcMRC721Collections('12ghVWG1yAgNjzXj4mr3qK9DgyornMUikZ', '0', 1)
    expect(page1.list).toHaveLength(1)
    expect(page1.list[0].chain).toBe(Chain.MVC)
    expect(page1.nextCursor).toBe('1')

    // code 100 = no data
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ code: 100, message: 'no data' }),
    })
    const empty = await fetchMvcMRC721Collections('12ghVWG1yAgNjzXj4mr3qK9DgyornMUikZ', '0', 10)
    expect(empty).toEqual({ list: [], total: 0, nextCursor: undefined })

    // Burned items filtered out
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        code: 1,
        message: 'ok',
        data: {
          list: [
            { itemPinId: '11'.repeat(32) + 'i0', name: 'Alive', burned: false, output: 'aa'.repeat(32) + ':0', outputValue: 1 },
            { itemPinId: '22'.repeat(32) + 'i0', name: 'Burned', burned: true, output: 'bb'.repeat(32) + ':0', outputValue: 1 },
          ],
          total: 2,
        },
      }),
    })
    const items = await fetchMvcMRC721CollectionItems('12ghVWG1yAgNjzXj4mr3qK9DgyornMUikZ', 'aa'.repeat(32) + 'i0', '0', 10)
    expect(items.list).toHaveLength(1)
    expect(items.list[0].name).toBe('Alive')

    // Testnet guard skips mainnet so.metaid.io queries
    network.value = 'testnet'
    const testnetRes = await fetchMvcMRC721Collections('12ghVWG1yAgNjzXj4mr3qK9DgyornMUikZ', '0', 10)
    expect(testnetRes).toEqual({ list: [], total: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})
