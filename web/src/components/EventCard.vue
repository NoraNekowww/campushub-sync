<script>
// 同一屏只留一张卡片停在「露出删除」的状态：滑开第二张时，第一张自动收回。
let currentCloser = null
function claimSwipe(closer) {
  if (currentCloser && currentCloser !== closer) currentCloser()
  currentCloser = closer
}
function releaseSwipe(closer) {
  if (currentCloser === closer) currentCloser = null
}
</script>

<template>
  <div
    class="swipe-row relative rounded-2xl"
    :class="(dragging || offset !== 0) ? 'overflow-hidden' : ''"
    data-testid="event-card-row"
    @focusin="revealForFocus"
  >
    <!-- 卡片底层操作层：
         1. 往左滑动 (offset < 0)：露出右侧红色「删除」按钮；
         2. 往右滑动 (offset > 0)：露出左侧琥珀金色「重点」标记按钮 -->
    <!-- 右侧：左滑删除 -->
    <div
      v-if="allowDelete"
      class="absolute inset-y-0 right-0 flex items-center px-1.5 transition-opacity duration-150"
      :class="offset < 0 ? 'opacity-100' : 'opacity-0 pointer-events-none'"
    >
      <button
        type="button"
        class="inline-flex h-[calc(100%-0.75rem)] min-w-[72px] flex-col items-center justify-center gap-1
               rounded-xl bg-rose-500 px-3 text-xs font-semibold text-white
               transition-colors hover:bg-rose-600 disabled:opacity-60 shadow-sm shadow-rose-500/30"
        :aria-label="`删除日程：${event.title}`"
        data-testid="swipe-delete"
        :disabled="busy"
        @click.stop="remove"
      >
        <Trash2 :size="15" />
        删除
      </button>
    </div>

    <!-- 左侧：右滑标记重点 / 取消重点 -->
    <div
      class="absolute inset-y-0 left-0 flex items-center px-1.5 transition-opacity duration-150"
      :class="offset > 0 ? 'opacity-100' : 'opacity-0 pointer-events-none'"
    >
      <button
        type="button"
        class="inline-flex h-[calc(100%-0.75rem)] min-w-[72px] flex-col items-center justify-center gap-1
               rounded-xl px-3 text-xs font-semibold transition-colors shadow-sm"
        :class="
          isImportant
            ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/30'
            : 'bg-amber-400 hover:bg-amber-500 text-amber-950 shadow-amber-400/30'
        "
        :aria-label="`${isImportant ? '取消重点' : '标为重点'}：${event.title}`"
        data-testid="swipe-star"
        :disabled="busy"
        @click.stop="toggleStar"
      >
        <Star :size="15" :class="isImportant ? 'fill-current' : ''" />
        {{ isImportant ? '取消重点' : '标为重点' }}
      </button>
    </div>

    <div
      class="swipe-pane rounded-2xl"
      :class="(dragging || offset !== 0) ? 'overflow-hidden' : ''"
      :style="allowDelete ? cardStyle : null"
      data-testid="event-swipe-pane"
    >
      <article
        ref="cardEl"
        class="card relative overflow-hidden rounded-2xl transition-[border-color,background-color,box-shadow] duration-150"
        :class="[
          isImportant ? 'is-important border-amber-300/80 bg-amber-50/40 dark:border-amber-500/40 dark:bg-amber-950/20 shadow-xs' : ''
        ]"
        data-testid="event-card"
        :data-kind="event.is_deadline ? 'deadline' : 'class'"
        :data-source="event.source"
        :data-status="event.status"
        @pointerdown="allowDelete ? onPointerDown($event) : null"
        @pointermove="allowDelete ? onPointerMove($event) : null"
        @pointerup="allowDelete ? onPointerUp($event) : null"
        @pointercancel="allowDelete ? onPointerUp($event) : null"
        @click.capture="allowDelete ? onClickCapture($event) : null"
      >
      <!-- 左侧强调指示条（内嵌绝对定位，消除单边不对称 border-l-4 破坏卡片圆角导致的方角问题；加宽并饱满着色，杜绝低饱和禁用感） -->
      <span
        class="pointer-events-none absolute left-2 top-5 bottom-5 w-[3px] rounded-full transition-colors"
        :class="accentColor"
      />
      <!-- 内容层：将 opacity-60 加在内容层而非卡片外壳，彻底杜绝 Chromium/WebKit 将带 backdrop-filter 的半透明图层降级为直角方框的渲染 Bug -->
      <div class="flex gap-2.5 px-5 py-4 transition-opacity duration-200" :class="event.status === 'completed' ? 'opacity-55' : ''">
        <!-- real checkbox for tickable events (deadlines & custom events) -->
        <label v-if="tickable" class="mt-0.5 shrink-0 cursor-pointer" :title="event.status === 'completed' ? '标记为未完成' : '标记为已完成'">
          <input
            type="checkbox"
            :checked="event.status === 'completed'"
            :aria-label="`${event.status === 'completed' ? '标记为未完成' : '标记为已完成'}：${event.title}`"
            class="peer sr-only"
            @change="handleToggle"
          />
          <CheckCircle2
            v-if="event.status === 'completed'"
            :size="20"
            class="text-emerald-500 transition-transform duration-200"
            :class="ticking ? 'scale-125' : 'scale-100'"
          />
          <Circle
            v-else
            :size="20"
            class="text-slate-700/60 transition-all duration-200 peer-focus-visible:text-brand-500 dark:text-white/60"
            :class="ticking ? 'scale-90 text-brand-500' : 'scale-100'"
          />
        </label>

        <div
          class="min-w-0 flex-1 relative"
          :class="collapsible ? 'cursor-pointer' : ''"
          :role="collapsible ? 'button' : undefined"
          :tabindex="collapsible ? 0 : undefined"
          :aria-expanded="collapsible ? expanded : undefined"
          data-testid="event-body"
          @click="toggleExpanded"
          @keydown.enter.prevent="toggleExpanded"
          @keydown.space.prevent="toggleExpanded"
        >
          <!-- 划掉时的轻量流畅划线动画层 (硬件加速 transform + opacity) -->
          <div
            v-if="tickingStrike"
            class="pointer-events-none absolute left-0 top-[11px] h-[1.5px] w-full rounded-full bg-emerald-500/80 [transform:translateZ(0)] animate-strikethrough"
          />

          <div class="flex items-start gap-2 pr-8">
            <!-- 标题要能看全：长课名/长待办名换行显示，而不是被截成一行省略号 -->
            <h3
              class="min-w-0 flex-1 break-words text-[16px] font-semibold leading-snug transition-all duration-300 flex items-center flex-wrap gap-1.5"
              :class="event.status === 'completed' ? 'line-through decoration-slate-400 text-slate-400 dark:text-slate-500' : ''"
            >
              <span>{{ event.title }}</span>
              <span
                v-if="isImportant"
                class="inline-flex items-center gap-0.5 rounded-md bg-amber-100/90 px-1.5 py-0 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
              >
                <Star :size="10" class="fill-current text-amber-500" />
                重点
              </span>
            </h3>
            <!-- 仅单点无时间段的 DDL 任务才显示紧迫性（且受 showPriority 开关控制） -->
            <span
              v-if="showPriority && isPointDeadline && priority"
              class="chip shrink-0 border-transparent"
              :class="urgencyColorClass"
            >
              {{ priority.label }}
            </span>
            <ChevronDown
              v-if="collapsible"
              :size="15"
              class="mt-0.5 shrink-0 text-slate-400 transition-transform"
              :class="expanded ? 'rotate-180' : ''"
              aria-hidden="true"
            />
          </div>

          <!-- 折叠态就「时间区间 + 地点」：课表卡片一排排扫过去要能一眼看完 -->
          <div
            v-if="collapsible"
            class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 font-medium dark:text-slate-300"
            data-testid="event-basics"
          >
            <span class="inline-flex items-center gap-1 tabular-nums tracking-tight">
              <Clock :size="12" class="text-slate-500 dark:text-slate-400 font-sans" />{{ timeLabel(event.start_time) }}-{{ endLabel }}
            </span>
            <span v-if="noteLocation" class="inline-flex items-center gap-1">
              <MapPin :size="12" class="text-slate-500 dark:text-slate-400" />{{ noteLocation }}
            </span>
            <!-- 折叠态也要能改：调课、换教室、加备注都从这里进 -->
            <button
              class="absolute -right-2 -top-2 flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-white/20 dark:text-slate-300"
              :aria-label="`编辑：${event.title}`"
              data-testid="edit-custom-event"
              @click.stop="openCustomEditor(event)"
            >
              <Pencil :size="14" /><span class="sr-only">编辑</span>
            </button>
          </div>

          <div
            v-else
            class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 font-medium dark:text-slate-300"
          >
            <span v-if="event.is_undated" class="inline-flex items-center gap-1">
              <Clock :size="12" class="text-slate-500 dark:text-slate-400" />{{ undatedLabel }}
            </span>
            <span v-else-if="event.is_deadline" class="inline-flex items-center gap-1">
              <Clock :size="12" class="text-slate-500 dark:text-slate-400" />{{ deadlineLabel }}
            </span>
            <span v-else class="inline-flex items-center gap-1 tabular-nums tracking-tight">
              <Clock :size="12" class="text-slate-500 dark:text-slate-400 font-sans" />{{ timeLabel(event.start_time) }}-{{ endLabel }}
              <span v-if="durationText" class="text-slate-600 dark:text-slate-400 font-sans">· {{ durationText }}</span>
            </span>
            <!-- 地点只属于活动日程：待办 DDL 没有固定地点，卡片上不显示 -->
            <span v-if="noteLocation && !event.is_deadline" class="inline-flex items-center gap-1">
              <MapPin :size="12" class="text-slate-500 dark:text-slate-400" />{{ noteLocation }}
            </span>
            <!-- 仅单点非时间段任务显示剩几天/倒计时，且颜色与中高低标签保持严格一致（历史归档页关闭紧迫徽章） -->
            <span v-if="showPriority && isPointDeadline && countdownInfo" class="chip border-transparent" :class="urgencyColorClass">
              <AlertTriangle v-if="countdownInfo.tone === 'danger'" :size="11" />
              {{ countdownInfo.text }}
            </span>
            <button
              class="absolute -right-2 -top-2 flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-white/20 dark:text-slate-300"
              :aria-label="`编辑：${event.title}`"
              data-testid="edit-custom-event"
              @click.stop="openCustomEditor(event)"
            >
              <Pencil :size="14" /><span class="sr-only">编辑</span>
            </button>
          </div>

          <!-- 点开才给的详情 -->
          <dl
            v-if="collapsible && expanded"
            class="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-slate-200/80 pt-2.5 text-xs text-slate-700 dark:border-slate-700/60 dark:text-slate-300"
            data-testid="event-detail"
          >
            <div v-if="periodLabel(event.periods)" class="flex gap-1.5">
              <dt class="shrink-0 font-medium text-slate-600 dark:text-slate-400">节次</dt>
              <dd class="text-slate-800 dark:text-slate-200">{{ periodLabel(event.periods) }}</dd>
            </div>
            <div v-if="durationPlain" class="flex gap-1.5">
              <dt class="shrink-0 font-medium text-slate-600 dark:text-slate-400">时长</dt>
              <dd class="text-slate-800 dark:text-slate-200">{{ durationPlain }}</dd>
            </div>
            <div v-if="event.teacher" class="flex gap-1.5">
              <dt class="shrink-0 font-medium text-slate-600 dark:text-slate-400">教师</dt>
              <dd class="min-w-0 truncate text-slate-800 dark:text-slate-200">{{ event.teacher }}</dd>
            </div>
            <div v-if="event.week" class="flex gap-1.5">
              <dt class="shrink-0 font-medium text-slate-600 dark:text-slate-400">周次</dt>
              <dd class="text-slate-800 dark:text-slate-200">第 {{ event.week }} 周</dd>
            </div>
            <div v-if="sourceLabel" class="flex gap-1.5">
              <dt class="shrink-0 font-medium text-slate-600 dark:text-slate-400">来源</dt>
              <dd class="text-slate-800 dark:text-slate-200">{{ sourceLabel }}</dd>
            </div>
            <div v-if="courseExtraNote" class="col-span-2 flex gap-1.5">
              <dt class="shrink-0 font-medium text-slate-600 dark:text-slate-400">备注</dt>
              <dd class="min-w-0 whitespace-pre-wrap break-words text-slate-800 dark:text-slate-200">{{ courseExtraNote }}</dd>
            </div>
          </dl>

          <!-- 日程与 DDL 备注（非课表折叠卡，直接在线性列表卡片内展示，过长自动折叠可展开） -->
          <div
            v-if="!collapsible && noteText"
            class="mt-2 rounded-xl bg-slate-900/[0.04] px-2.5 py-1.5 text-xs leading-relaxed text-slate-600 dark:bg-white/[0.05] dark:text-slate-300"
            :class="canCollapseNote ? 'cursor-pointer transition-colors hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.08]' : ''"
            data-testid="event-card-note"
            @click.stop="canCollapseNote && toggleNoteExpanded()"
          >
            <p
              ref="noteEl"
              data-testid="event-card-note-text"
              class="whitespace-pre-wrap break-words"
              :class="shouldClampNote ? 'line-clamp-2' : ''"
            >{{ noteText }}</p>
            <button
              v-if="canCollapseNote"
              type="button"
              data-testid="event-card-note-toggle"
              class="mt-1 inline-flex items-center gap-0.5 text-[11px] font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300"
              :aria-expanded="noteExpanded"
              @click.stop="toggleNoteExpanded"
            >
              <span>{{ noteExpanded ? '收起备注' : '展开备注' }}</span>
              <ChevronUp v-if="noteExpanded" :size="12" />
              <ChevronDown v-else :size="12" />
            </button>
          </div>

          <!-- 附件列表（离线模式存本机，直接按 data URL 打开） -->
          <div
            v-if="event.attachments && event.attachments.length"
            class="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100/80 pt-2 dark:border-slate-800/60"
            data-testid="event-attachments"
          >
            <a
              v-for="att in event.attachments"
              :key="att.id"
              :href="att.url || api.attachmentUrl(att.id)"
              :download="att.local ? att.name : undefined"
              target="_blank"
              class="inline-flex items-center gap-1 rounded-md border border-slate-200/90 bg-slate-50/80 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-brand-500/50 dark:hover:bg-brand-500/10 dark:hover:text-brand-300"
              :title="att.name"
              @click.stop
            >
              <Paperclip :size="11" class="text-brand-600 dark:text-brand-400" />
              <span class="max-w-[130px] truncate">{{ att.name }}</span>
            </a>
          </div>
        </div>
      </div>
      </article>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  GraduationCap,
  MapPin,
  Paperclip,
  Pencil,
  Star,
  Trash2,
} from 'lucide-vue-next'
import { api } from '../api'
import { countdown, durationLabel, formatMonthDayTime, periodLabel, periodsShort, timeLabel } from '../utils/datetime'
import { isLongNoteText, splitNoteLocation } from '../utils/note'
import { isImportantEvent, openCustomEditor, toggleImportantEvent } from '../store'
import { useBackHandler } from '../utils/backNavigation'

