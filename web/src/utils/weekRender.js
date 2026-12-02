import { dayKey } from './datetime.js'

export const PAST_COURSE_RENDER_DAYS = 7

/**
 * 按纯 YYYY-MM-DD 日历天数加减（UTC 午夜换算，避免本地时区/夏令时边界偏差）。
 */
export function shiftDayKey(ymd, deltaDays) {
  if (!ymd || typeof ymd !== 'string') return ''
  const ts = Date.parse(`${ymd.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(ts)) return ''
  return new Date(ts + deltaDays * 86400000).toISOString().slice(0, 10)
}

/**
 * 周课表渲染过滤：
 * - 隐藏项、无截止待办、已完成 DDL 不渲染；
 * - 非 DDL 的课程/时段日程：7 天内即使已上完也实时加载渲染，超过 7 天前则不渲染以节省性能；
 * - 未完成的 DDL 始终保留渲染。
 */
export function shouldRenderWeekEvent(event, todayKeyStr, pastDays = PAST_COURSE_RENDER_DAYS) {
  if (!event || event.hidden || event.is_undated) return false
  if (event.is_deadline && event.status === 'completed') return false
  const eventDay = dayKey(event.start_time)
  if (!eventDay) return false
  const cutoffKey = shiftDayKey(todayKeyStr, -pastDays)
  if (cutoffKey && !event.is_deadline && eventDay < cutoffKey) {
    return false
  }
  return true
}
