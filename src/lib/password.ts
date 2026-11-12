import hash from 'object-hash'
import CryptoJS from 'crypto-js'
import useStorage from './storage'
import { IS_DEV } from '@/data/config'
import { notifyBg } from './notify-bg'
import { PASSWORD_KEY, PASSWORD_TEMP_KEY } from './storage/key'

const storage = useStorage()
// 临时密码仅存 session storage：内存级、浏览器重启即清空，不在磁盘留下明文密码
const sessionStorage = useStorage('session')

export async function getEncryptedPassword() {
  return await storage.get(PASSWORD_KEY)
}

export async function getTempPassword() {
  let tempPassword = await sessionStorage.get(PASSWORD_TEMP_KEY)
  if (!tempPassword) {
    // 兼容旧版本：临时密码曾明文写入 local storage，读到后立即清除
    tempPassword = await storage.get(PASSWORD_TEMP_KEY)
    if (tempPassword) {
      await storage.delete(PASSWORD_TEMP_KEY)
    }
  }
  return tempPassword ? tempPassword.toString() : ''
}

export async function setTempPassword(password: string) {
  // 清除旧版本遗留在 local storage 的明文密码
  await storage.delete(PASSWORD_TEMP_KEY)
  await sessionStorage.delete(PASSWORD_TEMP_KEY)
  if (!password) {
    return
  }
  return await sessionStorage.set(PASSWORD_TEMP_KEY, password)
}

export async function hasPassword() {
  return !!(await getEncryptedPassword())
}

export async function checkPassword(password: string) {
  const encryptedPassword = await getEncryptedPassword()
  if (encryptedPassword === undefined) {
    return false
  }
  return [hash(password), CryptoJS.SHA256(password).toString()].includes(encryptedPassword)
}

export async function setPassword(password: string) {
  if (!IS_DEV) {
    await notifyBg('setPassword')(password)
  }
  const hashed = CryptoJS.SHA256(password).toString()
  await storage.set(PASSWORD_KEY, hashed)
}

type PasswordManager = {
  has: () => Promise<boolean>
  get: () => Promise<string | undefined>
  set: (password: string) => Promise<void>
  check: (password: string) => Promise<boolean>
}

const passwordManager = {} as PasswordManager
passwordManager.has = hasPassword
passwordManager.get = getEncryptedPassword
passwordManager.set = setPassword
passwordManager.check = checkPassword

export default passwordManager