function formatAttachmentSize(size) {
  if (!size) return '0 B'
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

const props = defineProps({
  event: { type: Object, required: true },
  /* 是否允许左右滑开删除（历史归档页禁用，只读呈现与取消划掉） */
  allowDelete: { type: Boolean, default: true },
  /* 是否显示中高低优先级紧迫徽章（历史归档页关闭，去除未完成时的标签） */
  showPriority: { type: Boolean, default: true },
})
const emit = defineEmits(['toggle', 'remove'])

/* ----------------------------------------------- 划掉任务时的轻量流畅动效 */
const ticking = ref(false)
const tickingStrike = ref(false)

function handleToggle() {
  const isGoingToComplete = props.event.status !== 'completed'
  if (isGoingToComplete) {
    ticking.value = true
    tickingStrike.value = true
    // 微触觉反馈 (如果设备支持)
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(12)
      }
    } catch {}
    // 划线与图标微弹动效播放 220ms 后触发状态变更，低性能手机完全无感知延迟但极具质感
    setTimeout(() => {
      emit('toggle', props.event)
      setTimeout(() => {
        ticking.value = false
        tickingStrike.value = false
      }, 100)
    }, 220)
  } else {
    emit('toggle', props.event)
  }
}

/* ----------------------------------------------- 折叠 / 展开（课表卡片） */

