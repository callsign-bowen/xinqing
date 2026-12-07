import type { NuoApi } from '../../kernel/api'
import './feedback.css'

const MAX_SCREENSHOTS = 3
const MAX_IMAGE_BYTES = 3 * 1024 * 1024
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']

function readScreenshot(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => resolve(String(reader.result)))
    reader.addEventListener('error', () => reject(new Error('截图读取失败，请重新添加')))
    reader.readAsDataURL(file)
  })
}

export function initFeedback(api: NuoApi) {
  const trigger = document.querySelector<HTMLButtonElement>('#profile-help-button')
  if (!trigger) return

  trigger.setAttribute('aria-haspopup', 'dialog')
  const dialog = document.createElement('dialog')
  dialog.className = 'profile-feedback'
  dialog.setAttribute('aria-labelledby', 'profile-feedback-title')
  dialog.innerHTML = `
    <header>
      <h2 id="profile-feedback-title">帮助与反馈</h2>
      <button type="button" class="profile-feedback-close" aria-label="关闭帮助与反馈" autofocus>×</button>
    </header>
    <div class="profile-feedback-body">
      <form>
        <fieldset>
          <label for="profile-feedback-message">问题描述</label>
          <textarea id="profile-feedback-message" rows="5" maxlength="2000" required
            placeholder="在哪个页面遇到了问题？当时发生了什么？"></textarea>
          <span class="profile-feedback-label">问题截图（选填）</span>
          <p class="profile-feedback-hint" id="profile-feedback-hint">最多 3 张，每张不超过 3 MB，支持 PNG、JPG 和 WebP。</p>
          <ul class="profile-feedback-images" aria-label="已添加的截图"></ul>
          <label class="profile-feedback-pick">
            <input type="file" accept="image/png,image/jpeg,image/webp" multiple aria-describedby="profile-feedback-hint">
            添加截图
          </label>
          <p class="profile-feedback-hint">提交前，可以先遮住截图里的个人信息。</p>
          <button type="submit" class="profile-feedback-submit">提交反馈</button>
        </fieldset>
      </form>
      <p class="profile-feedback-status" role="status" aria-live="polite"></p>
    </div>
  `

  const form = dialog.querySelector('form')!
  const fields = dialog.querySelector('fieldset')!
  const message = dialog.querySelector('textarea')!
  const fileInput = dialog.querySelector('input')!
  const list = dialog.querySelector('ul')!
  const close = dialog.querySelector<HTMLButtonElement>('.profile-feedback-close')!
  const submit = dialog.querySelector<HTMLButtonElement>('.profile-feedback-submit')!
  const status = dialog.querySelector<HTMLParagraphElement>('.profile-feedback-status')!
  const screenshots: Array<{ file: File; preview: string }> = []
  let requestId = ''
  let submitting = false

  function showStatus(text: string, error = false) {
    status.textContent = text
    status.toggleAttribute('data-error', error)
  }

  function renderScreenshots() {
    list.replaceChildren(...screenshots.map(({ preview }, index) => {
      const item = document.createElement('li')
      const image = new Image()
      image.src = preview
      image.alt = `截图 ${index + 1}`
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'profile-feedback-remove'
      remove.textContent = '×'
      remove.setAttribute('aria-label', `移除截图 ${index + 1}`)
      remove.addEventListener('click', () => {
        const [removed] = screenshots.splice(index, 1)
        URL.revokeObjectURL(removed.preview)
        requestId = ''
        showStatus('')
        renderScreenshots()
        const nextFocus = list.querySelectorAll('button')[index] || list.querySelector('button') || fileInput
        nextFocus.focus()
      })
      item.append(image, remove)
      return item
    }))
  }

  fileInput.addEventListener('change', () => {
    const selected = Array.from(fileInput.files || [])
    fileInput.value = ''
    let error = ''
    for (const file of selected) {
      if (screenshots.length >= MAX_SCREENSHOTS) {
        error = '最多添加 3 张截图，移除一张后可以继续添加。'
        break
      }
      if (!IMAGE_TYPES.includes(file.type) || file.size === 0 || file.size > MAX_IMAGE_BYTES) {
        error = '有截图未添加。请选择不超过 3 MB 的 PNG、JPG 或 WebP 图片。'
        continue
      }
      screenshots.push({ file, preview: URL.createObjectURL(file) })
      requestId = ''
    }
    renderScreenshots()
    showStatus(error, Boolean(error))
  })

  message.addEventListener('input', () => { requestId = '' })
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (submitting) return
    const text = message.value.trim()
    if (!text) {
      showStatus('请先写几句说明遇到的问题。', true)
      message.focus()
      return
    }

    requestId ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
    submitting = true
    fields.disabled = true
    close.disabled = true
    submit.textContent = '正在提交…'
    showStatus('正在提交反馈…')
    try {
      const attachments = await Promise.all(screenshots.map(({ file }) => readScreenshot(file)))
      await api.feedback.submit(requestId, text, attachments)
      for (const { preview } of screenshots) URL.revokeObjectURL(preview)
      screenshots.length = 0
      list.replaceChildren()
      form.reset()
      requestId = ''
      form.hidden = true
      showStatus('反馈已提交。谢谢你告诉我们！')
    } catch (error) {
      showStatus(error instanceof Error ? error.message : '提交失败，请稍后重试。', true)
    } finally {
      submitting = false
      fields.disabled = false
      close.disabled = false
      submit.textContent = '提交反馈'
      if (form.hidden) close.focus()
    }
  })

  dialog.addEventListener('cancel', (event) => { if (submitting) event.preventDefault() })
  close.addEventListener('click', () => dialog.close())
  trigger.addEventListener('click', () => {
    if (form.hidden) {
      form.hidden = false
      showStatus('')
    }
    dialog.showModal()
  })
  document.body.append(dialog)
}
