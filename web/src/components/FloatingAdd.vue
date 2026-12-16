<template>
  <button
    class="fab-safe-pos fixed z-40 flex h-14 w-14 items-center justify-center rounded-full
           bg-brand-600 text-white transition
           hover:bg-brand-700 active:scale-95"
    :title="isTodoView ? '新建可办事项' : '新建日程'"
    :aria-label="isTodoView ? '新建可办事项' : '新建日程'"
    :data-testid="isTodoView ? 'fab-new-todo' : 'fab-new-event'"
    @click="onClick"
  >
    <Plus :size="24" />
  </button>
</template>

<script setup>
import { computed } from 'vue'
import { Plus } from 'lucide-vue-next'
import { openCustomEditor, openTodoQuickAdd, state } from '../store'

const isTodoView = computed(() => state.view === 'todo' || state.view === 'history')

function onClick() {
  if (isTodoView.value) openTodoQuickAdd()
  else openCustomEditor()
}
</script>