// 课表课程默认只露「时间区间 + 地点」，点一下才给教师、周次、节次这些。
// 待办那类卡片本来就是要做的事，信息一行就够，不折腾。
const collapsible = computed(() => props.event.source === 'tju_schedule' && !props.event.is_deadline)
const expanded = ref(false)
useBackHandler(expanded, () => {
  expanded.value = false
})

function toggleExpanded() {
  if (!collapsible.value) return
  expanded.value = !expanded.value
}

/* ------------------------------------------------------- 左右滑动删除 */

// 拖过这个距离就吸附到「已露出」，否则弹回原位
const THRESHOLD = 52
// 露出后的位移；再往同方向拖会有阻尼
const REVEAL = 96
const MAX = 128

const offset = ref(0)
const dragging = ref(false)
const busy = ref(false)
const cardEl = ref(null)

let pointerId = null
let startX = 0
let startY = 0
let baseOffset = 0
let axis = null
let movedDuringDrag = false
// 拖过之后那一次 click 不该落到卡片里的按钮上
let swallowClick = false

const cardStyle = computed(() => {
  if (!dragging.value && offset.value === 0) {
    // 静止态不加 transform / will-change，防止 Chromium/WebView 建立 Backdrop Root 阻断卡片透明磨砂折射
    return { touchAction: 'pan-y' }
  }
  return {
    transform: `translate3d(${offset.value}px, 0, 0)`,
    transition: dragging.value ? 'none' : 'transform 180ms ease',
    willChange: dragging.value ? 'transform' : 'auto',
    // 横向手势归我们，纵向留给页面滚动
    touchAction: 'pan-y',
  }
})

