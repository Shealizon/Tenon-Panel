(() => {
  'use strict'
  const root = document.documentElement
  const by = id => document.getElementById(id)
  const t = (zh, en) => root.lang === 'en' ? en : zh
  const username = by('username'), pass = by('password'), form = by('signin')
  const submit = by('submit'), reveal = by('reveal'), banner = by('error')
  const theme = by('theme'), language = by('language'), choices = by('choices')
  let state = 'ready', reason = '', unlockAt = 0, timer
  const save = (key, value) => { try { localStorage.setItem(key, value) } catch {} }
  const label = (el, value) => {
    el.setAttribute('aria-label', value)
    el.title = value
  }
  const translate = (selector, field, dataKey) => {
    for (const el of document.querySelectorAll(selector)) {
      const key = 'home' + dataKey
      if (!Object.hasOwn(el.dataset, key)) el.dataset[key] = field ? el.getAttribute(field) : el.textContent
      const value = t(el.dataset[key], el.dataset[dataKey])
      if (field) el.setAttribute(field, value)
      else el.textContent = value
    }
  }
  function renderText() {
    translate('[data-en]', null, 'en')
    translate('[data-en-label]', 'aria-label', 'enLabel')
    document.title = t('登录 Tenon', 'Sign in to Tenon')
    for (const b of choices.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(root.lang === b.dataset.lang))
    }
    language.title = t('切换语言', 'Change language')
    const night = root.dataset.theme === 'dark'
    label(theme, night ? t('切换浅色模式','Use light mode') : t('切换深色模式','Use dark mode'))
    label(reveal, pass.type === 'password' ? t('显示密码','Show password') : t('隐藏密码','Hide password'))
    for (const field of [username,pass]) if (field.getAttribute('aria-invalid') === 'true') invalid(field,true)
    update()
  }
  function setChoices(open, focus=false) {
    choices.hidden = !open
    language.setAttribute('aria-expanded', String(open))
    if (open && focus) choices.querySelector('[aria-pressed="true"]').focus()
  }
  language.addEventListener('click', () => setChoices(choices.hidden))
  language.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setChoices(true,true) }
  })
  choices.addEventListener('click', e => {
    const btn = e.target.closest('[data-lang]')
    if (!btn) return
    root.lang = btn.dataset.lang
    save('tenon.access.language',root.lang)
    save('tenon.language',root.lang)
    const url = new URL(location.href)
    if (url.searchParams.has('lang')) {
      url.searchParams.set('lang',root.lang)
      history.replaceState(null,'',url)
    }
    setChoices(false)
    language.focus()
    renderText()
  })
  choices.addEventListener('keydown', e => {
    if (['ArrowDown','ArrowUp'].includes(e.key)) {
      e.preventDefault()
      Array.from(choices.querySelectorAll('button')).find(b => b !== document.activeElement)?.focus()
    }
  })
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !choices.hidden) { setChoices(false); language.focus() }
  })
  for (const name of ['focusin','pointerdown']) document.addEventListener(name, e => {
    if (!e.target.closest?.('.languages')) setChoices(false)
  })
  theme.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
    save('tenon.access.theme',root.dataset.theme)
    renderText()
  })
  const info = by('info')
  by('help').addEventListener('click',() => info.showModal())
  by('close-info').addEventListener('click',() => info.close())
  info.addEventListener('click', e => { if (e.target === info) info.close() })
  function visibility(show) {
    const pos = [pass.selectionStart,pass.selectionEnd]
    pass.type = show ? 'text' : 'password'
    reveal.setAttribute('aria-pressed',String(show))
    label(reveal, show ? t('隐藏密码','Hide password') : t('显示密码','Show password'))
    reveal.querySelector('use').setAttribute('href',show ? '#hide' : '#eye')
    try { pass.setSelectionRange(...pos) } catch {}
  }
  reveal.addEventListener('mousedown', e => { if (document.activeElement === pass) e.preventDefault() })
  reveal.addEventListener('click', () => visibility(pass.type === 'password'))
  for (const name of ['keydown','keyup']) pass.addEventListener(name, e => {
    by('caps').hidden = !e.getModifierState?.('CapsLock')
  })
  pass.addEventListener('blur', () => { by('caps').hidden = true })
  function invalid(field, fail) {
    const err = by(field.id + '-error')
    field.closest('.field').classList.toggle('bad',fail)
    field.setAttribute('aria-invalid',String(fail))
    err.hidden = !fail
    err.textContent = fail ? field === username ? t('请输入用户名','Enter your username.') : t('请输入密码','Enter your password.') : ''
    return fail
  }
  function update() {
    const left = Math.max(0,Math.ceil((unlockAt-Date.now())/1000))
    const busy = state === 'verifying', success = state === 'ok'
    submit.querySelector('.spinner').hidden = !busy
    submit.querySelector('svg').hidden = !success
    submit.disabled = busy || success || left > 0
    submit.setAttribute('aria-busy',String(busy))
    by('submit-text').textContent = busy ? t('正在登录','Signing in…') : success ? t('登录成功','Signed in')
      : left ? t(left+' 秒后重试','Try again in '+left+'s') : t('登录','Sign in')
    if (left) {
      clearTimeout(timer)
      timer = setTimeout(() => { if (Date.now() >= unlockAt) reason=''; update() }, Math.min(1000,unlockAt-Date.now()))
    }
    const msg = {
      invalid:t('用户名或密码不正确。','Incorrect username or password. Try again.'),
      rate:t('尝试次数过多，请稍后再试。','Too many attempts. Wait a moment and try again.'),
      busy:t('登录服务暂时繁忙，请稍后重试。','Sign-in is busy. Please try again shortly.'),
      network:t('连接中断，请重试。','Connection interrupted. Check your network and try again.'),
      cookies:t('请允许此网站使用 Cookie，然后重试。','Allow cookies for this site, then try again.'),
      origin:t('请直接从 Tenon 的网址打开此页并重试。','Open the Tenon website directly and try again.'),
      fields:t('请检查用户名和密码后重试。','Check the username and password and try again.')
    }[reason]
    banner.hidden = !msg
    banner.querySelector('span').textContent = msg || ''
  }
  for (const field of [username,pass]) field.addEventListener('input', () => {
    if (field.value) invalid(field,false)
    if (reason && Date.now() >= unlockAt) { reason = '';update() }
  })
  const announce = () => {
    if (!window.BroadcastChannel) return
    try { const b = new BroadcastChannel('tenon-access'); b.postMessage('signed-in'); b.close() } catch {}
  }
  const resume = () => {
    if (location.pathname === '/login') location.replace('/' + location.search + location.hash)
    else location.reload()
  }
  const check = async signal => {
    const res = await fetch('/_access/status',{cache:'no-store',credentials:'same-origin',signal})
    return res.ok && (await res.json()).authenticated === true
  }
  form.addEventListener('submit', async e => {
    e.preventDefault()
    if (state !== 'ready' || Date.now() < unlockAt) return
    reason = ''
    const a = invalid(username,!username.value.trim())
    const b = invalid(pass,!pass.value.length)
    if (a || b) { update(); (a ? username : pass).focus(); return }
    visibility(false)
    state='verifying'
    update()
    const controller = new AbortController()
    const deadline = setTimeout(()=>controller.abort(),20000)
    try {
      const res = await fetch('/_access/login',{
        method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
        signal:controller.signal,headers:{'Content-Type':'application/json','X-Tenon-Access':'1'},
        body:JSON.stringify({username:username.value.trim(),password:pass.value,remember:by('remember').checked})
      })
      const data = await res.json().catch(()=>({}))
      if (!res.ok || data.authenticated !== true) {
        reason = ({401:'invalid',429:'rate',403:'origin',400:'fields'})[res.status] || 'busy'
        if (res.status === 429) unlockAt = Date.now()+Math.max(1,Math.min(Number(data.retry)||60,60))*1000
        return
      }
      if (!await check(controller.signal)) { reason='cookies'; return }
      const motion = root.dataset.still !== 'true'
      state='ok'
      update()
      announce()
      setTimeout(resume, motion ? 200 : 0)
    } catch {
      reason='network'
    } finally {
      clearTimeout(deadline)
      if (state !== 'ok') {
        state='ready'
        update()
        if (reason === 'invalid') { pass.focus();pass.select() }
      }
    }
  })
  window.addEventListener('pagehide', () => { pass.value = '';visibility(false) })
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return
    state='ready';reason='';update()
    check().then(signed => { if (signed) resume() }).catch(()=>{})
  })
  document.addEventListener('visibilitychange',()=>{ if(document.hidden && pass.type === 'text') visibility(false) })
  renderText()
})()
