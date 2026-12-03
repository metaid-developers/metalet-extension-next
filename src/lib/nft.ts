import { Chain } from '@metalet/utxo-wallet-service'
import nftGenesiss from '../data/nfts'
import useStorage from './storage'

export type NFTType = 'Ordinals' | 'MetaContract' | 'MetaID PIN' | 'MRC721'

const NFTType_Key = 'NFTTabType'

const storage = useStorage()

export interface NFTTabConfig {
  id: number
  name: NFTType
  disabled: boolean
  chain?: Chain
  chains: Chain[]
}

export const nfts: NFTTabConfig[] = [
  { id: 1, name: 'Ordinals', disabled: false, chain: Chain.BTC, chains: [Chain.BTC] },
  // { id: 2, name: 'Atomicals', disabled: true },
  { id: 3, name: 'MetaContract', disabled: false, chain: Chain.MVC, chains: [Chain.MVC] },
  { id: 4, name: 'MetaID PIN', disabled: false, chain: Chain.BTC, chains: [Chain.BTC] },
  { id: 5, name: 'MRC721', disabled: false, chains: [Chain.BTC, Chain.MVC] },
]

export function isOfficialNft(genesis: string) {
  return nftGenesiss.some((nftGenesis) => nftGenesis.genesis === genesis)
}

export function getNftType() {
  return storage.get<NFTType>(NFTType_Key, { defaultValue: 'MetaContract' })
}

export function setNftType(nftType: NFTType) {
  return storage.set(NFTType_Key, nftType)
}