/* 只有落在输入控件上才不接管手势：手指从「划掉」「编辑」上开始滑也应该能滑开，
   那一次点击会被 swallowClick 吃掉（拖过之后不该再触发按钮）。 */
const GESTURE_BLOCKERS = 'input, textarea, select'
let moveRaf = null
let pendingOffset = 0

function onPointerDown(event) {
  if (busy.value) return
  if (event.pointerType === 'mouse' && event.button !== 0) return
  if (event.target?.closest?.(GESTURE_BLOCKERS)) return
  pointerId = event.pointerId
  startX = event.clientX
  startY = event.clientY
  baseOffset = offset.value
  axis = null
  movedDuringDrag = false
}

function onPointerMove(event) {
  if (pointerId === null || event.pointerId !== pointerId) return
  const dx = event.clientX - startX
  const dy = event.clientY - startY
  if (axis === null) {
    if (Math.hypot(dx, dy) < 8) return
    if (Math.abs(dx) <= Math.abs(dy)) {
      // 判定为纵向：交还给页面滚动，本次拖动作废
      pointerId = null
      return
    }
    axis = 'x'
    dragging.value = true
    try {
      cardEl.value?.setPointerCapture?.(pointerId)
    } catch {
      /* 老浏览器不支持指针捕获，不影响功能 */
    }
  }
  movedDuringDrag = true
  let next = baseOffset + dx
  if (next > MAX) next = MAX + (next - MAX) * 0.25
  if (next < -MAX) next = -MAX + (next + MAX) * 0.25
  pendingOffset = Math.round(next)
  if (!moveRaf) {
    moveRaf = requestAnimationFrame(() => {
      moveRaf = null
      offset.value = pendingOffset
    })
  }
}

