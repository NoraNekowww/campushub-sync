<template>
  <Teleport to="body">
    <div
      v-if="state.customEditor.open"
      class="fixed inset-0 z-50 flex items-center justify-center px-4 bg-slate-950/35 backdrop-blur-md animate-fade-in"
      :style="{
        paddingTop: 'calc(1rem + var(--safe-top, 0px))',
        paddingBottom: 'calc(1rem + var(--safe-bottom, 0px))',
      }"
      @click.self="close"
    >
      <form
        class="max-h-[90vh] w-full max-w-lg space-y-3.5 overflow-y-auto rounded-3xl p-5
               border border-white/70 bg-white/65 dark:border-white/15 dark:bg-slate-900/68
               backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.88),0_24px_60px_-12px_rgba(15,23,42,0.35)] [transform:translateZ(0)]"
        data-testid="custom-event-editor"
        @submit.prevent="submit"
      >
        <header class="flex items-center gap-2">
          <Pencil :size="15" class="text-brand-600 dark:text-brand-400" />
          <h2 class="text-base font-semibold text-slate-800 dark:text-slate-100">{{ editorTitle }}</h2>
          <span
            v-if="editingRecurrence"
            class="rounded-md bg-indigo-50/80 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
          >
            第 {{ editingRecurrence.index }} / {{ editingRecurrence.total }} 次
          </span>
          <button type="button" class="btn-ghost ml-auto !px-2" @click="close"><X :size="15" /></button>
        </header>

        <!-- 自定义日程类型二选一：待办/DDL（带倒计时，划掉完成） vs 课程/活动（有起止时长，上完自动隐退） -->
        <div v-if="isCustom || !isEdit" class="grid grid-cols-2 gap-2 p-1 bg-slate-100/60 dark:bg-slate-800/40 rounded-2xl text-xs backdrop-blur-sm border border-slate-200/50 dark:border-slate-700/40">
          <button
            type="button"
            class="flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl transition-all"
            :class="form.kind === 'deadline'
              ? 'bg-white/90 dark:bg-slate-800/90 shadow-sm text-brand-600 dark:text-brand-400 font-semibold border border-brand-200/80 dark:border-brand-600/50 backdrop-blur-md'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'"
            @click="setKind('deadline')"
          >
            <div class="flex items-center gap-1.5 font-medium">
              <Clock :size="13" />
              <span>待办 / DDL</span>
            </div>
            <span class="text-[10px] font-normal opacity-75">带倒计时，划掉完成</span>
          </button>
          <button
            type="button"
            class="flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl transition-all"
            :class="form.kind === 'class'
              ? 'bg-white/90 dark:bg-slate-800/90 shadow-sm text-brand-600 dark:text-brand-400 font-semibold border border-brand-200/80 dark:border-brand-600/50 backdrop-blur-md'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'"
            @click="setKind('class')"
          >
            <div class="flex items-center gap-1.5 font-medium">
              <GraduationCap :size="13" />
              <span>课程 / 活动日程</span>
            </div>
            <span class="text-[10px] font-normal opacity-75">定时段任务，可划掉</span>
          </button>
        </div>

        <label class="block space-y-1 text-xs">
          <span class="text-slate-500 dark:text-slate-400">标题</span>
          <input
            ref="titleInput"
            v-model="form.title"
            class="input"
            required
            maxlength="500"
            :placeholder="titlePlaceholder"
            data-testid="custom-title"
            @paste="onTitlePaste"
            @input="onTitleInput"
          />
        </label>

        <!-- 粘贴/输入长文本后出现的自动识别入口（仅活动日程；待办 DDL 用不着） -->
        <div
          v-if="form.kind === 'class' && !detectedFrom && titleLength > DETECT_MIN_LEN"
          class="flex items-center gap-2 rounded-2xl border border-brand-200/70 bg-brand-50/60 px-2.5 py-2 dark:border-brand-600/40 dark:bg-brand-950/30"
          data-testid="auto-detect-bar"
        >
          <Sparkles :size="14" class="shrink-0 text-brand-600 dark:text-brand-400" />
          <span class="min-w-0 flex-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
            检测到 {{ titleLength }} 字长文本，可自动拆分标题、日期、时间与地点
          </span>
          <button
            type="button"
            class="btn-primary shrink-0 !px-2.5 !py-1 text-[11px]"
            data-testid="auto-detect-apply"
            @click="applyDetect"
          >
            自动识别
          </button>
        </div>

        <!-- 识别结果预览，允许用户在保存前确认 -->
        <p
          v-if="detectHint"
          class="rounded-xl bg-emerald-50/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"
          data-testid="auto-detect-hint"
        >
          {{ detectHint }}
        </p>

        <!-- 待办 DDL：截止日期 + 截止时间并排成一行 -->
        <div v-if="form.kind === 'deadline'" class="space-y-2">
          <div v-if="!form.undated" class="grid grid-cols-2 gap-2">
            <label class="block space-y-1 text-xs">
              <span class="text-slate-500 dark:text-slate-400">截止日期</span>
              <input v-model="form.date" type="date" class="input" required data-testid="custom-date" />
            </label>
            <div class="block space-y-1 text-xs" data-testid="custom-deadline-time">
              <div class="flex items-center justify-between gap-1">
                <span class="text-slate-500 dark:text-slate-400">截止时间</span>
                <span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">24h · {{ startPeriodHint }}</span>
              </div>
              <div class="flex items-center gap-1">
                <select
                  v-model="startHour"
                  aria-label="截止小时（24小时制）"
                  data-testid="custom-start-hour"
                  class="input min-w-0 flex-1 !px-2 text-center font-mono"
                >
                  <option v-for="h in HOUR_OPTIONS" :key="h" :value="h">{{ h }} 时</option>
                </select>
                <span class="font-mono text-slate-400">:</span>
                <select
                  v-model="startMinute"
                  aria-label="截止分钟"
                  data-testid="custom-start-minute"
                  class="input min-w-0 flex-1 !px-2 text-center font-mono"
                >
                  <option v-for="m in MINUTE_OPTIONS" :key="m" :value="m">{{ m }}</option>
                </select>
              </div>
            </div>
          </div>

        </div>

        <div v-else class="grid grid-cols-2 gap-2">
          <label class="block space-y-1 text-xs">
            <span class="text-slate-500 dark:text-slate-400">活动日期</span>
            <input v-model="form.date" type="date" class="input" required data-testid="custom-date" />
          </label>
          <label class="block space-y-1 text-xs">
            <span class="text-slate-500 dark:text-slate-400">地点（可空）</span>
            <input v-model="form.location" class="input" maxlength="80" placeholder="45楼B203" />
          </label>
        </div>

        <!-- 课程/时间段活动模式下：开始时间与活动时长并排（待办 DDL 已在上面并排完，不重复出现） -->
        <div v-if="form.kind !== 'deadline'" class="grid grid-cols-2 gap-2">
          <div class="block space-y-1 text-xs" data-testid="custom-activity-time">
            <div class="flex items-center justify-between gap-1">
              <span class="text-slate-500 dark:text-slate-400">开始时间</span>
              <span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">24h · {{ startPeriodHint }}</span>
            </div>
            <div class="flex items-center gap-1">
              <select
                v-model="startHour"
                aria-label="开始小时（24小时制）"
                data-testid="custom-start-hour"
                class="input min-w-0 flex-1 !px-2 text-center font-mono"
              >
                <option v-for="h in HOUR_OPTIONS" :key="h" :value="h">{{ h }} 时</option>
              </select>
              <span class="font-mono text-slate-400">:</span>
              <select
                v-model="startMinute"
                aria-label="开始分钟"
                data-testid="custom-start-minute"
                class="input min-w-0 flex-1 !px-2 text-center font-mono"
              >
                <option v-for="m in MINUTE_OPTIONS" :key="m" :value="m">{{ m }}</option>
              </select>
            </div>
          </div>
          <label class="block space-y-1 text-xs">
            <span class="text-slate-500 dark:text-slate-400">活动时长</span>
            <select
              v-model.number="form.duration"
              class="input"
              data-testid="custom-duration"
            >
              <option :value="0.5">0.5 小时（30分钟）</option>
              <option :value="1">1 小时</option>
              <option :value="1.5">1.5 小时（标准大课）</option>
              <option :value="2">2 小时</option>
              <option :value="2.5">2.5 小时</option>
              <option :value="3">3 小时</option>
              <option :value="4">4 小时（半天活动）</option>
              <option :value="6">6 小时</option>
              <option :value="8">8 小时（整天活动）</option>
            </select>
          </label>
        </div>

        <!-- 重复日程：只有「课程 / 活动日程」才有，待办 DDL 不提供 -->
        <div
          v-if="!isEdit && form.kind === 'class' && form.recurring && !hideRecurring"
          class="space-y-2 rounded-2xl border border-white/60 bg-white/50 p-3 text-xs dark:border-white/10 dark:bg-slate-800/40 backdrop-blur-sm animate-fade-in"
          data-testid="recurring-panel"
        >
          <label class="flex cursor-pointer items-center gap-2 font-medium">
            <input
              v-model="form.recurring"
              type="checkbox"
              data-testid="custom-recurring-toggle"
              class="accent-brand-600"
            />
            <span>开启重复日程（按周期自动生成）</span>
          </label>
          <div class="space-y-2 pt-0.5">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-slate-500 dark:text-slate-400">每</span>
              <input
                v-model.number="form.repeatInterval"
                type="number"
                min="1"
                max="99"
                class="input w-16 !py-1 text-center"
                data-testid="custom-repeat-interval"
              />
              <select v-model="form.repeatUnit" class="input w-20 !py-1" data-testid="custom-repeat-unit">
                <option value="day">天</option>
                <option value="week">周</option>
                <option value="month">月</option>
              </select>
              <span class="text-slate-500 dark:text-slate-400">重复一次</span>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
              <span>共重复</span>
              <input
                v-model.number="form.repeatCount"
                type="number"
                min="2"
                max="30"
                class="input w-16 !py-1 text-center text-slate-900 dark:text-slate-100"
                data-testid="custom-repeat-count"
              />
              <span>次（包含本次共 {{ form.repeatCount }} 个日程）</span>
            </div>
          </div>
        </div>

        <!-- 活动日程未勾选重复时展示开启开关（待办 DDL 不展示） -->
        <div
          v-else-if="!isEdit && form.kind === 'class' && !form.recurring"
          class="rounded-2xl border border-white/60 bg-white/50 p-2.5 text-xs dark:border-white/10 dark:bg-slate-800/40 backdrop-blur-sm"
        >
          <label class="flex cursor-pointer items-center gap-2 font-medium">
            <input
              v-model="form.recurring"
              type="checkbox"
              data-testid="custom-recurring-toggle"
              class="accent-brand-600"
            />
            <span>开启重复日程（按周期自动生成）</span>
          </label>
        </div>

        <label class="block space-y-1 text-xs">
          <span class="text-slate-500 dark:text-slate-400">备注（可空）</span>
          <textarea v-model="form.description" class="input h-16 resize-none" maxlength="500" />
        </label>

        <!-- 附加文件：在线走服务器，离线模式存本机 -->
        <div class="space-y-2 rounded-2xl border border-white/60 bg-white/50 p-3 text-xs dark:border-white/10 dark:bg-slate-800/40 backdrop-blur-sm">
          <div class="flex items-center justify-between">
            <span class="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
              <Paperclip :size="13" class="text-brand-600 dark:text-brand-400" />
              <span>附加文件{{ state.offlineMode ? '（存本机）' : '' }}</span>
            </span>
            <label class="btn-ghost !py-0.5 !px-2 cursor-pointer text-[11px] text-brand-600 hover:text-brand-700 dark:text-brand-400">
              <Upload :size="12" />
              <span>{{ uploadingFile ? '上传中…' : '上传附件' }}</span>
              <input
                type="file"
                class="sr-only"
                :disabled="uploadingFile"
                multiple
                @change="handleAttachmentUpload"
              />
            </label>
          </div>

          <!-- 已上传附件列表 -->
          <div v-if="form.attachments && form.attachments.length" class="space-y-1.5 pt-1">
            <div
              v-for="(att, idx) in form.attachments"
              :key="att.id || idx"
              class="flex items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/70 px-2.5 py-1.5 dark:border-white/10 dark:bg-slate-900/60 backdrop-blur-xs"
            >
              <div class="flex min-w-0 items-center gap-1.5">
                <FileText :size="13" class="shrink-0 text-slate-400" />
                <span class="truncate font-medium text-slate-700 dark:text-slate-200" :title="att.name">{{ att.name }}</span>
              </div>
              <button
                type="button"
                class="shrink-0 text-slate-400 hover:text-rose-500"
                title="移除附件"
                @click="removeAttachment(idx)"
              >
                <X :size="13" />
              </button>
            </div>
          </div>
        </div>

        <!-- 批量修改应用范围切换（当编辑对象为批量生成的重复任务时展示） -->
        <div
          v-if="isEdit && editingRecurrence"
          data-testid="batch-scope-selector"
          class="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/60 p-2.5 text-xs dark:border-indigo-900/40 dark:bg-indigo-950/20"
        >
          <div class="flex items-center gap-1.5 font-semibold text-indigo-700 dark:text-indigo-300">
            <RotateCcw :size="13" />
            <span>此任务属于重复系列，请选择修改/删除范围：</span>
          </div>
          <div class="grid grid-cols-3 gap-1.5 text-center text-[11px]">
            <button
              type="button"
              data-testid="scope-single"
              class="rounded-lg border px-2 py-1.5 transition-colors"
              :class="
                form.applyScope === 'single'
                  ? 'border-indigo-600 bg-indigo-600 font-semibold text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              "
              @click="form.applyScope = 'single'"
            >
              仅当前日程
            </button>
            <button
              type="button"
              data-testid="scope-future"
              class="rounded-lg border px-2 py-1.5 transition-colors"
              :class="
                form.applyScope === 'future'
                  ? 'border-indigo-600 bg-indigo-600 font-semibold text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              "
              @click="form.applyScope = 'future'"
            >
              此项及后续
            </button>
            <button
              type="button"
              data-testid="scope-all"
              class="rounded-lg border px-2 py-1.5 transition-colors"
              :class="
                form.applyScope === 'all'
                  ? 'border-indigo-600 bg-indigo-600 font-semibold text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              "
              @click="form.applyScope = 'all'"
            >
              全部重复项
            </button>
          </div>
          <p class="text-[10px] text-indigo-600/90 dark:text-indigo-300/80">
            {{
              form.applyScope === 'single'
                ? '只改动这一天，其他周期的任务保持不变'
                : form.applyScope === 'future'
                ? `将同步修改当前（第 ${editingRecurrence.index} 次）及后续所有重复日程`
                : `将对该系列全部 ${editingRecurrence.total} 次重复日程同步修改`
            }}
          </p>
        </div>

        <p v-if="error" class="text-xs text-rose-600 dark:text-rose-400">{{ error }}</p>

        <div class="flex items-center gap-2 pt-1">
          <button v-if="isEdit" type="button" class="btn-ghost !text-rose-600 dark:!text-rose-400" :disabled="busy" @click="remove">
            {{ removeLabel }}
          </button>
          <button type="submit" class="btn-primary ml-auto" :disabled="busy || !form.title.trim()" data-testid="custom-save">
            {{ busy ? '保存中…' : isEdit ? '保存' : '添加' }}
          </button>
        </div>
        <p v-if="source === 'tju_schedule'" class="text-[11px] leading-relaxed text-slate-400">
          改的是这一周的这节课（还可以顺手写备注，比如带什么书）；改过的字段不会被下次课表同步覆盖。
        </p>
      </form>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { Clock, FileText, GraduationCap, Paperclip, Pencil, RotateCcw, Sparkles, Upload, X } from 'lucide-vue-next'
