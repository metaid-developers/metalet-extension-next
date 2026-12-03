<script setup lang="ts">
import { ref } from 'vue'
import NO_NFT_DATA from './NoNFTData.vue'
import MRC721List from '../MetaID/MRC721List.vue'
import InscriptionList from './InscriptionList.vue'
import { Chain } from '@metalet/utxo-wallet-service'
import MetaContractList from './MetaContractList.vue'
import MetaIDPinList from '../MetaID/MetaIDPinList.vue'
import SelectorIcon from '@/assets/icons-v3/selector.svg'
import { Service, getServiceNetwork } from '@/lib/network'
import { type NFTType, getNftType, setNftType, nfts } from '@/lib/nft'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

const nftType = ref<NFTType>()
const service = ref<Service>(Object.values(Chain))

const syncSelectedNftType = () => {
  if (!nftType.value || service.value.length === Object.values(Chain).length) {
    return
  }
  const current = nfts.find((nft) => nft.name === nftType.value)
  if (current && !current.chains.some((chain) => service.value.includes(chain))) {
    const fallback = nfts.find((nft) => nft.chains.some((chain) => service.value.includes(chain)))
    if (fallback) {
      nftTypeOnchange(fallback.name)
    }
  }
}

Promise.all([getNftType(), getServiceNetwork()]).then(([_nftType, _service]) => {
  nftType.value = _nftType
  service.value = _service
  syncSelectedNftType()
})

const nftTypeOnchange = (_nftType: NFTType) => {
  nftType.value = _nftType
  setNftType(_nftType)
}
</script>

<template>
  <div class="w-full">
    <div class="py-3 text-sm cursor-pointer -mx-4 bg-gray-light px-4">
      <DropdownMenu>
        <DropdownMenuTrigger class="flex items-center gap-x-2">
          <span>{{ nftType }}</span>
          <SelectorIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="bg-white">
          <DropdownMenuItem @select="nftTypeOnchange('Ordinals')" v-if="service.includes(Chain.BTC)">
            Ordinals
          </DropdownMenuItem>
          <DropdownMenuItem @select="nftTypeOnchange('MetaContract')" v-if="service.includes(Chain.MVC)">
            MetaContract
          </DropdownMenuItem>
          <!-- <DropdownMenuItem @select="nftTypeOnchange('MetaID PIN')">
            MetaID PIN
          </DropdownMenuItem> -->
          <DropdownMenuItem
            @select="nftTypeOnchange('MRC721')"
            v-if="service.includes(Chain.BTC) || service.includes(Chain.MVC)"
          >
            MRC721
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <InscriptionList v-if="nftType === 'Ordinals'" />
    <MetaContractList v-else-if="nftType === 'MetaContract'" />
    <MetaIDPinList v-else-if="nftType === 'MetaID PIN'" />
    <MRC721List v-else-if="nftType === 'MRC721'" />
    <NO_NFT_DATA v-else />
  </div>
</template>

<style scoped lang="css"></style>
