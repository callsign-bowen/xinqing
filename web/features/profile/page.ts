import type { Feature } from '../../kernel/types'
import { activeAccount, clearGuestCache } from '../../kernel/account-records.ts'
import { applyChatSignal } from './signals'
import { initAboutNuo } from './about'

export const profilePageFeature: Feature = {
  id: 'profilePage',
  init(ctx) {
    const profilePage = document.getElementById('page-profile')
    if (!profilePage) return
    const homePage = document.querySelector<HTMLElement>('.app')
    const reportPage = document.getElementById('page-report')
    const aiPage = document.getElementById('page-ai')

    document.querySelectorAll<HTMLElement>('[data-nav]').forEach(item => item.addEventListener('click', () => {
      if (item.dataset.nav === '我的') {
        if (homePage) homePage.style.display = 'none'
        reportPage?.classList.remove('report-visible')
        aiPage?.classList.remove('ai-page-visible')
        profilePage.classList.add('profile-page-visible')
      }
      if (item.dataset.nav === '首页' || item.dataset.nav === '情绪' || item.dataset.nav === 'AI') {
        profilePage.classList.remove('profile-page-visible')
      }
    }))
    initAboutNuo()

    ctx.events.on('chat.userSaid', ({ text }) => {
      const report = ctx.storage.personalReport.get()
      if (!report.current) return
      const update = applyChatSignal(report.current, text)
      if (!update) return
      ctx.storage.personalReport.saveCurrent(update.answers, update.note)
      ctx.events.emit('profile.updated', { source: 'chat' })
    })

    const clearButton = document.getElementById('profile-logout-button')
    if (activeAccount && clearButton) clearButton.hidden = true
    clearButton?.addEventListener('click', () => {
      if (activeAccount || !window.confirm('确定清除当前访客的本机记录吗？此操作无法撤销。')) return
      clearGuestCache()
      window.location.reload()
    })
  }
}
