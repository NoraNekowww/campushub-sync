import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, 'dist')
const EDGE = process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const PORT = Number(process.env.PORT || 4185)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json',
}

function dayWithOffset(offsetDays = 0) {
  const shanghai = new Date(Date.now() + 8 * 3600 * 1000 + offsetDays * 86400000)
  return shanghai.toISOString().slice(0, 10)
}

const TODAY = dayWithOffset(0)
const DAY_MINUS_5 = dayWithOffset(-5)
const DAY_MINUS_7 = dayWithOffset(-7)
const DAY_MINUS_8 = dayWithOffset(-8)

const LONG_NOTE =
  '第一行：请提前 15 分钟到达实验室签到。\n第二行：携带实验报告纸质版、学生证以及 U 盘备份数据。\n第三行：实验结束后需要整理工位并提交电子版原始记录。\n第四行：有问题联系助教王同学（13800000000）。'

const EVENTS = [
  {
    id: 'course-today',
    source: 'tju_schedule',
    source_id: 'c0',
    title: '今日早课（已结束）',
    start_time: `${TODAY}T00:30:00+08:00`,
    end_time: `${TODAY}T01:15:00+08:00`,
    location: '45楼B101',
    periods: [1],
    is_deadline: false,
    status: 'pending',
    priority: 5,
  },
  {
    id: 'course-d5',
    source: 'tju_schedule',
    source_id: 'c5',
    title: '五天前课程',
    start_time: `${DAY_MINUS_5}T10:25:00+08:00`,
    end_time: `${DAY_MINUS_5}T12:00:00+08:00`,
    location: '46楼A202',
    periods: [3, 4],
    is_deadline: false,
    status: 'pending',
    priority: 5,
  },
  {
    id: 'course-d7',
    source: 'tju_schedule',
    source_id: 'c7',
    title: '七天前课程（边界保留）',
    start_time: `${DAY_MINUS_7}T14:20:00+08:00`,
    end_time: `${DAY_MINUS_7}T16:00:00+08:00`,
    location: '43楼C303',
    periods: [6, 7],
    is_deadline: false,
    status: 'pending',
    priority: 5,
  },
  {
    id: 'course-d8',
    source: 'tju_schedule',
    source_id: 'c8',
    title: '八天前课程（应不渲染）',
    start_time: `${DAY_MINUS_8}T08:30:00+08:00`,
    end_time: `${DAY_MINUS_8}T10:05:00+08:00`,
    location: '44楼D404',
    periods: [1, 2],
    is_deadline: false,
    status: 'pending',
    priority: 5,
  },
  {
    id: 'ddl-short-note',
    source: 'custom',
    source_id: 'ddl1',
    title: '提交短备注 DDL',
    start_time: `${TODAY}T23:50:00+08:00`,
    end_time: null,
    location: '',
    is_deadline: true,
    status: 'pending',
    priority: 3,
    description: '📍 45楼B203\n带教材和计算器',
  },
  {
    id: 'sched-long-note',
    source: 'custom',
    source_id: 'sch1',
    title: '长备注自定义日程',
    start_time: `${dayWithOffset(1)}T14:00:00+08:00`,
    end_time: `${dayWithOffset(1)}T16:00:00+08:00`,
    location: '55楼B108',
    is_deadline: false,
    status: 'pending',
    priority: 5,
    description: LONG_NOTE,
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
  const profile = mkdtempSync(join(tmpdir(), 'chk-v310-'))
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: 'new',
    userDataDir: profile,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage'],
    defaultViewport: { width: 430, height: 932, isMobile: true, hasTouch: true },
  })
  const page = await browser.newPage()
  const consoleErrors = []
  page.on('pageerror', (err) => {
    consoleErrors.push(`pageerror: ${err?.stack || err?.message || err}`)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/401|403|Failed to load resource/i.test(msg.text())) {
      consoleErrors.push(msg.text())
    }
  })

  await page.evaluateOnNewDocument(() => {
    window.NativeAuthBridge = {
      getSafeAreaInsets: () => JSON.stringify({ top: 38, bottom: 24, left: 0, right: 0 }),
      setSystemBarTheme: () => {},
      readNativeStore: () => '',
      writeNativeStore: () => true,
      removeNativeStore: () => {},
      clearNativeStore: () => {},
      getAppVersion: () => '3.1.0',
      getAppVersionCode: () => 105,
    }
  })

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
    const json = (body) =>
      request.respond({
        status: 200,
        contentType: 'application/json',
        headers: corsHeaders,
        body: JSON.stringify(body),
      })
    if (url.includes('/api/events/ms/lists')) return json({ items: [] })
    if (url.includes('/api/events')) return json({ items: EVENTS, total: EVENTS.length })
    if (url.includes('/api/status')) return json({ ok: true, sources: {}, scheduler: {} })
    if (url.includes('/api/config')) return json({ viewer: { admin: false }, accounts: { enabled: false } })
    if (url.includes('/api/auth/session')) {
      return json({ authenticated: true, user: { id: 1, username: 'tester' }, accounts: { enabled: false } })
    }
    if (url.includes('/api/version')) return json({ version: '3.1.0', tag: 'v3.1.0' })
    return json({})
  })

  await page.goto(`http://127.0.0.1:${PORT}/schedule/`, { waitUntil: 'networkidle2' })
  try {
    await page.waitForSelector('[data-testid="week-fullscreen"]', { timeout: 8000 })
  } catch (e) {
    const html = await page.evaluate(() => document.body.innerHTML.slice(0, 1000))
    console.error('DEBUG BODY:', html, 'CONSOLE ERRORS:', consoleErrors)
    throw e
  }

  const noPullHandle = await page.evaluate(() => {
    const past = document.querySelector('[data-testid="class-block"].is-past-entirely')
    return past && getComputedStyle(past, '::before').content === 'none'
  })
  check('已结束课程无下拉手柄', noPullHandle)

  // 1. Safe-area & background continuity check
  const layout = await page.evaluate(() => {
    const header = document.querySelector('header[data-testid="app-header"]')
    const nav = document.querySelector('nav[data-testid="bottom-nav"]')
    const bg = document.querySelector('[data-testid="global-bg-layer"]')
    const hStyle = header ? getComputedStyle(header) : null
    const nStyle = nav ? getComputedStyle(nav) : null
    const bgRect = bg ? bg.getBoundingClientRect() : null
    return {
      headerPaddingTop: hStyle?.paddingTop,
      navPaddingBottom: nStyle?.paddingBottom,
      bgTop: bgRect?.top,
      bgHeight: bgRect?.height,
      innerHeight: window.innerHeight,
    }
  })
  check('顶栏 padding-top 避开挖孔 (38px)', layout.headerPaddingTop === '38px', JSON.stringify(layout))
  check('底栏 padding-bottom 避开手势条 (24px)', layout.navPaddingBottom === '24px', JSON.stringify(layout))
  check(
    '全局背景层依然铺满整块物理屏幕 (top=0, height=932)',
    layout.bgTop === 0 && Math.abs(layout.bgHeight - layout.innerHeight) <= 1,
    JSON.stringify(layout),
  )

  // 2. 7-day past course rendering cutoff
  const weekCounts = await page.evaluate(
    (d0, d5, d7, d8) => ({
      d0: document.querySelectorAll(`[data-testid="class-block"][data-day="${d0}"]`).length,
      d5: document.querySelectorAll(`[data-testid="class-block"][data-day="${d5}"]`).length,
      d7: document.querySelectorAll(`[data-testid="class-block"][data-day="${d7}"]`).length,
      d8: document.querySelectorAll(`[data-testid="class-block"][data-day="${d8}"]`).length,
    }),
    TODAY,
    DAY_MINUS_5,
    DAY_MINUS_7,
    DAY_MINUS_8,
  )
  check('今天已上完课程正常渲染', weekCounts.d0 === 1, JSON.stringify(weekCounts))
  check('5天前已上完课程正常渲染', weekCounts.d5 === 1, JSON.stringify(weekCounts))
  check('正好7天前课程正常渲染', weekCounts.d7 === 1, JSON.stringify(weekCounts))
  check('8天前过去课程停止渲染', weekCounts.d8 === 0, JSON.stringify(weekCounts))

  // 3. Agenda card notes + collapsible long note
  await page.click('[data-testid="nav-tab"][data-tab="agenda"]')
  await page.waitForSelector('[role="tablist"]', { timeout: 5000 })
  await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'))
    const scheduleTab = tabs.find((el) => el.textContent.includes('仅日程'))
    scheduleTab?.click()
  })
  await page.waitForSelector('[data-testid="event-card-note"]', { timeout: 5000 })

  const noteStateBefore = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('[data-testid="event-card"]'))
    const ddlCard = cards.find((c) => c.innerText.includes('提交短备注 DDL'))
    const schedCard = cards.find((c) => c.innerText.includes('长备注自定义日程'))
    const ddlNote = ddlCard?.querySelector('[data-testid="event-card-note"]')
    const ddlToggle = ddlCard?.querySelector('[data-testid="event-card-note-toggle"]')
    const schedText = schedCard?.querySelector('[data-testid="event-card-note-text"]')
    const schedToggle = schedCard?.querySelector('[data-testid="event-card-note-toggle"]')
    return {
      ddlHasNote: Boolean(ddlNote),
      ddlText: ddlNote?.innerText || '',
      ddlHasToggle: Boolean(ddlToggle),
      schedHasToggle: Boolean(schedToggle),
      schedToggleText: schedToggle?.innerText?.trim() || '',
      schedHeightBefore: schedText ? schedText.getBoundingClientRect().height : 0,
    }
  })

  check('DDL 短备注在线性列表卡片展示且屏蔽 📍', noteStateBefore.ddlHasNote && noteStateBefore.ddlText.includes('带教材和计算器') && !noteStateBefore.ddlText.includes('📍'), JSON.stringify(noteStateBefore))
  check('短备注不显示多余折叠按钮', !noteStateBefore.ddlHasToggle, JSON.stringify(noteStateBefore))
  check('长备注显示「展开备注」折叠按钮', noteStateBefore.schedHasToggle && noteStateBefore.schedToggleText.includes('展开备注'), JSON.stringify(noteStateBefore))

  await page.click('[data-testid="event-card-note-toggle"]')
  const noteStateAfter = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('[data-testid="event-card"]'))
    const schedCard = cards.find((c) => c.innerText.includes('长备注自定义日程'))
    const schedText = schedCard?.querySelector('[data-testid="event-card-note-text"]')
    const schedToggle = schedCard?.querySelector('[data-testid="event-card-note-toggle"]')
    return {
      schedToggleText: schedToggle?.innerText?.trim() || '',
      schedHeightAfter: schedText ? schedText.getBoundingClientRect().height : 0,
    }
  })
  check('点击展开后显示「收起备注」且高度展开', noteStateAfter.schedToggleText.includes('收起备注') && noteStateAfter.schedHeightAfter > noteStateBefore.schedHeightBefore, JSON.stringify({ noteStateBefore, noteStateAfter }))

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
