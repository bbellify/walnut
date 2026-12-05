<template>
  <div class="fade main">
    <DashboardSection :name="'Summary'" :data="summary" :url="SUMMARY" />
    <DashboardSection :name="'Price'" :data="price" :url="PRICE" />
    <DashboardSection :name="'System Status'" :data="systemStatus" :url="STATUS" />
    <DashboardSection :name="'Fees'" :data="fees" :url="FEES" />
    <DashboardSection :name="'Mining'" :data="mining" :url="MINING" />
    <DashboardSection :name="'Mempool'" :data="mempool" :url="MEMPOOL" />
    <DashboardSection :name="'Difficulty'" :data="difficulty" :url="DIFFICULTY" />
    <DashboardSection :name="'Next Block'" :data="nextBlock" :url="NEXTBLOCK" />
    <DashboardSection :name="'Latest Blocks'" :tableData="latestBlocks" :url="LATESTBLOCKS" />
  </div>
</template>

<script lang="ts">
import { defineComponent, onMounted, onUnmounted, computed, ref, type Ref } from "vue"
import {
  state,
  type DashboardDifficulty,
  type DashboardFees,
  type DashboardMempool,
  type DashboardMining,
  type DashboardNextBlock,
  type DashboardSummary,
  type DashboardSystemStatus,
  type DashboardPrice
} from "../model/state"
import DashboardSection from "../components/dashboard/DashboardSection.vue"
import {
  STREAM,
  SUMMARY,
  PRICE,
  STATUS,
  FEES,
  MINING,
  MEMPOOL,
  DIFFICULTY,
  NEXTBLOCK,
  LATESTBLOCKS
} from "../api/dashboard.api"
import { useDashboardSSE } from "../api/sse"

// Under a minute: seconds ("22s"); otherwise whole minutes ("41m"). Miner
// timestamps can be slightly ahead of this clock, so never go negative.
function formatAge(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m`
}

export default defineComponent({
  components: {
    DashboardSection
  },
  setup() {
    const { subscribe } = useDashboardSSE()
    const summary: Ref<DashboardSummary> = computed(() => state.state.dashboard.summary)
    const price: Ref<DashboardPrice> = computed(() => state.state.dashboard.price)
    const systemStatus: Ref<DashboardSystemStatus> = computed(
      () => state.state.dashboard.systemStatus
    )
    const mining: Ref<DashboardMining> = computed(() => state.state.dashboard.mining)
    const difficulty: Ref<DashboardDifficulty> = computed(() => state.state.dashboard.difficulty)
    const mempool: Ref<DashboardMempool> = computed(() => state.state.dashboard.mempool)
    const fees: Ref<DashboardFees> = computed(() => state.state.dashboard.fees)
    const nextBlock: Ref<DashboardNextBlock> = computed(() => state.state.dashboard.nextblock)
    // Time and age are derived here from each block's timestamp so age stays
    // current in a long-open tab. Recomputed when blocks arrive (against the
    // real current time) and on a one-minute tick, so each age cell changes
    // (and highlights) at most once a minute. Key order sets column order.
    const minuteTick = ref(0)
    let minuteTimer: ReturnType<typeof setInterval> | undefined
    let unsubscribe: (() => void) | undefined
    const latestBlocks = computed(() => {
      void minuteTick.value // dependency: re-run every minute
      const now = Date.now() / 1000
      return state.state.dashboard.latestblocks.map(({ height, timestamp, ttm, txs, full }) => ({
        height,
        time: timestamp ? new Date(timestamp * 1000).toLocaleTimeString() : "",
        age: timestamp ? formatAge(now - timestamp) : "",
        ttm,
        txs,
        full
      }))
    })

    onUnmounted(() => {
      clearInterval(minuteTimer)
      unsubscribe?.()
    })

    onMounted(() => {
      minuteTimer = setInterval(() => minuteTick.value++, 60000)

      unsubscribe = subscribe("update", (update: any) => {
        if (update.update) {
          state.updateDashboard(update.update)
        }
      })
    })

    return {
      fees,
      price,
      mining,
      mempool,
      summary,
      nextBlock,
      difficulty,
      latestBlocks,
      systemStatus,
      STREAM,
      SUMMARY,
      PRICE,
      STATUS,
      FEES,
      MINING,
      MEMPOOL,
      DIFFICULTY,
      NEXTBLOCK,
      LATESTBLOCKS
    }
  }
})
</script>

<style scoped lang="css">
.main {
  display: flex;
  flex-wrap: wrap;
  column-gap: 1rem;
}
</style>
