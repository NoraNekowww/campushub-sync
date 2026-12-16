import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { dayKey, formatShanghaiIso, minutesOfDay, timeLabel, toDate } from '../src/utils/datetime.js'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

let passed = 0
const fails = []

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed')
}

function check(name, fn) {
  try {
    fn()
    passed += 1
  } catch (err) {
    fails.push(`${name}: ${err?.stack || err?.message || err}`)
  }
}

check('Afternoon custom activities (14:00, 15:30, 20:00) preserve exact afternoon hours with +08:00', () => {
  for (const [hh, mm] of [
    ['14', '00'],
    ['15', '30'],
    ['20', '45'],
  ]) {
    const raw = `2026-12-13T${hh}:${mm}:00+08:00`
    const iso = formatShanghaiIso(toDate(raw))
    assert(iso === raw, `expected ${raw}, got ${iso}`)
    assert(timeLabel(iso) === `${hh}:${mm}`, `timeLabel mismatch for ${iso}`)
    assert(dayKey(iso) === '2026-12-13', `dayKey mismatch for ${iso}`)
    assert(minutesOfDay(iso) === Number(hh) * 60 + Number(mm), `minutesOfDay mismatch for ${iso}`)
    assert(minutesOfDay(iso) >= 12 * 60, `afternoon event ${iso} must never shift to AM`)
  }
})

check('EventEditor uses explicit 24h picker instead of native input[type="time"] and emits +08:00', () => {
  const editorVue = readFileSync(join(ROOT, 'src/components/EventEditor.vue'), 'utf8')
  assert(!/type="time"/i.test(editorVue), 'EventEditor must not use native input[type="time"] (causes 12h AM/PM shift on Chinese WebView)')
  const picker = readFileSync(join(ROOT, 'src/components/TimePicker.vue'), 'utf8')
  assert(editorVue.match(/<TimePicker v-model="form.start"/g)?.length === 2, 'both event types must use TimePicker')
  assert(!/<select|type="time"/i.test(picker) && picker.includes('inputmode="numeric"'), 'picker needs numeric entry without dropdowns')
  assert(editorVue.includes('`${normalizedDate}T${normalizedStart}:00+08:00`'), 'EventEditor submit must emit explicit +08:00 offset')
})

check('Glass: no Backdrop Root blocking on EventCard at rest or week-day-col', () => {
  const styleCss = readFileSync(join(ROOT, 'src/style.css'), 'utf8')
  const cardVue = readFileSync(join(ROOT, 'src/components/EventCard.vue'), 'utf8')
  const appVue = readFileSync(join(ROOT, 'src/App.vue'), 'utf8')

  assert(!/\.week-day-col\s*\{[^}]*contain\s*:/i.test(styleCss), 'week-day-col must not have contain: layout paint')
  const swipePaneCss = styleCss.match(/\.swipe-pane\s*\{[^}]*\}/)?.[0] || ''
  assert(!/transform\s*:|will-change\s*:/i.test(swipePaneCss), '.swipe-pane CSS must not statically set transform/will-change')
  assert(cardVue.includes("if (!dragging.value && offset.value === 0)"), 'EventCard cardStyle must omit transform/will-change at rest')
  assert(!appVue.includes('Math.max(20, Number(cfg.blur'), 'App.vue must not force 20px pre-blur on week background')
})

if (fails.length) {
  console.error(`FAIL (${fails.length}):\n` + fails.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
console.log(`PASS (${passed}/${passed}) — v3.1.1 afternoon time & Glass checks`)
