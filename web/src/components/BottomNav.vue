<template>
  <nav
    data-testid="bottom-nav"
    class="pointer-events-none fixed inset-x-0 bottom-0 z-30"
    :style="{
      paddingBottom: 'var(--safe-bottom, 0px)',
      paddingLeft: 'var(--safe-left, 0px)',
      paddingRight: 'var(--safe-right, 0px)',
    }"
  >
    <div class="glass-dock pointer-events-auto flex items-center rounded-full p-1">
      <button
        v-for="tab in tabs"
        :key="tab.value"
        data-testid="nav-tab"
        :data-tab="tab.value"
        :aria-current="state.view === tab.value ? 'page' : 'false'"
        :title="tab.label"
        class="flex h-11 flex-1 items-center justify-center gap-1 rounded-full text-xs font-semibold transition-colors"
        :class="
          state.view === tab.value
            ? 'bg-white/60 text-brand-700 shadow-sm dark:bg-white/20 dark:text-white'
            : 'text-slate-800 dark:text-slate-100'
        "
        @click="state.view = tab.value"
      >
        <component :is="tab.icon" :size="19" :stroke-width="state.view === tab.value ? 2.3 : 1.8" />
        {{ tab.label }}
      </button>
    </div>
  </nav>
</template>

<script setup>
import { CalendarRange, LayoutGrid, ListTodo } from 'lucide-vue-next'
import { state } from '../store'

const tabs = [
  { value: 'agenda', label: '日程', icon: CalendarRange },
  { value: 'week', label: '课表', icon: LayoutGrid },
  { value: 'todo', label: '可办', icon: ListTodo },
]
</script>
