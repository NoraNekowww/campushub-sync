<template>
  <Teleport to="body">
    <div
      v-if="event"
      class="fixed inset-0 z-50 flex items-center justify-center px-4 bg-slate-950/35 backdrop-blur-md animate-fade-in"
      :style="{
        paddingTop: 'calc(1rem + var(--safe-top, 0px))',
        paddingBottom: 'calc(1rem + var(--safe-bottom, 0px))',
      }"
      data-testid="class-detail"
      @click.self="close"
    >
      <div
        class="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-3xl p-5 transition-opacity
               border border-white/70 bg-white/62 dark:border-white/15 dark:bg-slate-900/65
               backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.88),0_24px_60px_-12px_rgba(15,23,42,0.35)] [transform:translateZ(0)]"
      >
        <header class="flex items-start gap-2">
          <div class="min-w-0 flex-1">
            <!-- DDL 状态与倒计时徽章 -->
            <div v-if="event.is_deadline" class="mb-2 flex flex-wrap items-center gap-1.5">
              <span
                class="chip border-transparent bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200 text-[11px] font-semibold"
              >
                截止任务 · DDL
              </span>
              <span
                v-if="ddlCountdown"
                class="chip border-transparent text-[11px] font-semibold"
                :class="
                  ddlCountdown.tone === 'danger'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                    : ddlCountdown.tone === 'warn'
                      ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                "
              >
                {{ ddlCountdown.text }}
              </span>
            </div>

            <p class="text-xl font-bold leading-snug text-slate-900 dark:text-white" data-testid="class-detail-title">
              {{ event.title }}
            </p>

            <!-- 时间展示 -->
            <div
              class="mt-3 flex items-center gap-2.5 rounded-2xl bg-slate-100/80 px-3.5 py-2.5 text-base font-bold text-slate-800 dark:bg-slate-800/60 dark:text-slate-100 border border-slate-200/60 dark:border-slate-700/40"
              data-testid="class-detail-time"
            >
              <Clock :size="18" class="shrink-0 text-brand-600 dark:text-brand-400" />
              <span class="tracking-tight font-mono">
                {{ event.is_deadline && !event.end_time ? `截止：${timeRange}` : timeRange }}
              </span>
            </div>

            <!-- 地点展示 -->
            <div
              v-if="event.location"
              class="mt-2.5 flex items-center gap-2.5 rounded-2xl bg-brand-50/90 px-3.5 py-2.5 text-[15px] font-bold text-brand-900 dark:bg-brand-950/50 dark:text-brand-200 border border-brand-200/80 dark:border-brand-500/30"
              data-testid="class-detail-location"
            >
              <MapPin :size="18" class="shrink-0 text-brand-600 dark:text-brand-400" />
              <span class="break-words">{{ event.location }}</span>
            </div>
          </div>
          <button class="btn-ghost !px-2 shrink-0" title="关闭" data-testid="class-detail-close" @click="close">
            <X :size="16" />
          </button>
        </header>

        <dl
          class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/50"
        >
          <div v-if="periodText" class="flex gap-1.5">
            <dt class="shrink-0 text-slate-400">节次</dt>
            <dd>{{ periodText }}</dd>
          </div>
          <div v-if="event.week" class="flex gap-1.5">
            <dt class="shrink-0 text-slate-400">周次</dt>
            <dd>第 {{ event.week }} 周</dd>
          </div>
          <div class="flex gap-1.5">
            <dt class="shrink-0 text-slate-400">来源</dt>
            <dd class="min-w-0 truncate">{{ sourceText }}</dd>
          </div>
          <div v-if="event.reminder_minutes !== null && event.reminder_minutes !== undefined" class="flex gap-1.5">
            <dt class="shrink-0 text-slate-400">提醒</dt>
            <dd>{{ reminderText }}</dd>
          </div>
        </dl>

        <p
          v-if="noteText"
          class="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-xs leading-relaxed dark:bg-slate-800/50"
          data-testid="class-detail-note"
        >
          {{ noteText }}
        </p>

        <!-- 附件列表 -->
        <div
          v-if="event.attachments && event.attachments.length"
          class="mt-3 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/50"
          data-testid="class-detail-attachments"
        >
          <div class="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
            <Paperclip :size="13" class="text-brand-600 dark:text-brand-400" />
            <span>附件 ({{ event.attachments.length }})</span>
          </div>
          <div class="space-y-1 pt-1">
            <a
              v-for="att in event.attachments"
              :key="att.id"
              :href="att.url || api.attachmentUrl(att.id)"
              :download="att.local ? att.name : undefined"
              target="_blank"
              class="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 transition-colors hover:border-brand-300 hover:bg-brand-50/50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-brand-500/40"
              :title="att.name"
            >
              <div class="flex min-w-0 items-center gap-1.5">
                <FileText :size="13" class="shrink-0 text-slate-400" />
                <span class="truncate font-medium text-slate-700 dark:text-slate-200">{{ att.name }}</span>
              </div>
            </a>
          </div>
        </div>

        <!-- 附带开始时 DDL 独立点击卡片（仅课程与活动显示；已是 DDL 的条目不重复显示） -->
        <button
          v-if="!event.is_deadline"
          type="button"
          class="mt-3.5 flex w-full items-center justify-between gap-3 rounded-2xl border border-brand-200/90
                 bg-brand-50/70 p-3 text-left transition-all hover:border-brand-400 hover:bg-brand-50
                 dark:border-brand-500/30 dark:bg-brand-950/30 dark:hover:border-brand-400/50"
          data-testid="class-detail-attach-ddl-card"
          @click="attachClassStartDdl"
        >
          <div class="flex items-center gap-2.5">
            <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-700 dark:text-brand-300">
              <Clock :size="16" />
            </div>
            <div>
              <p class="text-xs font-semibold text-slate-800 dark:text-slate-100">
                附带课程开始时 DDL
              </p>
              <p class="text-[11px] text-slate-500 dark:text-slate-400">
                在课程开始时刻（{{ timeRange.split('–')[0] || '上课时' }}）设置截止提醒
              </p>
            </div>
          </div>
          <span class="rounded-lg bg-brand-500 px-2 py-1 text-[10.5px] font-semibold text-white shadow-xs">
            添加
          </span>
        </button>

        <div class="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn-ghost !text-amber-600 hover:!bg-amber-50 dark:!text-amber-400 dark:hover:!bg-amber-950/30 flex items-center gap-1 text-xs"
            @click="toggleStar"
          >
            <Star :size="14" :class="isImportant ? 'fill-current' : ''" />
            <span>{{ isImportant ? '取消重点' : '标为重点' }}</span>
          </button>
          <button
            class="btn-ghost !text-rose-600 dark:!text-rose-400 text-xs"
            :disabled="busy"
            data-testid="class-detail-remove"
            @click="remove"
          >
            {{ removeLabel }}
          </button>

          <div class="ml-auto flex items-center gap-2">
            <!-- 个人 DDL 与自定义日程支持直接在课表详情弹窗中一键划掉完成 -->
            <button
              v-if="editable"
              type="button"
              class="btn !py-2 !px-3 text-xs font-semibold transition-colors"
              :class="
                event.status === 'completed'
                  ? 'border border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
              "
              :disabled="busy"
              data-testid="class-detail-complete"
              @click="completeTask"
            >
              <CheckCircle2 :size="14" />
              <span>{{ event.status === 'completed' ? '恢复未完成' : '划掉完成' }}</span>
            </button>

            <button
              v-if="editable"
              type="button"
              class="btn-primary !py-2 !px-3 text-xs"
              data-testid="class-detail-edit"
              @click="edit"
            >
              <Pencil :size="14" />
              <span>编辑</span>
            </button>
            <p v-else class="text-[11px] text-slate-400" data-testid="class-detail-locked">
              课表同步来的课不可编辑
            </p>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, ref } from 'vue'
