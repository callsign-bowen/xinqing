import type { Feature } from '../../kernel/types'

export const startupFeature: Feature = {
  id: 'startup',
  init(ctx) {
    const splash = document.getElementById('splash-screen')
    const auth = ctx.services.auth
    if (auth && !auth.isLoggedIn()) document.body.classList.add('account-entry-gated')

    async function enterApp() {
      await auth?.whenReady()
      if (auth && !auth.isLoggedIn()) auth.openGate()
      else {
        document.body.classList.remove('account-entry-gated')
        ctx.events.emit('app.entered', undefined)
      }
      if (splash) {
        splash.classList.add('splash-fade-out')
        window.setTimeout(() => { splash.hidden = true }, 500)
      }
    }

    void enterApp()
  }
}