import { api } from '../api'
import { closeCustomEditor, removeCustomEvent, saveCustomEvent, state } from '../store'
import { useBackHandler } from '../utils/backNavigation'
import { dayKey, timeLabel, toDate, todayKey } from '../utils/datetime'
import { parseScheduleText } from '../utils/parseScheduleText'

const busy = ref(false)
useBackHandler(() => state.customEditor.open, closeCustomEditor)
const uploadingFile = ref(false)
const error = ref('')
/* 粘贴自动识别：长文本（>10 字）时露出「自动识别」按钮 */
const titleInput = ref(null)
const detectHint = ref('')
/* 超过这个字数就认为「这是一整段话」，露出识别入口 */
const DETECT_MIN_LEN = 10

/* 标题长度直接由输入内容算 —— 不依赖 paste 事件（安卓 WebView / 剪贴板菜单粘贴时
   paste 事件可能不触发，之前那版就是因此按钮一直不出现） */
const titleLength = computed(() => String(form.title || '').trim().length)
const titlePlaceholder = computed(() =>
  form.kind === 'deadline'
    ? '例如：交大作业 / 实验报告'
    : '例如：临时加课 / 组会（可粘贴一整段话，自动识别时间与地点）',
)

const form = reactive({
  title: '',
  date: '',
  // 默认日程 DDL 在 21:00
  start: '21:00',
  /* kind: 'deadline'（带倒计时待办） | 'class'（活动日程，上完自动隐退） */
  kind: 'deadline',
  /* 无截止时间待办：不收进 DDL 列表 / 课表，只进「可办」 */
  undated: false,
  /* 结束时间由「时长」推算：0h = 无结束时间 */
  duration: 0,
  allDay: false,
  location: '',
  description: '',
  /* 云端附件列表：[{ id, name, size, mime, url, created_at }]，每个 <= 100MB */
  attachments: [],
  /* 重复任务支持：每几天/周/月重复一次，共生成几次 */
  recurring: false,
  repeatInterval: 1,
  repeatUnit: 'week',
  repeatCount: 5,
  /* 批量修改/删除范围：single (仅当前) | future (当前及后续) | all (全系列) */
  applyScope: 'single',
})

