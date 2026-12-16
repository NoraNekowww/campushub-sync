// Run through verify_v320.py with a disposable local server.
import puppeteer from 'puppeteer-core'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const origin = 'http://127.0.0.1:' + Number(process.argv[2])
const browsers = []
const errors = []
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({path: join(process.env.SHOTS, name + '.png')})
}
const tid = name => '[data-testid="' + name + '"]'
const waitText = (page, text) => page.waitForFunction(
  t => document.body.innerText.includes(t), {timeout: 12000}, text,
)

async function launch(mobile) {
  const browser = await puppeteer.launch({
    executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    defaultViewport: {width: 390, height: 844, isMobile: true, hasTouch: true},
  })
  browsers.push(browser)
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', err => errors.push(err.message))
  if (mobile) await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36')
  await page.setRequestInterception(true)
  page.on('request', req => {
    if (req.url().startsWith(origin + '/schedule/api/version') && mobile) {
      return req.respond({contentType:'application/json', body:JSON.stringify({version:'3.2.1',title:'下一版本'})})
    }
    if (req.url().startsWith('http') && !req.url().startsWith(origin + '/')) return req.abort()
    return req.continue()
  })
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('campushub.popup_seen_version', '3.2.1')
    localStorage.setItem('campushub.theme', 'light')
  })
  await page.goto(origin + '/schedule/')
  await page.waitForSelector(tid('auth-username'))
  await page.type(tid('auth-username'), 'localtest')
  await page.type(tid('auth-password'), 'local-fixture-only')
  await page.click(tid('auth-submit'))
  await page.waitForSelector(tid('week-fullscreen'))
  return page
}

async function add(page, title) {
  await page.tap(tid('fab-new-todo'))
  await page.waitForSelector(tid('todo-quick-title'))
  await page.type(tid('todo-quick-title'), title)
  assert.equal(await page.$eval(tid('todo-quick-add'), el => getComputedStyle(el).backdropFilter), 'blur(16px)')
  await new Promise(resolve => setTimeout(resolve, 300))
  await shot(page, 'todo320')
  await page.click(tid('todo-quick-add') + ' button[type=submit]')
  await waitText(page, title)
}

async function edit(page, text) {
  await page.click(tid('edit-custom-event'))
  await page.waitForSelector(tid('custom-title'))
  await page.click(tid('custom-title'), {clickCount: 3})
  await page.keyboard.press('Backspace')
  await page.type(tid('custom-title'), text)
  await page.click(tid('custom-save'))
  await waitText(page, text)
}

try {
  const a = await launch(true)
  const b = await launch(false)
  await a.evaluate(() => document.documentElement.style.setProperty('--safe-top', '44px'))
  await a.waitForSelector(tid('app-update-banner'))
  await a.waitForFunction(() => document.documentElement.style.getPropertyValue('--update-height'))
  assert(await a.evaluate(() => {
    const rect = id => document.querySelector('[data-testid="' + id + '"]').getBoundingClientRect()
    return rect('app-update-banner').top >= rect('app-header').bottom &&
      rect('app-header').bottom >= 84 && rect('week-scroller').bottom <= rect('bottom-nav').top
  }))
  await new Promise(resolve => setTimeout(resolve, 350))
  await shot(a, 'banner320')
  console.log('PASS update banner below status bar and header')
  for (const page of [a,b]) await page.tap('[data-tab="todo"]')
  await a.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  const start = Date.now()
  await add(a, 'Device A')
  await waitText(b, 'Device A')
  console.log('PASS empty queue and creation A -> B', Date.now()-start, 'ms')
  await a.reload({waitUntil: 'networkidle2'})
  await a.tap('[data-tab="todo"]')
  await waitText(a, 'Device A')
  const edited = Date.now()
  await edit(a, 'Warm start')
  await waitText(b, 'Warm start')
  console.log('PASS Android cached restart -> B', Date.now()-edited, 'ms')
  let unchangedReads = 0
  const countReads = req => {
    if (req.url().includes('/api/events?')) unchangedReads++
  }
  b.on('request', countReads)
  await new Promise(resolve => setTimeout(resolve, 4200))
  b.off('request', countReads)
  assert.equal(unchangedReads, 0)
  console.log('PASS no full list requests when unchanged')
  await a.setOfflineMode(true)
  await edit(a, 'Offline edit')
  await new Promise(resolve => setTimeout(resolve, 1100))
  await edit(b, 'Newer edit')
  await a.setOfflineMode(false)
  await waitText(a, 'Newer edit')
  assert(await b.evaluate(() => document.body.innerText.includes('Newer edit')))
  console.log('PASS delayed offline edit lost to newer edit')
  await b.$eval('[data-testid="event-card"][data-source="custom"] input[type=checkbox]', el => el.click())
  await a.waitForFunction(t => !document.body.innerText.includes(t), {}, 'Newer edit')
  console.log('PASS completion B -> A')
  await add(b, 'Remove me')
  await b.waitForFunction(() => !localStorage.getItem('campushub.offline_sync_queue.v1'))
  await a.evaluate(() => window.dispatchEvent(new Event('campushub-resume')))
  await waitText(a, 'Remove me')
  await a.click(tid('edit-custom-event'))
  await a.waitForSelector(tid('custom-event-editor'))
  await a.$eval(tid('custom-event-editor'), el => [...el.querySelectorAll('button')].find(btn => /删除|移除/.test(btn.innerText)).click())
  await b.waitForFunction(() => !document.body.innerText.includes('Remove me'))
  console.log('PASS deletion A -> B')
  assert.deepEqual(errors, [])
} catch (err) {
  for (const browser of browsers) {
    for (const page of await browser.pages()) console.log(await page.evaluate(() => document.body.innerText.slice(0, 240)))
  }
  throw err
} finally {
  await Promise.all(browsers.map(b => b.close()))
}
