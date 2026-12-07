/** 功能构件：profileAccount。只通过 ctx 与外界通信。 */
import type { Feature } from '../../kernel/types'
import { ApiRequestError } from '../../kernel/api.ts'
import { DEFAULT_NICKNAME, NICKNAME_MAX_LENGTH, normalizeNickname } from '../../kernel/nickname.ts'
import { activeAccount, consumeLogoutSyncNotice, startAccountRecords } from '../../kernel/account-records.ts'
import './account.css'

type CredentialMode = 'login' | 'register' | 'legacy'

function accountRequestError(error: unknown) {
  if (error instanceof ApiRequestError) {
    if (error.status === 404 || error.status === 405) return '请更新并重启账号服务。'
  }
  return error instanceof Error ? error.message : '暂时无法完成操作，请稍后再试。'
}

export const profileAccountFeature: Feature = {
  id: 'profileAccount',
  init(ctx) {
    const profilePage = document.getElementById('page-profile')
    const sections = profilePage?.querySelectorAll('.profile-section')
    if (!profilePage || !sections?.length) return
    const accountEntry = document.createElement('button')
    accountEntry.className = 'profile-item profile-account-entry'
    accountEntry.type = 'button'
    accountEntry.innerHTML = '<span class="profile-item-main"><span class="profile-item-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="5"/><path d="M4 22c0-4 4-7 8-7s8 3 8 7"/></svg></span><span class="profile-item-label">账号与安全</span></span><span class="profile-item-arrow">›</span>'
    sections[0].append(accountEntry)

    const accountModal = document.createElement('div')
    accountModal.id = 'account-modal'
    accountModal.className = 'account-modal'
    accountModal.setAttribute('aria-hidden', 'true')
    const face = ctx.services.mascot?.getFace('normal') || ''
    accountModal.innerHTML = `
      <div class="account-panel" role="dialog" aria-modal="true" aria-labelledby="account-title">
        <div class="account-header"><h2 class="account-title" id="account-title">账号设置</h2><button class="account-close" type="button" aria-label="关闭账号设置">×</button></div>
        <div class="account-avatar-area">
          <button class="account-avatar" id="account-avatar-button" type="button" aria-label="更换头像">${face}</button>
          <button class="account-avatar-label" id="account-avatar-label" type="button">点击更换头像</button>
        </div>
        <div class="account-info-list">
          <section class="account-nickname-section" aria-label="昵称设置">
            <div class="account-info-row">
              <div class="account-info-main">
                <span class="account-info-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="5"/><path d="M4 22c0-4 4-7 8-7s8 3 8 7"/></svg></span>
                <span class="account-info-label">昵称<span class="account-info-value" id="account-nickname-value"></span></span>
              </div>
              <button class="account-action" id="account-nickname-edit" type="button" aria-controls="account-nickname-form" aria-expanded="false">修改</button>
            </div>
            <form class="account-nickname-form" id="account-nickname-form" hidden>
              <label for="account-nickname-input">你希望我怎么称呼你？</label>
              <input id="account-nickname-input" name="nickname" type="text" autocomplete="nickname" maxlength="${NICKNAME_MAX_LENGTH * 2}" placeholder="输入昵称" aria-describedby="account-nickname-hint account-nickname-error">
              <p class="account-nickname-hint" id="account-nickname-hint">1–${NICKNAME_MAX_LENGTH} 个字符</p>
              <p class="account-nickname-error" id="account-nickname-error" role="alert"></p>
              <div class="account-nickname-actions"><button type="button" id="account-nickname-cancel">取消</button><button type="submit">保存</button></div>
            </form>
          </section>
          <div class="account-info-row">
            <div class="account-info-main">
              <span class="account-info-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="M6 15c.8-1.5 4.2-1.5 5 0m3-5h4m-4 4h4"/></svg></span>
              <span class="account-info-label">账号<span class="account-info-value" id="account-identity-value"></span></span>
            </div>
            <div class="account-identity-actions">
              <button class="account-action" id="account-identity-action" type="button" aria-controls="account-credentials"></button>
              <button class="account-action account-register-action" id="account-register-action" type="button" aria-controls="account-credentials">注册</button>
            </div>
          </div>
          <form class="account-nickname-form account-credentials" id="account-credentials" novalidate hidden>
            <label for="account-number">数字账号</label>
            <input id="account-number" name="username" type="text" autocomplete="username" inputmode="numeric" maxlength="20" placeholder="输入数字账号" aria-describedby="account-credentials-message" required>
            <label for="account-password">密码</label>
            <input id="account-password" name="password" type="password" autocomplete="current-password" maxlength="64" placeholder="输入密码" aria-describedby="account-credentials-message" required>
            <div class="account-password-confirm" hidden>
              <label for="account-confirm-password">确认密码</label>
              <input id="account-confirm-password" name="confirmPassword" type="password" autocomplete="new-password" maxlength="64" placeholder="再输入一次密码" aria-describedby="account-credentials-message">
            </div>
            <p class="account-nickname-hint" id="account-credentials-hint" hidden>账号只能用数字，密码至少 8 个字符。</p>
            <p class="account-credentials-message" id="account-credentials-message" role="status"></p>
            <div class="account-nickname-actions"><button type="button" id="account-credentials-cancel">取消</button><button type="submit">登录</button></div>
            <button class="account-action account-legacy-action" id="account-legacy-action" type="button" hidden>使用旧账号登录</button>
          </form>
          <p class="account-nickname-error account-sync-message" id="account-sync-message" role="status"></p>
        </div>
      </div>`
    document.body.append(accountModal)
    const closeButton = accountModal.querySelector<HTMLButtonElement>('.account-close')!
    const title = accountModal.querySelector<HTMLElement>('#account-title')!
    const nicknameValue = accountModal.querySelector<HTMLElement>('#account-nickname-value')!
    const editButton = accountModal.querySelector<HTMLButtonElement>('#account-nickname-edit')!
    const form = accountModal.querySelector<HTMLFormElement>('#account-nickname-form')!
    const input = accountModal.querySelector<HTMLInputElement>('#account-nickname-input')!
    const error = accountModal.querySelector<HTMLElement>('#account-nickname-error')!
    const account = startAccountRecords(ctx.api.auth)
    const identityValue = accountModal.querySelector<HTMLElement>('#account-identity-value')!
    const identityAction = accountModal.querySelector<HTMLButtonElement>('#account-identity-action')!
    const registerAction = accountModal.querySelector<HTMLButtonElement>('#account-register-action')!
    const credentials = accountModal.querySelector<HTMLFormElement>('#account-credentials')!
    const number = credentials.querySelector<HTMLInputElement>('#account-number')!
    const numberLabel = credentials.querySelector<HTMLLabelElement>('label[for=account-number]')!
    const legacyAction = credentials.querySelector<HTMLButtonElement>('#account-legacy-action')!
    const password = credentials.querySelector<HTMLInputElement>('#account-password')!
    const confirmation = credentials.querySelector<HTMLInputElement>('#account-confirm-password')!
    const confirmationRow = credentials.querySelector<HTMLElement>('.account-password-confirm')!
    const credentialsHint = credentials.querySelector<HTMLElement>('#account-credentials-hint')!
    const credentialsMessage = credentials.querySelector<HTMLElement>('#account-credentials-message')!
    const credentialSubmit = credentials.querySelector<HTMLButtonElement>('button[type=submit]')!
    const syncMessage = accountModal.querySelector<HTMLElement>('#account-sync-message')!
    const syncText = {
      checking: '正在检查同步状态…',
      syncing: '正在同步日记和聊天记录…',
      synced: '日记和聊天记录已同步',
      pending: '暂未同步，本机记录已保留。连接恢复后会重试。',
      storage: '本机存储空间不足，暂时无法下载账号的全部记录。'
    }
    let mode: CredentialMode | null = null
    let accountBusy = false
    let logoutError = false
    let noticeTimer: number | undefined

    identityValue.textContent = activeAccount
      ? 'accountName' in activeAccount ? activeAccount.accountName : activeAccount.phoneMasked
      : '未登录'
    identityAction.textContent = activeAccount ? '退出登录' : '登录'
    registerAction.hidden = !!activeAccount
    account.onStatus(status => {
      if (activeAccount && !logoutError) syncMessage.textContent = syncText[status]
    })

    function setAccountBusy(busy: boolean) {
      accountBusy = busy
      identityAction.disabled = busy
      registerAction.disabled = busy
      credentialSubmit.disabled = busy
      legacyAction.disabled = busy
      number.readOnly = password.readOnly = confirmation.readOnly = busy
      const label = mode === 'register' ? '注册' : '登录'
      credentialSubmit.textContent = busy ? `${label}中…` : label
      if (activeAccount) identityAction.textContent = busy ? '正在退出…' : '退出登录'
    }

    function clearCredentialError() {
      credentialsMessage.textContent = ''
      for (const input of [number, password, confirmation]) input.removeAttribute('aria-invalid')
    }

    function credentialError(message: string, input?: HTMLInputElement) {
      credentialsMessage.textContent = message
      input?.setAttribute('aria-invalid', 'true')
      input?.focus()
    }

    function openCredentials(next: CredentialMode) {
      endEditing()
      mode = next
      const registering = mode === 'register'
      const legacy = mode === 'legacy'
      if (accountModal.dataset.entry === 'true') {
        title.textContent = registering ? '注册心晴账号' : legacy ? '登录旧账号' : '登录心晴'
        identityAction.hidden = !registering
        registerAction.hidden = registering
        identityAction.textContent = '已有账号，去登录'
        registerAction.textContent = '还没有账号，去注册'
      }
      credentials.hidden = false
      confirmationRow.hidden = !registering
      credentialsHint.hidden = !registering
      legacyAction.hidden = registering
      legacyAction.textContent = legacy ? '返回数字账号登录' : '使用旧账号登录'
      numberLabel.textContent = legacy ? '旧账号' : '数字账号'
      number.placeholder = legacy ? '输入原来的用户名' : '输入数字账号'
      number.inputMode = legacy ? 'text' : 'numeric'
      identityAction.setAttribute('aria-expanded', String(!registering))
      registerAction.setAttribute('aria-expanded', String(registering))
      password.autocomplete = registering ? 'new-password' : 'current-password'
      password.value = confirmation.value = ''
      clearCredentialError()
      setAccountBusy(false)
      number.focus()
    }

    function closeCredentials() {
      if (accountBusy) return
      credentials.hidden = true
      mode = null
      password.value = confirmation.value = ''
      identityAction.setAttribute('aria-expanded', 'false')
      registerAction.setAttribute('aria-expanded', 'false')
      clearCredentialError()
    }

    identityAction.addEventListener('click', async () => {
      if (!activeAccount) { openCredentials('login'); return }
      logoutError = false
      setAccountBusy(true)
      try {
        await account.logout()
      } catch (error) {
        logoutError = true
        syncMessage.textContent = accountRequestError(error)
        setAccountBusy(false)
      }
    })
    registerAction.addEventListener('click', () => openCredentials('register'))
    legacyAction.addEventListener('click', () => openCredentials(mode === 'legacy' ? 'login' : 'legacy'))
    credentials.querySelector('#account-credentials-cancel')!.addEventListener('click', () => {
      if (accountBusy) return
      const trigger = mode === 'register' ? registerAction : identityAction
      closeCredentials()
      trigger.focus()
    })
    credentials.addEventListener('input', clearCredentialError)
    credentials.addEventListener('submit', async event => {
      event.preventDefault()
      if (!mode || accountBusy) return
      const accountName = number.value.trim()
      const legacy = mode === 'legacy'
      if (legacy ? !/^\S{2,20}$/.test(accountName) : !/^\d{1,20}$/.test(accountName)) {
        if (legacy) {
          credentialError('请输入原来的用户名。', number)
          return
        }
        credentialError('请输入 1 到 20 位数字账号。', number)
        return
      }
      if (!password.value) {
        credentialError('请输入密码。', password)
        return
      }
      const registering = mode === 'register'
      if (registering && password.value.length < 8) {
        credentialError('密码至少需要 8 个字符。', password)
        return
      }
      if (registering && password.value !== confirmation.value) {
        credentialError('两次输入的密码不一致。', confirmation)
        return
      }
      clearCredentialError()
      setAccountBusy(true)
      try {
        const identity = registering
          ? await ctx.api.auth.register(accountName, password.value, confirmation.value)
          : legacy ? await ctx.api.auth.loginLegacy(accountName, password.value)
            : await ctx.api.auth.login(accountName, password.value)
        await account.login(identity)
      } catch (error) {
        credentialError(accountRequestError(error))
        setAccountBusy(false)
      }
    })

    function refreshNickname() { nicknameValue.textContent = ctx.storage.nickname.get() || DEFAULT_NICKNAME }
    function endEditing() {
      form.hidden = true
      editButton.setAttribute('aria-expanded', 'false')
      input.value = ''
      input.removeAttribute('aria-invalid')
      error.textContent = ''
    }
    function openAccountModal() {
      refreshNickname();endEditing()
      if (consumeLogoutSyncNotice()) syncMessage.textContent = '部分记录已保存在本机，下次登录这个账号时会继续同步。'
      accountModal.classList.add('account-modal-visible')
      accountModal.setAttribute('aria-hidden', 'false')
      closeButton.focus()
    }
    function closeAccountModal() {
      if (accountBusy || accountModal.dataset.entry === 'true') return
      endEditing()
      closeCredentials()
      accountModal.classList.remove('account-modal-visible')
      accountModal.setAttribute('aria-hidden', 'true')
      accountEntry.focus()
    }
    function notice(message: string) {
      const toast = document.getElementById('toast')
      if (!toast) return
      toast.textContent = message;toast.classList.add('show')
      window.clearTimeout(noticeTimer)
      noticeTimer = window.setTimeout(() => toast.classList.remove('show'), 2400)
    }
    ctx.services.auth = {
      whenReady: account.whenReady,
      isLoggedIn: () => !!activeAccount,
      username: () => activeAccount && ('accountName' in activeAccount ? activeAccount.accountName : activeAccount.phoneMasked),
      openGate() {
        if (activeAccount || accountModal.dataset.entry === 'true') return
        document.body.classList.add('account-entry-gated')
        accountModal.dataset.entry = 'true'
        document.body.append(accountModal)
        accountModal.classList.add('account-modal-visible')
        accountModal.setAttribute('aria-hidden', 'false')
        openCredentials('register')
      },
      logout: () => { void account.logout().catch(error => notice(accountRequestError(error))) }
    }
    editButton.addEventListener('click', () => {
      if (accountBusy) return
      closeCredentials()
      form.hidden = false
      editButton.setAttribute('aria-expanded', 'true')
      input.value = ctx.storage.nickname.get() || ''
      error.textContent = '';input.removeAttribute('aria-invalid')
      input.focus();input.select()
    })
    input.addEventListener('input', () => { error.textContent = '';input.removeAttribute('aria-invalid') })
    form.addEventListener('submit', event => {
      event.preventDefault()
      const name = normalizeNickname(input.value)
      if (!name) {
        error.textContent = `请输入 1–${NICKNAME_MAX_LENGTH} 个字符的昵称`
        input.setAttribute('aria-invalid', 'true');input.focus()
        return
      }
      if (!ctx.storage.nickname.set(name)) { error.textContent = '暂时没能保存，请再试一次。';return }
      refreshNickname();endEditing()
      ctx.events.emit('account.nicknameChanged', { nickname: name })
      notice('昵称已保存');editButton.focus()
    })
    accountModal.querySelector('#account-nickname-cancel')!.addEventListener('click', () => { endEditing();editButton.focus() })
    accountEntry.addEventListener('click', openAccountModal)
    closeButton.addEventListener('click', closeAccountModal)
    accountModal.addEventListener('click', event => { if (event.target === accountModal) closeAccountModal() })
    accountModal.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (accountBusy || accountModal.dataset.entry === 'true') return
        if (!form.hidden) { endEditing();editButton.focus() }
        else if (!credentials.hidden) {
          const trigger = mode === 'register' ? registerAction : identityAction
          closeCredentials()
          trigger.focus()
        }
        else closeAccountModal()
      }
      if (event.key === 'Tab') {
        const buttons = [...accountModal.querySelectorAll<HTMLElement>('button,input')].filter(el => el.getClientRects().length && !el.matches(':disabled'))
        const first = buttons[0], last = buttons[buttons.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault();last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault();first?.focus() }
      }
    })
    accountModal.querySelector('#account-avatar-button')!.addEventListener('click', () => notice('头像上传功能开发中，敬请期待 ✨'))
    accountModal.querySelector('#account-avatar-label')!.addEventListener('click', () => notice('头像上传功能开发中，敬请期待 ✨'))
    ctx.events.on('account.nicknameChanged', refreshNickname)
    ctx.events.on('auth.loggedIn', refreshNickname)
    ctx.events.on('auth.loggedOut', refreshNickname)
    window.addEventListener('storage', refreshNickname)
    refreshNickname()
  }
}