function setKind(k) {
  form.kind = k
  if (k === 'deadline') {
    form.duration = 0
    // 保留用户已填写的时刻；仅当时刻为空时兜底默认 21:00
    if (!form.start) form.start = '21:00'
    // 待办 DDL 没有固定地点，也不提供重复
    form.location = ''
    form.recurring = false
  } else {
    form.undated = false
    form.allDay = false
    // 从 DDL 切换到日程页时迁移已选开始时间（仅为空时兜底 09:00）
    if (!form.start) form.start = '09:00'
    if (!form.duration || form.duration <= 0) form.duration = 1.5
  }
}

const editing = computed(() => state.customEditor.event)
const isDraft = computed(() => Boolean(editing.value?.is_draft))
const isEdit = computed(() => Boolean(editing.value) && !isDraft.value)
const hideRecurring = computed(() => Boolean(editing.value?.hide_recurring))
const editingRecurrence = computed(() => editing.value?.recurrence)
// 来源决定这个弹窗的语气：自定义日程可以整个删掉；课表是外部来源
const source = computed(() => editing.value?.source || 'custom')
const isCustom = computed(() => source.value === 'custom')
const editorTitle = computed(() => {
  if (!isEdit.value) return '新建日程'
  if (source.value === 'tju_schedule') return '编辑这节课'
  if (editing.value?.is_deadline) return '编辑这条待办'
  return '编辑日程'
})
const removeLabel = computed(() => {
  if (isCustom.value) return '删除'
  return source.value === 'tju_schedule' ? '移除这次课' : '从日历里移除'
})
/* 下拉里能选的档位；反推时长时也往这些档位上靠，免得算出个 1.4999 选不中 */
const DURATION_OPTIONS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 6, 8]
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

