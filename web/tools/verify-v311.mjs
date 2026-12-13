import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, 'dist')
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const PORT = Number(process.env.PORT || 4186)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json',
}

function dayShanghai(offsetDays = 0) {
  const shanghai = new Date(Date.now() + 8 * 3600 * 1000 + offsetDays * 86400000)
  return shanghai.toISOString().slice(0, 10)
}

const TODAY = dayShanghai(0)
const TOMORROW = dayShanghai(1)
const INITIAL_EVENTS = [
  {
    id: 'course-demo-1',
    source: 'tju_schedule',
    source_id: 'c1',
    title: '信号与系统',
    start_time: `${TODAY}T10:25:00+08:00`,
    end_time: `${TODAY}T12:00:00+08:00`,
    location: '45楼B101',
    periods: [3, 4],
    is_deadline: false,
    status: 'pending',
    priority: 5,
  },
]

const failures = []
function check(name, condition, extra = '') {
  if (condition) {
    console.log(`  ✓ ${name}`)
  } else {
    failures.push(name)
    console.log(`  ✗ ${name} ${extra}`)
  }
}

async function startStaticServer() {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]).replace(/^\/schedule/, '') || '/'
    const file = join(DIST, path === '/' ? 'index.html' : path)
    if (!existsSync(file)) {
      res.writeHead(404).end('nope')
      return
    }
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' })
    res.end(readFileSync(file))
  })
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve))
  return server
}

