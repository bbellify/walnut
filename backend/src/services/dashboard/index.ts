import SSE from '../sse';
import RPCClient from '../rpc';
import { getRpcHealth, onRpcHealthChange } from '../rpc/health';
import {
  loadSummaryData,
  loadPriceData,
  getSystemStatusData,
  loadFeeData,
  loadMiningData,
  loadMempoolData,
  loadDifficultyData,
  loadNextBlockData,
  loadLatestBlocksData
} from '../../routes/dashboard/data';

// The dashboard's data lives here, in memory. It is loaded at startup and kept
// current by events: new blocks, timers, and reload-arrow fetches. Page loads
// and SSE connects only read it, so they never wait on bitcoind.
//
// bitcoind on an underpowered Pi is expected to be unavailable at times (warm
// up after a reboot, a new auth cookie, a full RPC work queue), so every
// background load retries with backoff until it succeeds, and a failure never
// replaces data already in memory.

const loaders = {
  summary: loadSummaryData,
  price: loadPriceData,
  systemStatus: getSystemStatusData,
  fees: loadFeeData,
  mining: loadMiningData,
  mempool: loadMempoolData,
  difficulty: loadDifficultyData,
  nextblock: loadNextBlockData,
  latestblocks: loadLatestBlocksData
};
export type SectionType = keyof typeof loaders;

// Sections derived from the chain tip, recomputed on every new block.
const BLOCK_SECTIONS: SectionType[] = [
  'summary',
  'fees',
  'mining',
  'mempool',
  'difficulty',
  'nextblock',
  'latestblocks'
];
// Refreshed every minute, but only while a dashboard is open.
const LIVE_SECTIONS: SectionType[] = ['mempool', 'systemStatus'];

const MINUTE_MS = 60000;
const PRICE_INTERVAL_MS = 10 * MINUTE_MS;
const RETRY_BASE_MS = 2000; // background retries: 2s, 4s, 8s ... capped at 60s
const RETRY_MAX_MS = MINUTE_MS;
const FRESH_BUDGET_MS = 10000; // reload arrows: stay under the client's 20s timeout

type Entry = { data: unknown; startedAt: number; storedAt: number };
const values = new Map<SectionType, Entry>();
const generation = new Map<SectionType, number>();
let loadCounter = 0;
let processedTip: string | undefined;
let blockPassRunning = false;
let blockPassPending = false;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function getSection(type: SectionType): unknown {
  return values.get(type)?.data;
}

// Runs the loader and stores the result unless a load that started later has
// already stored one (so a slow old load can't overwrite newer data).
async function load(type: SectionType) {
  const startedAt = ++loadCounter;
  const data = await loaders[type]();
  const current = values.get(type);
  const stored = !current || current.startedAt < startedAt;
  if (stored) values.set(type, { data, startedAt, storedAt: Date.now() });
  return { data, stored };
}

function push(type: SectionType, data: unknown, clientId?: string) {
  const update = {
    update: { type, data, timestamp: new Date().toISOString() }
  };
  if (clientId) SSE.sendUpdateToClient(clientId, update);
  else SSE.sendUpdate(update);
}

// Background refresh: load, store, and push to open dashboards. On failure it
// keeps retrying with backoff until it succeeds or a newer refresh of the same
// section starts. Resolves after the first attempt; it never rejects.
export async function refresh(type: SectionType): Promise<void> {
  const gen = (generation.get(type) ?? 0) + 1;
  generation.set(type, gen);

  const attempt = async (retries: number): Promise<void> => {
    if (generation.get(type) !== gen) return; // superseded
    try {
      const { data, stored } = await load(type);
      if (stored) push(type, data);
      if (retries > 0)
        console.log(`${type}: recovered after ${retries} retries`);
    } catch (err) {
      if (retries === 0) {
        console.error(
          `${type}: load failed, retrying in the background:`,
          (err as Error).message
        );
      }
      const delay = Math.min(RETRY_BASE_MS * 2 ** retries, RETRY_MAX_MS);
      setTimeout(() => attempt(retries + 1), delay);
    }
  };
  await attempt(0);
}

// Reload arrow: fetch now, retrying briefly within the client's timeout. The
// result updates memory (later page loads see it) but isn't pushed to others.
export async function fetchFresh(type: SectionType): Promise<unknown> {
  const deadline = Date.now() + FRESH_BUDGET_MS;
  for (let retries = 0; ; retries++) {
    try {
      return (await load(type)).data;
    } catch (err) {
      const delay = 1000 * 2 ** retries;
      if (Date.now() + delay > deadline) throw err;
      await sleep(delay);
    }
  }
}

// Recompute the block sections for the current tip, one section at a time to
// stay gentle on the node. Blocks that arrive while a pass is running (e.g. a
// catch-up burst after a reboot) collapse into a single extra pass.
export async function onNewBlock(): Promise<void> {
  if (blockPassRunning) {
    blockPassPending = true;
    return;
  }
  blockPassRunning = true;
  try {
    do {
      blockPassPending = false;
      processedTip = await RPCClient.getbestblockhash().catch(() => undefined);
      for (const type of BLOCK_SECTIONS) await refresh(type);
    } while (blockPassPending);
  } finally {
    blockPassRunning = false;
  }
}

// A newly connected dashboard gets everything in memory immediately. Live
// sections the minute timer skipped while nobody was connected are refreshed
// (and pushed) if they're more than a minute old.
export function onClientConnected(clientId: string) {
  SSE.sendUpdateToClient(clientId, { health: getRpcHealth() });
  for (const [type, { data }] of values) push(type, data, clientId);
  for (const type of LIVE_SECTIONS) {
    const entry = values.get(type);
    if (!entry || Date.now() - entry.storedAt > MINUTE_MS) void refresh(type);
  }
}

async function everyMinute() {
  // Catch a block whose ZMQ notification was missed (e.g. during a reconnect),
  // so the dashboard is never more than a minute behind the chain.
  try {
    if ((await RPCClient.getbestblockhash()) !== processedTip)
      void onNewBlock();
  } catch {
    // bitcoind unavailable; the next tick checks again
  }
  if (SSE.hasClients()) LIVE_SECTIONS.forEach((type) => void refresh(type));
}

export function startDashboard() {
  // Open dashboards learn when bitcoind stops (or starts) answering.
  onRpcHealthChange((health) => SSE.sendUpdate({ health }));

  // Load everything at once. Sections that fail keep retrying in the
  // background, so after a reboot the dashboard fills in as bitcoind comes up.
  RPCClient.getbestblockhash().then(
    (tip) => (processedTip = tip),
    () => {}
  );
  for (const type of Object.keys(loaders) as SectionType[]) void refresh(type);

  setInterval(everyMinute, MINUTE_MS);
  setInterval(() => void refresh('price'), PRICE_INTERVAL_MS);
}