function normalizeHhmm(value, fallback = '09:00') {
  const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})/)
  if (!m) return fallback
  const h = Math.min(23, Math.max(0, Number(m[1])))
  const min = Math.min(59, Math.max(0, Number(m[2])))
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

const startHour = computed({
  get() {
    return normalizeHhmm(form.start, form.kind === 'deadline' ? '21:00' : '09:00').slice(0, 2)
  },
  set(hh) {
    form.start = `${String(hh).padStart(2, '0')}:${startMinute.value}`
  },
})

const startMinute = computed({
  get() {
    return normalizeHhmm(form.start, form.kind === 'deadline' ? '21:00' : '09:00').slice(3, 5)
  },
  set(mm) {
    form.start = `${startHour.value}:${String(mm).padStart(2, '0')}`
  },
})

const startPeriodHint = computed(() => {
  const h = Number(startHour.value)
  if (h < 6) return '凌晨'
  if (h < 12) return '上午'
  if (h < 14) return '中午'
  if (h < 18) return '下午'
  return '晚上'
})

/** 从「开始 / 结束」两个时间串算时长（小时），坏数据给 0。 */
function durationOf(start, end) {
  const startDate = toDate(start)
  const endDate = toDate(end)
  if (!startDate || !endDate) return 0
  const hours = (endDate.getTime() - startDate.getTime()) / 3600000
  if (!Number.isFinite(hours) || hours <= 0) return 0
  return DURATION_OPTIONS.reduce(
    (best, option) => (Math.abs(option - hours) < Math.abs(best - hours) ? option : best),
    0,
  )
}