function onPointerUp(event) {
  if (moveRaf) {
    cancelAnimationFrame(moveRaf)
    moveRaf = null
  }
  if (pointerId === null || (event && event.pointerId !== pointerId)) return
  if (dragging.value) {
    const settled = Math.abs(offset.value) >= THRESHOLD ? Math.sign(offset.value) * REVEAL : 0
    offset.value = settled
    dragging.value = false
    if (movedDuringDrag) swallowClick = true
    if (settled !== 0) claimSwipe(close)
  }
  if (offset.value === 0) releaseSwipe(close)
  axis = null
  pointerId = null
}

function close() {
  offset.value = 0
  releaseSwipe(close)
}

function revealForFocus(event) {
  // 键盘 Tab 到「删除」上也要能看见它
  if (event.target?.dataset?.testid === 'swipe-delete' && offset.value === 0) {
    claimSwipe(close)
    offset.value = -REVEAL
  }
}

function onClickCapture(event) {
  if (swallowClick) {
    swallowClick = false
    event.stopPropagation()
    event.preventDefault()
    return
  }
  if (offset.value !== 0) {
    // 已露出时点卡片正文 = 收回
    event.stopPropagation()
    event.preventDefault()
    close()
  }
}

function remove() {
  busy.value = true
  close()
  emit('remove', props.event)
  busy.value = false
}