import { CheckCircle2, Clock, FileText, MapPin, Paperclip, Pencil, Star, X } from 'lucide-vue-next'
import { api } from '../api'
import { isImportantEvent, notify, openCustomEditor, removeEvent, toggleCompleted, toggleImportantEvent } from '../store'
import { useBackHandler } from '../utils/backNavigation'
import { countdown } from '../utils/datetime'
import { splitNoteMeta } from '../utils/note'

const props = defineProps({
  event: { type: Object, default: null },
})
const emit = defineEmits(['close'])

const busy = ref(false)
const isImportant = computed(() => isImportantEvent(props.event))
const ddlCountdown = computed(() => (props.event?.is_deadline ? countdown(props.event.start_time) : null))

function toggleStar() {
  if (props.event) {
    toggleImportantEvent(props.event)
  }
}

function clock(value) {
  if (!value) return ''
  const text = String(value)
  const hhmm = text.slice(11, 16)
  if (!hhmm) return ''
  return hhmm === '00:00' ? '' : hhmm
}

const dateText = computed(() => {
  const start = props.event?.start_time || ''
  const ymd = start.slice(0, 10)
  if (!ymd) return ''
  const [, mm, dd] = ymd.split('-')
  return `${Number(mm)}月${Number(dd)}日`
})