/** `${date}T${hhmm}` 往后推 hours 小时，返回同格式串（跨天照算，不依赖设备时区/夏令时）。 */
function addHours(date, hhmm, hours) {
  const [year, month, day] = String(date || '').split('-').map(Number)
  const [hour, minute] = String(hhmm || '').split(':').map(Number)
  if (!year || !month || !day) return null
  const pad = (value) => String(value).padStart(2, '0')
  const baseUtc = Date.UTC(year, month - 1, day, Number.isFinite(hour) ? hour : 0, Number.isFinite(minute) ? minute : 0, 0)
  const later = new Date(baseUtc + Math.round(hours * 3600000))
  return `${later.getUTCFullYear()}-${pad(later.getUTCMonth() + 1)}-${pad(later.getUTCDate())}T${pad(
    later.getUTCHours(),
  )}:${pad(later.getUTCMinutes())}:00+08:00`
}

function formatFileSize(size) {
  if (!size) return '0 B'
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

/* 离线模式附件存本机：localStorage 里是文本，base64 会涨 1/3，所以限 2MB/个、合计 4MB */
const LOCAL_ATTACH_MAX = 2 * 1024 * 1024
const LOCAL_ATTACH_TOTAL = 4 * 1024 * 1024

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.readAsDataURL(file)
  })
}

