<template>
  <span class="dot" :class="level" :title="label" role="status" :aria-label="label" />
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, onUnmounted, ref } from "vue"
import { useDashboardSSE } from "../../api/sse"

// Sent by the backend over the stream: on connect, then whenever it changes.
export interface RpcHealth {
  status: "up" | "down"
  since: string // ISO time the current status began
  error?: string // first failure's reason, when down
}

// One dot for both links: browser -> Walnut (the live stream) and
// Walnut -> bitcoind (reported by the backend).
//   gray:  connecting
//   amber: browser lost the stream; what's on screen may be stale
//   red:   Walnut is up but bitcoind isn't answering
//   green: both fine
export default defineComponent({
  setup() {
    const { subscribe, status } = useDashboardSSE()
    const rpc = ref<RpcHealth | null>(null)
    let unsubscribe: (() => void) | undefined

    onMounted(() => {
      unsubscribe = subscribe("update", (message: any) => {
        if (message.health) rpc.value = message.health
      })
    })
    onUnmounted(() => unsubscribe?.())

    // While the stream is down the last bitcoind status is unknown, so the
    // stream state wins; a fresh health arrives with every (re)connect.
    const level = computed(() => {
      if (status.value === "reconnecting") return "warn"
      if (status.value !== "open" || !rpc.value) return "pending"
      return rpc.value.status === "up" ? "ok" : "error"
    })

    const label = computed(() => {
      switch (level.value) {
        case "warn":
          return "Reconnecting to Walnut… data may be stale"
        case "pending":
          return "Connecting…"
        case "error": {
          const since = new Date(rpc.value!.since).toLocaleTimeString()
          return `bitcoind not answering since ${since}: ${rpc.value!.error ?? "unknown error"}`
        }
        default:
          return "Connected"
      }
    })

    return { level, label }
  }
})
</script>

<style scoped lang="css">
.dot {
  display: inline-block;
  width: 1.2rem;
  height: 1.2rem;
  border-radius: 50%;
  background-color: var(--text-gray);
  transition: background-color 0.5s;
}
.ok {
  background-color: var(--text-update-green);
}
.warn {
  background-color: var(--text-warning-amber);
}
.error {
  background-color: var(--text-error-red);
}
</style>