onBeforeUnmount(() => {
  if (moveRaf) cancelAnimationFrame(moveRaf)
  releaseSwipe(close)
  if (revealed.value) offset.value = 0
})

const revealed = computed(() => offset.value !== 0)

/* ------------------------------------------------------------ 展示用 */

const SOURCE_LABELS = {
  tju_schedule: '天津大学课表',
  custom: '个人日程',
}

const sourceLabel = computed(() => SOURCE_LABELS[props.event.source] || '个人日程')

/* 待办任务没有地点字段，地点是并进备注的（`📍 45楼B203`）：摘出来当地点用，
   备注里只留用户自己写的那部分 —— 界面上不会重复出现那行文本。 */
const noteParts = computed(() => splitNoteLocation(props.event.description))
const noteLocation = computed(() => props.event.location || noteParts.value.location)
const noteText = computed(() => noteParts.value.note)
const courseExtraNote = computed(() => {
  const text = noteText.value
  if (!text) return ''
  if (props.event.teacher && text === `教师：${props.event.teacher}`) return ''
  return text
})

const noteEl = ref(null)
const noteExpanded = ref(false)
const noteOverflows = ref(false)
const canCollapseNote = computed(() => noteOverflows.value || isLongNoteText(noteText.value))
const shouldClampNote = computed(() => canCollapseNote.value && !noteExpanded.value)

function toggleNoteExpanded() {
  if (!canCollapseNote.value) return
  noteExpanded.value = !noteExpanded.value
}

function checkNoteOverflow() {
  const el = noteEl.value
  if (!el || collapsible.value || !noteText.value) return
  if (shouldClampNote.value) {
    if (el.scrollHeight > el.clientHeight + 2) {
      noteOverflows.value = true
    }
    return
  }
  const style = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null
  const lh = style ? parseFloat(style.lineHeight) : NaN
  if (Number.isFinite(lh) && lh > 0 && el.scrollHeight > lh * 2 + 4) {
    noteOverflows.value = true
  }
}

onMounted(() => {
  nextTick(checkNoteOverflow)
})

watch(noteText, () => {
  noteExpanded.value = false
  noteOverflows.value = false
  nextTick(checkNoteOverflow)
})
const sourceIcon = computed(() => (props.event.source === 'tju_schedule' ? GraduationCap : props.event.source === 'custom' ? Pencil : CalendarDays))
const isImportant = computed(() => isImportantEvent(props.event))

function toggleStar() {
  toggleImportantEvent(props.event)
  close()
}