async function uploadLocally(file) {
  const used = (form.attachments || []).reduce((sum, att) => sum + Number(att.size || 0), 0)
  if (file.size > LOCAL_ATTACH_MAX) {
    throw new Error(`「${file.name}」超过 2MB，离线模式附件存在本机，装不下这么大的文件`)
  }
  if (used + file.size > LOCAL_ATTACH_TOTAL) {
    throw new Error('离线模式附件总大小限 4MB，删掉几个大文件再传')
  }
  const url = await readFileAsDataUrl(file)
  return {
    id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name: file.name,
    size: file.size,
    mime: file.type || 'application/octet-stream',
    url,
    local: true,
    created_at: new Date().toISOString(),
  }
}

async function handleAttachmentUpload(e) {
  const files = Array.from(e.target?.files || [])
  if (!files.length) return
  uploadingFile.value = true
  error.value = ''
  try {
    for (const file of files) {
      if (!state.offlineMode && file.size > 100 * 1024 * 1024) {
        error.value = `文件「${file.name}」超出限制，单个文件最大支持 100MB`
        continue
      }
      if (state.offlineMode) {
        form.attachments.push(await uploadLocally(file))
        continue
      }
      const att = await api.uploadAttachment(file)
      if (att && att.id) {
        form.attachments.push(att)
      }
    }
  } catch (err) {
    error.value = err.message || '上传附件失败，请重试'
  } finally {
    uploadingFile.value = false
    if (e.target) e.target.value = ''
  }
}

