import useStorage from '../storage'
export const EnabledAutoPaymentKey = 'enabledAutoPayment'
export const AutoPaymentListKey = 'autoPaymentList'
export const AutoPaymentAmountKey = 'autoPaymentAmount'
export const AutoPaymentHistoryKey = 'autoPaymentHistory'
export const AutoPayment24HLimit = 5000000
export async function process({ logo }: { logo?: string }, host: string) {
  const storage = useStorage()
  // 用户在授权弹窗中明确同意某站点的自动支付时，同时打开全局开关（per-host 列表才是实际门禁）
  await storage.set(EnabledAutoPaymentKey, true)
  const list: { logo?: string; host: string }[] = await storage.get(AutoPaymentListKey, { defaultValue: [] })
  const autoPaymentList = list ?? []
  autoPaymentList.push({ logo, host })
  await storage.set(AutoPaymentListKey, autoPaymentList)
  return {
    message: 'Auto payment approved',
  }
}