const accentColor = computed(() => {
  if (isImportant.value) {
    return 'bg-amber-400 dark:bg-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.55)]'
  }
  if (props.event.status === 'completed') {
    return 'bg-emerald-500/50'
  }
  return props.event.is_deadline
    ? 'bg-rose-500 dark:bg-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.35)]'
    : 'bg-brand-600 dark:bg-brand-400 shadow-[0_0_8px_rgba(var(--brand-500),0.35)]'
})

const timeLabelSafe = timeLabel
const endLabel = computed(() => timeLabel(props.event.end_time) || '—')
const durationText = computed(() => durationLabel(props.event.start_time, props.event.end_time, props.event.periods))
// 展开区把「节次」单独列一行，时长就别再重复一遍节数
const durationPlain = computed(() => durationLabel(props.event.start_time, props.event.end_time, null))
const durationShort = computed(() => periodsShort(props.event.start_time, props.event.end_time, props.event.periods))

/* 能划掉的：待办 + 自定义日程。课表课程不给划 —— 它不是"完成/未完成"语义。 */
const tickable = computed(
  () =>
    props.event.is_deadline ||
    props.event.source === 'custom',
)

const deadlineLabel = computed(() => formatMonthDayTime(props.event.start_time) || '—')

// 是否为带时间跨度/定期发生的时间段任务（如带结束时间、或者有节次安排的任务）
const isRangeTask = computed(() => {
  const ev = props.event
  if (!ev) return false
  if (Array.isArray(ev.periods) && ev.periods.length > 0) return true
  if (ev.end_time && ev.start_time && ev.end_time !== ev.start_time) return true
  return false
})

// 仅真正的单点截止任务才计算紧迫性及倒计时（时间段任务是定期发生的，不显示剩几天和紧迫性）
const isPointDeadline = computed(() => Boolean(props.event.is_deadline) && !isRangeTask.value && !props.event.is_undated)

/* 无截止时间待办：没有「什么时候要交」，卡片上改成显示它是哪天记下来的 */
const undatedLabel = computed(() => {
  const raw = props.event.created_at || props.event.start_time
  const text = formatMonthDayTime(raw)
  if (!text) return '无截止时间'
  return `无截止 · 建立于 ${text}`
})

const priority = computed(() => {
  if (!isPointDeadline.value) return null
  const value = Number(props.event.priority ?? 5)
  const startTime = props.event.start_time
  let daysDiff = 999
  if (startTime) {
    const targetMs = new Date(startTime).getTime()
    if (!Number.isNaN(targetMs)) {
      daysDiff = (targetMs - Date.now()) / (1000 * 60 * 60 * 24)
    }
  }

  // 1. 显式高优（如微软待办加星/高重要度）或已逾期/当天即将截止
  if (value <= 2 || (daysDiff <= 1 && daysDiff >= -30)) {
    return { label: '高', level: 'high' }
  }

  // 2. 远期任务（超过 3 天截止）：绝对不能是黄色“中”，判定为低紧迫度
  if (daysDiff > 3 || value > 5) {
    return { label: '低', level: 'low' }
  }

  // 3. 仅 1-3 天内临近截止的普通任务才标记为黄色“中”
  if (daysDiff <= 3 && daysDiff > 1) {
    return { label: '中', level: 'medium' }
  }

  return { label: '低', level: 'low' }
})

const countdownInfo = computed(() =>
  isPointDeadline.value && props.event.status !== 'completed' ? countdown(props.event.start_time) : null,
)

// 让「剩几天」和「中高低」图标颜色完全一致：
// 高 -> 红色 (bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300)
// 中 -> 黄色 (bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300)
// 低 -> 灰色 (bg-slate-100 text-slate-600 dark:bg-slate-700/50 dark:text-slate-300)
const urgencyColorClass = computed(() => {
  const p = priority.value
  if (!p) return 'bg-slate-100 text-slate-600 dark:bg-slate-700/50 dark:text-slate-300'
  if (p.level === 'high') return 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
  if (p.level === 'medium') return 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
  return 'bg-slate-100 text-slate-600 dark:bg-slate-700/50 dark:text-slate-300'
})
</script>