const timeRange = computed(() => {
  const event = props.event
  if (!event) return ''
  const from = clock(event.start_time)
  const to = clock(event.end_time)
  if (!from) return `${dateText.value} · 全天`
  return to ? `${dateText.value} ${from}–${to}` : `${dateText.value} ${from}`
})

const periodText = computed(() => {
  const spans = props.event?.periods
  if (Array.isArray(spans) && spans.length) {
    const from = spans[0]
    const to = spans.length > 1 ? spans[spans.length - 1] : from
    return from === to ? `第 ${from} 节` : `第 ${from}-${to} 节`
  }
  const raw = props.event?.period_text || props.event?.periods
  return typeof raw === 'string' ? raw : ''
})

const sourceText = computed(() => {
  const source = props.event?.source
  if (source === 'tju_schedule') return '天津大学课表'
  return props.event?.is_deadline ? '个人待办 / DDL' : '个人日程'
})

const reminderText = computed(() => {
  const minutes = Number(props.event?.reminder_minutes)
  if (!Number.isFinite(minutes)) return ''
  if (minutes === 0) return '准时提醒'
  if (minutes < 60) return `提前 ${minutes} 分钟`
  const hours = minutes / 60
  return `提前 ${Number.isInteger(hours) ? hours : hours.toFixed(1)} 小时`
})

const noteText = computed(() => splitNoteMeta(props.event?.description || '').note)
const editable = computed(() => props.event?.source !== 'tju_schedule')

const removeLabel = computed(() => {
  const source = props.event?.source
  if (source === 'tju_schedule') return '移除这次课'
  return '删除'
})

function close() {
  emit('close')
}

useBackHandler(() => Boolean(props.event), close)

function edit() {
  const event = props.event
  close()
  openCustomEditor(event)
}

async function completeTask() {
  const event = props.event
  if (!event) return
  const wasCompleted = event.status === 'completed'
  const title = event.title
  busy.value = true
  try {
    close()
    await toggleCompleted(event)
    notify(wasCompleted ? `已恢复「${title}」为未完成` : `已划掉「${title}」`, 'ok')
  } finally {
    busy.value = false
  }
}

function attachClassStartDdl() {
  const event = props.event
  if (!event) return
  close()
  const draftDdl = {
    title: `[课前] ${event.title}`,
    start_time: event.start_time,
    end_time: null,
    is_deadline: true,
    location: event.location || '',
    description: `课程关联提醒：${event.title}`,
    is_draft: true,
    hide_recurring: true,
  }
  openCustomEditor(draftDdl)
}

async function remove() {
  const event = props.event
  if (!event) return
  busy.value = true
  await removeEvent(event)
  busy.value = false
  close()
}
</script>