function removeAttachment(idx) {
  form.attachments.splice(idx, 1)
}

/* ------ 粘贴自动识别 ------ */

/**
 * 粘贴本身不做任何拦截 —— 让浏览器照常把文本写进输入框。
 * 识别入口由 `titleLength`（输入框实际内容长度）驱动，无论用户是 Ctrl+V、
 * 长按粘贴还是用剪贴板菜单，只要文本进了框，按钮就会出现。
 */
function onTitlePaste() {
  detectHint.value = ''
}

/* 文本改动后清掉上一轮的识别提示，免得跟当前内容对不上 */
function onTitleInput() {
  if (detectHint.value) detectHint.value = ''
}

/**
 * 一键识别并回填。识别过一次就记下「已识别到哪份原文」，
 * 之后 submit 不再重复识别，避免保存前把用户手动微调过的字段又冲掉。
 */
const detectedFrom = ref('')

async function applyDetect() {
  const raw = String(form.title || '').trim()
  if (!raw) return
  const r = parseScheduleText(raw)

  form.title = r.title
  form.date = r.date || form.date
  form.kind = r.kind
  form.start = r.start || form.start
  form.duration = r.kind === 'class' ? (r.duration || 1.5) : 0
  // 待办 DDL 没有固定地点，只有活动日程才回填地点
  if (r.kind === 'class' && r.location) form.location = r.location
  // 完整原文留在备注里，识别漏掉的信息也不会丢
  if (r.description) form.description = r.description
  detectedFrom.value = raw

  const bits = [
    r.kind === 'deadline' ? '待办 / DDL' : '活动日程',
    form.date,
    r.end ? `${r.start} – ${r.end}` : form.start,
  ]
  if (r.kind === 'class' && r.location) bits.push(`地点 ${r.location}`)
  detectHint.value = `已识别：${bits.join(' · ')}（原文存进备注，可在此基础上微调）`
  await nextTick()
  // 不再自动 blur：失焦会让键盘收起、页面跳动，用户以为没生效
  const el = titleInput.value
  if (el && typeof el.setSelectionRange === 'function') {
    el.setSelectionRange(el.value.length, el.value.length)
  }
}

watch(
  () => [state.customEditor.open, state.customEditor.event],
  async () => {
    if (!state.customEditor.open) return
    error.value = ''
    const event = state.customEditor.event
    const parsedDay = event?.start_time ? dayKey(event.start_time) : ''
    const parsedClock = event?.start_time ? timeLabel(event.start_time) : ''
    const isDdl = event ? Boolean(event.is_deadline) : true
    form.kind = isDdl ? 'deadline' : 'class'
    form.title = event?.title || ''
    form.date = parsedDay || todayKey()
    form.start = parsedClock || (form.kind === 'deadline' ? '21:00' : '09:00')
    // 结束时间由「时长」反推：活动型日程默认 1.5h
    const calculatedDuration = durationOf(event?.start_time, event?.end_time)
    form.duration = calculatedDuration > 0 ? calculatedDuration : (form.kind === 'class' ? 1.5 : 0)
    form.allDay = false
    form.location = event?.location || ''
    form.description = event?.description || ''
    form.attachments = Array.isArray(event?.attachments) ? [...event.attachments] : []
    form.recurring = false
    form.repeatInterval = 1
    form.repeatUnit = 'week'
    form.repeatCount = 5
    form.applyScope = 'single'
    // 无截止时间待办：编辑时保留原样，不能因为一次编辑就丢进 DDL 列表
    form.undated = Boolean(event?.is_undated)
    detectHint.value = ''
    detectedFrom.value = ''
  },
  { immediate: true },
)

