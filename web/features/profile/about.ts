import './about.css'

export function initAboutNuo() {
  const trigger = document.querySelector<HTMLButtonElement>('#profile-about-button')
  if (!trigger) return

  trigger.setAttribute('aria-haspopup', 'dialog')
  const dialog = document.createElement('dialog')
  dialog.className = 'nuo-about'
  dialog.setAttribute('aria-labelledby', 'nuo-about-title')
  dialog.innerHTML = `
    <header class="nuo-about-header">
      <h2 id="nuo-about-title">关于 Nuo</h2>
      <form method="dialog">
        <button type="submit" class="nuo-about-close" aria-label="关闭关于 Nuo" autofocus>×</button>
      </form>
    </header>
    <div class="nuo-about-body">
      <h3>Nuo 使用手册</h3>
      <p>Nuo 可以陪你聊聊今天的感受，也可以帮你记下心情、写日记。想换个环境时，可以去 3D 场景和伙伴待一会儿。遇到一段想重新想想的对话，也可以把它演出来，从旁边看看当时发生了什么。</p>

      <div class="nuo-about-chapters">
        <details>
          <summary>在 iPhone 上添加到主屏幕</summary>
          <div class="nuo-about-chapter">
            <p>用 Safari 打开 Nuo 的网址，点「分享」（方框向上箭头），再选「添加到主屏幕」。如果看到「作为网页 App 打开」，请打开它。最后点「添加」，以后就可以轻点桌面的 Nuo 图标进入。</p>
          </div>
        </details>
        <details>
          <summary>记下今天的心情</summary>
          <div class="nuo-about-chapter">
            <p>在「首页」选一个最接近此刻感受的情绪，点「记下这一刻」。你可以只记心情，也可以加几句话或照片。</p>
            <p>想多写一点，点「手账日记」，翻开今天那一页。写完点「保存」。允许定位后，首页和今天的日记会自动查询当地天气，已保存的日记会保留当时的天气记录。</p>
          </div>
        </details>
        <details>
          <summary>回看自己的情绪</summary>
          <div class="nuo-about-chapter">
            <p>点底部的「情绪」，可以看本周记录的总天数、连续打卡天数、本周最常见的情绪，以及本周和本月的变化趋势。点日历上的日期，可以翻回那天的日记。</p>
            <p>本周最常见的情绪以首页打卡为准。同一天打卡多次时，取当天最后一次。</p>
          </div>
        </details>
        <details>
          <summary>和 Nuo 聊聊，或去 3D 场景待一会儿</summary>
          <div class="nuo-about-chapter">
            <p>点底部的「AI」就能开聊。你可以直接打字，也可以点麦克风把说的话转成文字，确认后再发送。想接着上次聊，打开左上角的菜单查看「历史会话」。想换个话题，可以点「新建对话」。</p>
            <p>想让伙伴在身边陪你，点右上角的「3D」。森林营地有小狗，水彩海底有小章鱼，月面观星有宇航员。可以拖动环视、点地面让伙伴走过去，也可以轻点伙伴看它的反应。Nuo 的回复会出现在伙伴身边的云朵气泡里。</p>
            <p>一时说不上来为什么难受时，Nuo 可能会邀请你选一个 3D 场景。你可以进去聊，也可以留在当前对话里慢慢说。</p>
          </div>
        </details>
        <details>
          <summary>对话演绎｜回看那一次，想想下一次</summary>
          <div class="nuo-about-chapter">
            <p>过去已经发生，下一次遇到类似的场面，你还有选择。对话演绎让你从旁看看当时发生了什么，听听自己说出口的话，也留意那些没说出口的想法。看完之后，可以问问自己，当时我真正想表达什么？下次遇到类似的事，我想怎么回应？</p>
            <p>先和 Nuo 聊聊那段经历，再点 AI 页的「演绎」，或点 3D 场景里的皮影戏台、水晶球或电视机。看完后，如果有一句话你想换个说法，可以点「回看我的台词」，选中那一句。你可以说说为什么想改，再从 Nuo 给的三种说法里选一句，也可以直接用自己的话写一句。</p>
            <p>选好之后，舞台会停在「接下来请闭上眼睛，发挥你的想象吧。」你可以想象下一次遇到相似的情形时，怎样开口，怎样让对方听懂你的感受，或者怎样把自己的界限说清楚。<strong>这一句可以留给未来的自己，在需要的时候用上。</strong></p>
          </div>
        </details>
        <details>
          <summary>设置陪伴者和同步记录</summary>
          <div class="nuo-about-chapter">
            <p>在「我的 → 陪伴者形象」可以换陪伴者，在「我的 → 账号与安全」可以修改昵称、注册或登录。注册时输入自选数字账号，再输入并确认密码。只要登录状态仍有效，再打开 App 会直接进入原账号。</p>
            <p>首次登录时，本机已有的访客日记和聊天会保留并归入账号。在另一台设备打开同一个 Nuo 服务并登录同一账号，可以同步已保存的日记和聊天。日记草稿和演绎版本留在当前浏览器。需要查看帮助资源时，可以在 AI 页点「需要帮助」。</p>
          </div>
        </details>
      </div>
      <p class="nuo-about-version">Nuo v1.1.12</p>
    </div>
  `

  document.body.append(dialog)
  trigger.addEventListener('click', () => dialog.showModal())
}