async function main() {
  if (!existsSync(DIST)) throw new Error(`Missing ${DIST}`)
  const server = await startStaticServer()
  const profile = mkdtempSync(join(tmpdir(), 'chk-v311-'))
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: 'new',
    userDataDir: profile,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage'],
    defaultViewport: { width: 430, height: 932, isMobile: true, hasTouch: true },
  })
  const page = await browser.newPage()
  const consoleErrors = []
  page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err?.message || err}`))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/401|403|Failed to load resource/i.test(msg.text())) {
      consoleErrors.push(msg.text())
    }
  })

  const postedPayloads = []
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    const url = request.url()
    if (!url.includes('/api/')) return request.continue()
    const corsHeaders = {
      'Access-Control-Allow-Origin': `http://127.0.0.1:${PORT}`,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type, Cache-Control, Pragma, X-Admin-Token, X-Session-Token, X-Subscribe-Token',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    }
    if (request.method() === 'OPTIONS') {
      return request.respond({ status: 204, headers: corsHeaders, body: '' })
    }
    const json = (body, status = 200) =>
      request.respond({
        status,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify(body),
      })
    if (url.includes('/api/events/ms/lists')) return json({ items: [] })
    if (url.endsWith('/api/events') && request.method() === 'POST') {
      const body = JSON.parse(request.postData() || '{}')
      postedPayloads.push(body)
      return json(
        {
          id: 'created-pm-1',
          source: 'custom',
          source_id: body.client_id || 'custom-pm-1',
          title: body.title,
          start_time: body.start_time,
          end_time: body.end_time,
          location: body.location || '',
          description: body.description || '',
          is_deadline: Boolean(body.is_deadline),
          is_undated: Boolean(body.is_undated),
          status: 'pending',
          priority: 5,
          updated_at: new Date().toISOString(),
        },
        201,
      )
    }
    if (url.includes('/api/events')) return json({ items: INITIAL_EVENTS, total: INITIAL_EVENTS.length })
    if (url.includes('/api/status')) return json({ ok: true, sources: {}, scheduler: {} })
    if (url.includes('/api/config')) return json({ viewer: { admin: false }, accounts: { enabled: false } })
    if (url.includes('/api/auth/session')) {
      return json({ authenticated: true, user: { id: 1, username: 'tester' }, accounts: { enabled: false } })
    }
    if (url.includes('/api/version')) return json({ version: '3.1.1', tag: 'v3.1.1' })
    return json({})
  })

  await page.goto(`http://127.0.0.1:${PORT}/schedule/`, { waitUntil: 'networkidle2' })
  await page.waitForSelector('[data-testid="week-fullscreen"]', { timeout: 10000 })

  // 1. Open EventEditor, create an afternoon activity at 14:30 (1.5h -> 16:00)
  await page.click('[data-testid="fab-new-event"]')
  await page.waitForSelector('[data-testid="custom-event-editor"]', { timeout: 5000 })

  const hasNativeTimeInput = await page.evaluate(() =>
    Boolean(document.querySelector('[data-testid="custom-event-editor"] input[type="time"]')),
  )
  check('编辑器不再使用易导致 12h AM/PM 错乱的原生 input[type="time"]', !hasNativeTimeInput)

  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('[data-testid="custom-event-editor"] button'))
    const classBtn = btns.find((b) => b.textContent.includes('课程 / 活动日程'))
    classBtn?.click()
  })
  await page.waitForSelector('[data-testid="custom-activity-time"]', { timeout: 3000 })

  await page.type('[data-testid="custom-title"]', '下午实验活动')
  await page.evaluate((targetDate) => {
    const el = document.querySelector('[data-testid="custom-date"]')
    if (el) {
      el.value = targetDate
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }, TOMORROW)
  await page.select('[data-testid="custom-start-hour"]', '14')
  await page.select('[data-testid="custom-start-minute"]', '30')

  const periodLabel = await page.evaluate(() => {
    const box = document.querySelector('[data-testid="custom-activity-time"]')
    return box?.innerText || ''
  })
  check('24 小时制下拉框实时提示「下午」', periodLabel.includes('下午'), periodLabel)

  await page.click('[data-testid="custom-save"]')
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="custom-event-editor"]').length === 0,
    { timeout: 5000 },
  )

  check(
    '提交载荷显式带 +08:00 且保持 14:30-16:00 不串到上午',
    postedPayloads.length === 1 &&
      postedPayloads[0].start_time === `${TOMORROW}T14:30:00+08:00` &&
      postedPayloads[0].end_time === `${TOMORROW}T16:00:00+08:00`,
    JSON.stringify(postedPayloads),
  )

  // 2. Verify WeekView renders it at 14:30-16:00 (> 50% vertical position) and Win7 Aero glass styles
  const weekInspect = await page.evaluate((targetDay) => {
    const blocks = Array.from(document.querySelectorAll(`[data-testid="class-block"][data-day="${targetDay}"]`))
    const pmBlock = blocks.find((b) => b.innerText.includes('下午实验活动'))
    const col = pmBlock?.closest('.week-day-col')
    const bgImg = document.querySelector('[data-testid="global-bg-layer"] img')
    const pmStyle = pmBlock ? getComputedStyle(pmBlock) : null
    const colStyle = col ? getComputedStyle(col) : null
    const bgStyle = bgImg ? getComputedStyle(bgImg) : null
    return {
      pmText: pmBlock?.innerText || '',
      pmTopPct: pmBlock ? parseFloat(pmBlock.style.top || '0') : 0,
      pmBackdrop: pmStyle?.backdropFilter || pmStyle?.webkitBackdropFilter || '',
      colContain: colStyle?.contain || '',
      bgFilter: bgStyle?.filter || '',
    }
  }, TOMORROW)

  check(
    '课表网格中下午活动显示 14:30-16:00 且位于下半天 (top > 58%)',
    weekInspect.pmText.includes('14:30-16:00') && weekInspect.pmTopPct > 58,
    JSON.stringify(weekInspect),
  )
  check(
    '课表周列解除 contain: paint 截断且卡片启用 10px 光学模糊',
    !weekInspect.colContain.includes('paint') && weekInspect.pmBackdrop.includes('blur(10px)'),
    JSON.stringify(weekInspect),
  )
  check(
    '课表底层壁纸保持锐利无强制预模糊',
    weekInspect.bgFilter === 'none' || !weekInspect.bgFilter,
    JSON.stringify(weekInspect),
  )

  // 3. Switch to AgendaView ("仅日程") and check Backdrop Root isolation is gone on EventCard
  await page.click('[data-testid="nav-tab"][data-tab="agenda"]')
  await page.waitForSelector('[role="tablist"]', { timeout: 5000 })
  await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'))
    tabs.find((el) => el.textContent.includes('仅日程'))?.click()
  })
  await page.waitForSelector('[data-testid="event-card"]', { timeout: 5000 })

  const agendaInspect = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('[data-testid="event-card"]'))
    const pmCard = cards.find((c) => c.innerText.includes('下午实验活动'))
    const pane = pmCard?.closest('[data-testid="event-swipe-pane"]')
    const row = pmCard?.closest('[data-testid="event-card-row"]')
    const cStyle = pmCard ? getComputedStyle(pmCard) : null
    const pStyle = pane ? getComputedStyle(pane) : null
    const rStyle = row ? getComputedStyle(row) : null
    return {
      text: pmCard?.innerText || '',
      cardBackdrop: cStyle?.backdropFilter || cStyle?.webkitBackdropFilter || '',
      paneTransform: pStyle?.transform || '',
      paneOverflow: pStyle?.overflow || '',
      rowOverflow: rStyle?.overflow || '',
    }
  })

  check('日程列表卡片显示 14:30-16:00', agendaInspect.text.includes('14:30-16:00'), JSON.stringify(agendaInspect))
  check(
    '日程卡片静止态父容器无 transform / overflow:hidden 阻断 Backdrop Root，卡片真实生效 blur(12px)',
    agendaInspect.paneTransform === 'none' &&
      agendaInspect.paneOverflow === 'visible' &&
      agendaInspect.rowOverflow === 'visible' &&
      agendaInspect.cardBackdrop.includes('blur(12px)'),
    JSON.stringify(agendaInspect),
  )

  check('控制台无真实错误', consoleErrors.length === 0, consoleErrors.join(' | '))

  await browser.close()
  server.close()

  console.log(`\n${failures.length ? `FAIL (${failures.length})` : 'PASS'}`)
  if (failures.length) process.exit(1)
}

main().catch((err) => {
  console.error('FAIL', err)
  process.exit(1)
})
