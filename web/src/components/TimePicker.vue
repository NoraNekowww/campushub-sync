<template>
  <div class="min-w-0 space-y-1 text-xs">
    <div class="flex justify-between text-slate-600 dark:text-slate-300">
      <span>{{ label }}</span>
      <span class="text-[11px]">{{ period(modelValue) }}</span>
    </div>
    <button
      type="button"
      class="input flex items-center justify-between gap-1 font-semibold tabular-nums"
      data-testid="time-open"
      :aria-label="label + ' ' + modelValue + '，24小时制'"
      aria-haspopup="dialog"
      @click="open"
    >
      {{ modelValue }}
      <Clock :size="16" class="text-brand-600 dark:text-brand-300" />
    </button>

    <Teleport to="body">
      <dialog
        ref="panel"
        class="m-auto max-w-none w-[min(24rem,94vw)] overflow-y-auto overscroll-contain rounded-3xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45 dark:bg-slate-900 dark:text-slate-50"
        :aria-label="label"
        data-testid="time-panel"
        @cancel.prevent="cancel"
        @click.self="cancel"
      >
        <div class="space-y-3 p-4">
          <header class="flex items-center justify-between">
            <h3 autofocus tabindex="-1" class="text-base font-semibold">{{ label }}</h3>
            <span class="text-xs text-slate-500 dark:text-slate-400">24 小时制</span>
          </header>
          <div class="flex items-center gap-3">
            <input
              v-model="draft"
              inputmode="numeric"
              enterkeyhint="done"
              autocomplete="off"
              aria-label="直接输入时间"
              :aria-invalid="!normalized"
              class="input w-32 text-center text-3xl font-semibold tabular-nums tracking-wide"
              data-testid="time-input"
              placeholder="00:00"
              @focus="$event.target.select()"
              @keydown.enter.prevent="confirm"
              @blur="format"
            />
            <div class="text-xs leading-5 text-slate-600 dark:text-slate-300" aria-live="polite">
              <template v-if="normalized">
                <div class="font-semibold">{{ period(normalized) }}</div>
                点时间可输入 1430
              </template>
              <span v-else class="text-rose-600 dark:text-rose-300">请输入 00:00 至 23:59</span>
            </div>
          </div>
          <section v-for="(choices, part) in [hours, minutes]" :key="part">
            <div class="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
              {{ part === 0 ? '小时' : '分钟' }}
            </div>
            <div class="grid grid-cols-6 gap-1" role="group" :aria-label="part === 0 ? '小时' : '分钟'">
              <button
                v-for="choice in choices"
                :key="choice"
                type="button"
                class="h-11 rounded-xl bg-slate-100 text-sm font-medium tabular-nums active:scale-95 dark:bg-slate-800"
                :data-hour="part === 0 ? choice : undefined"
                :data-minute="part === 1 ? choice : undefined"
                :aria-pressed="normalized.split(':')[part] === choice"
                @click="choose(part, choice)"
              >{{ choice }}</button>
            </div>
          </section>
          <footer class="flex items-center gap-2 pt-1">
            <button type="button" class="btn-ghost h-11" @click="draft = '23:59'">23:59</button>
            <button type="button" class="btn ml-auto h-11" @click="cancel">取消</button>
            <button type="button" class="btn-primary h-11 px-6" data-testid="time-confirm" :disabled="!normalized" @click="confirm">确定</button>
          </footer>
        </div>
      </dialog>
    </Teleport>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { Clock } from 'lucide-vue-next'
import { useBackHandler } from '../utils/backNavigation'

const props = defineProps({ modelValue: String, label: String })
const emit = defineEmits(['update:modelValue'])
const panel = ref(null)
const visible = ref(false)
const draft = ref('')
const pad = n => String(n).padStart(2, '0')
const hours = Array.from({ length: 24 }, (_, i) => pad(i))
const minutes = Array.from({ length: 12 }, (_, i) => pad(i * 5))

const normalized = computed(() => {
  const match = draft.value.trim().match(/^(\d{1,2})[:：]?([0-5]\d)$/)
  return match && Number(match[1]) < 24 ? pad(match[1]) + ':' + match[2] : ''
})

function period(time) {
  const h = Number(time.split(':')[0])
  if (h < 6) return '凌晨'
  if (h < 12) return '上午'
  if (h < 14) return '中午'
  if (h < 18) return '下午'
  return '晚上'
}

function open() {
  draft.value = props.modelValue
  visible.value = true
  // Keep the soft keyboard closed until the user explicitly taps the time.
  panel.value.showModal()
}

function format() {
  if (normalized.value) draft.value = normalized.value
}

function choose(part, choice) {
  const parts = (normalized.value || props.modelValue).split(':')
  parts[part] = choice
  draft.value = parts.join(':')
}

function cancel() {
  visible.value = false
  panel.value.close()
}

function confirm() {
  if (!normalized.value) return
  emit('update:modelValue', normalized.value)
  cancel()
}

useBackHandler(visible, cancel)
</script>

<style scoped>
dialog {
  max-height: calc(100% - var(--safe-top) - var(--safe-bottom) - 1rem);
}
button[aria-pressed="true"] {
  background: rgb(var(--brand-600));
  color: white;
  font-weight: 700;
}
</style>
