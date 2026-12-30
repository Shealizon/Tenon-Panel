// Loaded only in authenticated cloud HTML. Local Tenon code and files stay unmodified.
(() => {
  'use strict'
  const raw = window.fetch.bind(window)
  const root = document.documentElement
  const t = (zh,en) => root.lang.toLowerCase().startsWith('zh') ? zh : en
  let channel, button, dialog, heading, detail, stay, action, msg, locked=false, leaving=false, checking
  try { channel = new BroadcastChannel('tenon-access') } catch {}
  function login() {
    root.setAttribute('data-access-hidden','')
    location.replace('/login')
  }
  function show(expired) {
    if(leaving || (locked && dialog?.open && !expired)) return
    locked=expired
    if(!dialog) return
    dialog.classList.toggle('expired',expired)
    msg.textContent=''
    heading.textContent=expired ? t('登录已过期','Session expired') : t('退出 Tenon？','Sign out of Tenon?')
    detail.textContent=expired
      ? t('请在新标签页重新登录。此页会保留，未提交的操作请在登录后确认。','Sign in again in a new tab. This page will stay open. Check any unsaved changes when you return.')
      : t('此浏览器中的 Tenon 页面将一并退出。云端项目会继续运行。','You’ll sign out in all Tenon tabs in this browser. Cloud projects will keep running.')
    stay.textContent=t('取消','Cancel')
    stay.hidden=expired
    action.disabled=false
    stay.disabled=false
    action.textContent=expired ? t('重新登录','Sign in again') : t('退出登录','Sign out')
    if(!dialog.open) {
      dialog.showModal()
      ;(expired?action:stay).focus({preventScroll:true})
    }
  }
  async function inspect() {
    if(checking || leaving) return checking
    checking=raw('/_access/status',{cache:'no-store',credentials:'same-origin'})
      .then(async r=>{
        if(r.status===401) show(true)
        else if(r.ok && locked && (await r.json()).authenticated) {
          locked=false
          dialog?.close()
        }
      })
      .catch(()=>{})
      .finally(()=>{checking=null;root.removeAttribute('data-access-hidden')})
    return checking
  }
  if(channel) channel.onmessage=e=>{
    if(e.data==='signed-out') login()
    if(e.data==='signed-in') inspect()
  }
  window.fetch=async function(...args) {
    const response=await raw(...args)
    if(response.status===401 && response.headers.get('X-Tenon-Session')==='required' && !locked && !leaving) show(true)
    // Preserve native request semantics. Never retry a write on the user's behalf.
    return response
  }
  async function signout() {
    if(locked) {
      window.open('/login','_blank','noopener,noreferrer')
      return
    }
    if(leaving) return
    leaving=true
    action.disabled=true
    stay.disabled=true
    msg.textContent=''
    action.textContent=t('正在退出…','Signing out…')
    const controller=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),15000)
    try {
      const response=await raw('/_access/logout',{
        method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal,
        headers:{'Content-Type':'application/json','X-Tenon-Access':'1'},body:'{}'
      })
      if(!response.ok || (await response.json()).authenticated!==false) throw new Error()
      channel?.postMessage('signed-out')
      login()
    } catch {
      leaving=false
      action.disabled=false
      stay.disabled=false
      action.textContent=t('再试一次','Retry')
      msg.textContent=t('未能确认退出，请检查网络后重试。','Could not confirm sign-out. Check your connection and retry.')
    } finally {clearTimeout(timeout)}
  }
  function initialize() {
    const area=document.querySelector('body > header .tools') || document.querySelector('body > header')
    dialog=document.createElement('dialog')
    dialog.id='cloud-session'
    dialog.setAttribute('aria-labelledby','cloud-question')
    dialog.setAttribute('aria-describedby','cloud-explainer')
    dialog.innerHTML='<h2 id="cloud-question"></h2><p id="cloud-explainer"></p><p role="alert"></p><div><button type="button"></button><button type="button"></button></div>'
    heading=dialog.querySelector('h2')
    detail=dialog.querySelector('p')
    msg=dialog.querySelector('[role=alert]')
    stay=dialog.querySelector('button')
    action=dialog.querySelector('button:last-child')
    stay.addEventListener('click',()=>{if(!locked && !leaving) dialog.close()})
    dialog.addEventListener('cancel',e=>{if(locked || leaving) e.preventDefault()})
    dialog.addEventListener('keydown',e=>e.stopPropagation())
    action.addEventListener('click',signout)
    document.body.append(dialog)
    if(area) {
      button=document.createElement('button')
      button.id='cloud-logout'
      button.type='button'
      button.title=t('退出登录','Sign out')
      button.setAttribute('aria-label',button.title)
      button.setAttribute('aria-haspopup','dialog')
      button.innerHTML='<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75"><path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M9 12h12m-4.5-4.5L21 12l-4.5 4.5"/></svg>'
      button.addEventListener('click',e=>{e.stopPropagation();show(false)})
      area.append(button)
    }
    if(locked) show(true)
  }
  window.addEventListener('DOMContentLoaded',initialize,{once:true})
  window.addEventListener('pagehide',()=>root.setAttribute('data-access-hidden',''))
  window.addEventListener('pageshow',e=>{ if(e.persisted) inspect() })
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden) inspect() })
  window.addEventListener('focus',()=>{ if(locked) inspect() })
})()
