// Whether bitcoind is answering, judged from every RPC call the backend makes
// (including the once-a-minute tip check, so an outage is noticed even when
// no dashboard is open).
//
// "down" only once no call has succeeded for DOWN_AFTER_MS: a busy node that
// rejects some calls (503, work queue full) but answers others is slow, not
// down. Any success flips it straight back to "up".

const DOWN_AFTER_MS = 30000;

export type RpcHealth = {
  status: 'up' | 'down';
  since: string; // ISO time the current status began
  error?: string; // first failure's reason, when down
};

let current: RpcHealth = { status: 'up', since: new Date().toISOString() };
let lastSuccessAt = 0;
let failingSince: number | undefined;
let firstError: string | undefined;
const listeners: ((health: RpcHealth) => void)[] = [];

export function getRpcHealth(): RpcHealth {
  return current;
}

export function onRpcHealthChange(listener: (health: RpcHealth) => void) {
  listeners.push(listener);
}

function set(next: RpcHealth) {
  current = next;
  console.log(
    `bitcoind RPC ${next.status}${next.error ? `: ${next.error}` : ''}`
  );
  listeners.forEach((listener) => listener(next));
}

export function recordRpcSuccess() {
  lastSuccessAt = Date.now();
  failingSince = undefined;
  firstError = undefined;
  if (current.status !== 'up') {
    set({ status: 'up', since: new Date().toISOString() });
  }
}

export function recordRpcFailure(error: Error) {
  const now = Date.now();
  if (failingSince === undefined) {
    failingSince = now;
    // Connection failures carry their reason only in `code` (the message ends
    // in an empty "reason: "); HTTP errors carry it in the message.
    const code = (error as NodeJS.ErrnoException).code;
    firstError = (code ?? error.message).slice(0, 120);
  }
  if (current.status === 'up' && now - lastSuccessAt >= DOWN_AFTER_MS) {
    set({
      status: 'down',
      since: new Date(failingSince).toISOString(),
      error: firstError
    });
  }
}
