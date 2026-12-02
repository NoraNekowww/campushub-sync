import { PAST_COURSE_RENDER_DAYS, shiftDayKey, shouldRenderWeekEvent } from '../src/utils/weekRender.js'
import { isLongNoteText, splitNoteLocation } from '../src/utils/note.js'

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

const TODAY = '2026-12-02'

check('PAST_COURSE_RENDER_DAYS is 7 and shiftDayKey shifts calendar days cleanly', () => {
  assert(PAST_COURSE_RENDER_DAYS === 7, 'cutoff must be 7 days')
  assert(shiftDayKey('2026-12-02', -7) === '2026-11-25', '7 days before 2026-12-02 is 2026-11-25')
  assert(shiftDayKey('2026-03-01', -1) === '2026-02-28', 'month boundary shifts cleanly')
})

check('shouldRenderWeekEvent keeps past courses within 7 days and drops older than 7 days', () => {
  const makeCourse = (day, startTime = '08:30:00', endTime = '10:05:00') => ({
    id: `c-${day}`,
    source: 'tju_schedule',
    is_deadline: false,
    is_undated: false,
    hidden: false,
    status: 'pending',
    start_time: `${day}T${startTime}+08:00`,
    end_time: `${day}T${endTime}+08:00`,
  })

  // 今天已上完的课程（08:30-10:05）：保留
  assert(shouldRenderWeekEvent(makeCourse(TODAY), TODAY), 'today finished course renders')
  // 昨天、6 天前、正好 7 天前（2026-11-25）：保留
  assert(shouldRenderWeekEvent(makeCourse('2026-12-01'), TODAY), 'yesterday course renders')
  assert(shouldRenderWeekEvent(makeCourse('2026-11-26'), TODAY), '6-day-old course renders')
  assert(shouldRenderWeekEvent(makeCourse('2026-11-25'), TODAY), '7-day-old course renders')
  // 8 天前（2026-11-24）与 14 天前（2026-11-18）：不渲染
  assert(!shouldRenderWeekEvent(makeCourse('2026-11-24'), TODAY), '8-day-old course must not render')
  assert(!shouldRenderWeekEvent(makeCourse('2026-11-18'), TODAY), '14-day-old course must not render')
  // 未来课程：保留
  assert(shouldRenderWeekEvent(makeCourse('2026-12-09'), TODAY), 'future course renders')
})

check('shouldRenderWeekEvent handles deadlines, hidden, and undated events properly', () => {
  const overdueDdl = {
    id: 'd-old',
    source: 'custom',
    is_deadline: true,
    is_undated: false,
    hidden: false,
    status: 'pending',
    start_time: '2026-11-20T23:59:00+08:00',
  }
  const completedDdl = { ...overdueDdl, id: 'd-done', status: 'completed' }
  const hiddenCourse = {
    id: 'c-hidden',
    source: 'tju_schedule',
    is_deadline: false,
    hidden: true,
    start_time: `${TODAY}T14:00:00+08:00`,
  }
  const undated = {
    id: 'u-1',
    source: 'custom',
    is_deadline: true,
    is_undated: true,
    hidden: false,
    start_time: `${TODAY}T14:00:00+08:00`,
  }

  assert(shouldRenderWeekEvent(overdueDdl, TODAY), 'pending overdue DDL remains visible')
  assert(!shouldRenderWeekEvent(completedDdl, TODAY), 'completed DDL does not render')
  assert(!shouldRenderWeekEvent(hiddenCourse, TODAY), 'hidden event does not render')
  assert(!shouldRenderWeekEvent(undated, TODAY), 'undated event does not render in week grid')
})

check('isLongNoteText detects multi-line and long notes after stripping meta lines', () => {
  assert(!isLongNoteText(''), 'empty note is not long')
  assert(!isLongNoteText('带教材和计算器'), 'short single-line note is not long')
  assert(!isLongNoteText('第一行\n第二行'), '2 short lines do not collapse')
  assert(isLongNoteText('第一行\n第二行\n第三行'), '3 lines must collapse')
  assert(isLongNoteText('a'.repeat(61)), '61+ characters must collapse')

  const rawWithMeta = '📍 45楼B203\n⏱ 1.5h\n带教材'
  const { location, note } = splitNoteLocation(rawWithMeta)
  assert(location === '45楼B203', 'extracts location')
  assert(note === '带教材', 'strips meta lines cleanly')
  assert(!isLongNoteText(note), 'note after stripping meta is short')
})

if (fails.length) {
  console.error(`FAIL (${fails.length}):\n` + fails.map((f) => `  - ${f}`).join('\n'))
  process.exit(1)
}
console.log(`PASS (${passed}/${passed}) — v3.1.0 7-day past render & note collapse tests`)
