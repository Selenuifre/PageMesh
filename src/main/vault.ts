import { clipboard, safeStorage } from 'electron'
import type {
  CredentialInput,
  CredentialSummary,
  FillCredentialInput,
  FillCredentialResult,
  VaultStatus
} from '../shared/types'
import { normalizeVaultOrigin, originSite } from '../shared/vault'
import { AppError, type Store } from './store'

export interface WebFillTarget {
  originForFacet(facetId: string): string
  fillLogin(facetId: string, username: string, password: string): Promise<{ username: boolean; password: boolean }>
}

const CLIPBOARD_CLEAR_MS = 30_000

function storageBackend(): string {
  if (process.platform === 'win32') return 'dpapi'
  if (process.platform === 'darwin') return 'keychain'
  return 'linux'
}

/**
 * 凭据保险库：密码只以 safeStorage（Windows 上是 DPAPI）加密后的 BLOB 落盘。
 * 渲染进程永远拿不到已存密码；只有「填充」和「复制」会在主进程解密。
 */
export class Vault {
  private clearTimer: NodeJS.Timeout | undefined
  private lastCopied = ''

  constructor(private readonly store: Store) {}

  async status(): Promise<VaultStatus> {
    const available = await this.encryptionAvailable()
    return {
      available,
      backend: available ? storageBackend() : 'unavailable',
      count: this.store.credentialCount()
    }
  }

  list(): CredentialSummary[] {
    return this.store.listCredentials()
  }

  async save(input: CredentialInput): Promise<CredentialSummary> {
    await this.requireEncryption()
    let origin: string
    try {
      origin = normalizeVaultOrigin(input.origin)
    } catch (error) {
      throw new AppError('INVALID_ORIGIN', error instanceof Error ? error.message : '网址无效')
    }
    const username = input.username.trim()
    if (!username) throw new AppError('INVALID_INPUT', '用户名不能为空')
    if (username.length > 320) throw new AppError('INVALID_INPUT', '用户名太长')
    const note = (input.note ?? '').trim()
    if (note.length > 2000) throw new AppError('INVALID_INPUT', '备注太长')

    const existing = input.id ? this.store.getCredential(input.id) : null
    if (input.id && !existing) throw new AppError('CREDENTIAL_NOT_FOUND', '凭据不存在')
    const password = input.password ?? ''
    if (!existing && !password) throw new AppError('PASSWORD_REQUIRED', '密码不能为空')
    if (password.length > 4096) throw new AppError('INVALID_INPUT', '密码太长')

    const passwordEnc = password ? await safeStorage.encryptStringAsync(password) : existing?.passwordEnc
    if (!passwordEnc) throw new AppError('PASSWORD_REQUIRED', '密码不能为空')

    try {
      return this.store.saveCredential({
        ...(input.id ? { id: input.id } : {}),
        origin,
        site: originSite(origin, input.site),
        username,
        passwordEnc,
        note
      })
    } catch (error) {
      if (error instanceof Error && /UNIQUE/i.test(error.message)) {
        throw new AppError('CREDENTIAL_EXISTS', '这个站点已经保存过该用户名')
      }
      throw error
    }
  }

  remove(id: string): void {
    this.store.removeCredential(id)
  }

  async copy(id: string, field: 'username' | 'password'): Promise<void> {
    const record = this.requireCredential(id)
    let value = record.username
    if (field === 'password') {
      const decrypted = await this.decrypt(record)
      value = decrypted.value
      if (decrypted.reEncrypted) this.store.touchCredential(id)
    }
    await clipboard.writeText(value)
    this.lastCopied = value
    if (this.clearTimer) clearTimeout(this.clearTimer)
    this.clearTimer = setTimeout(() => {
      const copied = this.lastCopied
      this.clearTimer = undefined
      this.lastCopied = ''
      if (!copied) return
      void clipboard.readText().then((current) => {
        if (current === copied) clipboard.clear()
      })
    }, CLIPBOARD_CLEAR_MS)
    this.store.touchCredential(id)
  }

  async fill(web: WebFillTarget, input: FillCredentialInput): Promise<FillCredentialResult> {
    const record = this.requireCredential(input.credentialId)
    const pageOrigin = web.originForFacet(input.facetId)
    if (pageOrigin !== record.origin) {
      throw new AppError('ORIGIN_MISMATCH', `这条密码属于 ${record.origin}，当前页面是 ${pageOrigin}`)
    }
    const decrypted = await this.decrypt(record)
    const result = await web.fillLogin(input.facetId, record.username, decrypted.value)
    this.store.touchCredential(record.id)
    return { origin: pageOrigin, ...result }
  }

  private async decrypt(record: ReturnType<Store['getCredential']>): Promise<{ value: string; reEncrypted: boolean }> {
    if (!record) throw new AppError('CREDENTIAL_NOT_FOUND', '凭据不存在')
    await this.requireEncryption()
    try {
      const decrypted = await safeStorage.decryptStringAsync(record.passwordEnc)
      if (!decrypted.shouldReEncrypt) return { value: decrypted.result, reEncrypted: false }
      const passwordEnc = await safeStorage.encryptStringAsync(decrypted.result)
      this.store.saveCredential({
        id: record.id,
        origin: record.origin,
        site: record.site,
        username: record.username,
        passwordEnc,
        note: record.note
      })
      return { value: decrypted.result, reEncrypted: true }
    } catch {
      throw new AppError('VAULT_DECRYPT_FAILED', '无法解密这条密码，可能来自其他 Windows 账户')
    }
  }

  private requireCredential(id: string) {
    const record = this.store.getCredential(id)
    if (!record) throw new AppError('CREDENTIAL_NOT_FOUND', '凭据不存在')
    return record
  }

  private async encryptionAvailable(): Promise<boolean> {
    try {
      return await safeStorage.isAsyncEncryptionAvailable()
    } catch {
      return false
    }
  }

  private async requireEncryption(): Promise<void> {
    if (!(await this.encryptionAvailable())) {
      throw new AppError('VAULT_UNAVAILABLE', '系统凭据加密不可用，无法保存或读取密码')
    }
  }
}