function close() {
  closeCustomEditor()
}

async function submit() {
  error.value = ''
  const isDdl = form.kind === 'deadline' || form.allDay
  const isUndated = form.kind === 'deadline' && form.undated
  const normalizedDate = String(form.date || '').trim() || todayKey()
  const rawStart = String(form.allDay ? '00:00' : (form.start || (isDdl ? '21:00' : '09:00'))).trim()
  const timeMatch = rawStart.match(/^(\d{1,2}):(\d{2})/)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate) || !timeMatch) {
    error.value = '请填写有效的日期和开始时间'
    return
  }
  const normalizedStart = `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`
  const startTime = `${normalizedDate}T${normalizedStart}:00+08:00`
  // 时长换算成结束时刻；活动型日程自动算结束时间，上完自动隐退
  const durationHours = !isDdl ? (Number(form.duration) > 0 ? Number(form.duration) : 1.5) : 0
  const endTime = !isDdl && durationHours > 0 ? addHours(normalizedDate, normalizedStart, durationHours) : null

  const payload = {
    title: form.title.trim(),
    // 无截止待办只需要一个「落库时刻」占位；编辑时沿用原来的，别把顺序刷到最前
    start_time: startTime,
    // end_time 传 null 表示「不改」，所以想清空结束时间得靠 clear_end_time
    end_time: endTime,
    clear_end_time: !endTime,
    duration_hours: isDdl ? 0 : durationHours,
    // 空串 = 清空（null 会被后端当成「这一项不动」，地点和备注就删不掉了）
    // 待办 DDL 没有地点：一律发空串，顺带清掉历史遗留的地点
    location: isDdl ? '' : form.location.trim(),
    description: form.description.trim(),
    attachments: form.attachments,
    is_undated: isUndated,
  }
  // 把已归档/已完成的日程重新改到未来时段时，恢复为未完成，避免继续滞留历史归档
  if (isEdit.value && editing.value?.status === 'completed' && !isUndated) {
    const targetDate = toDate(endTime || startTime)
    if (targetDate && targetDate.getTime() > Date.now()) {
      payload.status = 'pending'
    }
  }
  if (!isEdit.value && form.recurring) {
    payload.repeat_frequency = form.repeatUnit
    payload.repeat_interval = form.repeatInterval || 1
    payload.repeat_count = Math.max(1, Math.min(60, form.repeatCount || 1))
  }
  if (isEdit.value && editingRecurrence.value) {
    payload.apply_scope = form.applyScope || 'single'
  }
  // 只有自定义日程有「全天 / 当截止日期用」这个概念；外部来源发过去也会被忽略
  if (isCustom.value || !isEdit.value) payload.is_deadline = isDdl

  busy.value = true
  try {
    const saved = await saveCustomEvent(payload)
    if (!saved) error.value = '没保存成功，请检查网络后重试'
  } catch (err) {
    error.value = err?.message || '没保存成功，请检查网络后重试'
  } finally {
    busy.value = false
  }
}

async function remove() {
  if (!editing.value) return
  busy.value = true
  try {
    const removed = await removeCustomEvent(editing.value.id, {
      apply_scope: form.applyScope || 'single',
    })
    if (!removed) error.value = '删除失败，看一眼上面的提示'
  } finally {
    busy.value = false
  }
}
</script>
