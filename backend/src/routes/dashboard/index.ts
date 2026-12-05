import express, { Request, Response, Router } from 'express';
import SSE from '../../services/sse';
import {
  getSummaryData,
  getPriceData,
  getSystemStatusData,
  getFeeData,
  getMiningData,
  getMempoolData,
  getDifficultyData,
  getNextBlockData,
  getLatestBlocksData
} from './data';
import { CGPriceData, SystemStatus } from '../../services/rpc/types';
import { onBackgroundRefresh } from '../../util';

const router: Router = express.Router();

// When a stale section is served and then refreshed in the background, push
// the new data to open dashboards (cache keys match the section types).
onBackgroundRefresh((type, data) =>
  SSE.sendUpdate({
    update: { type, data, timestamp: new Date().toISOString() }
  })
);

// A section's refresh button passes ?fresh=true to bypass the cache.
const isFresh = (req: Request) => req.query.fresh === 'true';

// Pushed to every browser when it connects or reconnects, so data missed while
// disconnected (sleep, background tab, network blip) is caught up immediately.
const snapshot = {
  summary: getSummaryData,
  price: getPriceData,
  systemStatus: getSystemStatusData,
  fees: getFeeData,
  mining: getMiningData,
  mempool: getMempoolData,
  difficulty: getDifficultyData,
  nextblock: getNextBlockData,
  latestblocks: getLatestBlocksData
};

router.get('/stream', async (req, res) => {
  const clientId = String(SSE.init(req, res));
  // Sequential (served from cache when warm) to stay gentle on the node.
  for (const [type, get] of Object.entries(snapshot)) {
    try {
      const data = await get();
      if (data) {
        SSE.sendUpdateToClient(clientId, {
          update: { type, data, timestamp: new Date().toISOString() }
        });
      }
    } catch {
      // Skip a failed section; the next push or a refresh will fill it.
    }
  }
});

router.get('/summary', async (req: Request, res: Response) => {
  try {
    const summary = await getSummaryData(isFresh(req));
    res.json({
      status: 200,
      message: 'get summary successful',
      data: summary,
      type: 'summary',
      errors: null
    });
  } catch {
    res.json({
      status: 500,
      type: 'summary',
      error: 'Server error'
    });
  }
});

router.get('/price', async (req: Request, res: Response) => {
  try {
    const priceData = await getPriceData(isFresh(req));
    if (priceData) {
      res.json({
        status: 200,
        message: 'get price successful',
        data: priceData,
        type: 'price',
        errors: null
      });
    } else {
      res.json({
        status: 500,
        type: 'price',
        error: 'external API request error'
      });
    }
  } catch {
    res.json({
      status: 500,
      type: 'price',
      error: 'Server error'
    });
  }
});

setInterval(async () => {
  const priceData = await getPriceData(true);
  if (priceData) {
    SSE.sendUpdate<CGPriceData>({
      update: {
        type: 'price',
        data: priceData,
        timestamp: new Date().toISOString()
      }
    });
  }
}, 600000); // 10 mins

router.get('/status', async (_req: Request, res: Response) => {
  try {
    const systemStatus = await getSystemStatusData();
    res.json({
      status: 200,
      message: 'get system status successful',
      type: 'systemStatus',
      data: systemStatus,
      errors: null
    });
  } catch {
    res.json({
      status: 500,
      type: 'systemStatus',
      error: 'Server error'
    });
  }
});

setInterval(async () => {
  if (!SSE.hasClients()) return;
  try {
    SSE.sendUpdate<SystemStatus>({
      update: {
        type: 'systemStatus',
        data: await getSystemStatusData(),
        timestamp: new Date().toISOString()
      }
    });
  } catch (err) {
    console.error('System status refresh failed:', err);
  }
}, 60000); // 1 min

router.get('/fees', async (req: Request, res: Response) => {
  try {
    const feeData = await getFeeData(isFresh(req));
    res.json({
      status: 200,
      message: 'get fees successful',
      data: feeData,
      type: 'fees',
      errors: null
    });
  } catch {
    res.json({
      status: 500,
      type: 'fees',
      error: 'Server error'
    });
  }
});

router.get('/mining', async (req: Request, res: Response) => {
  try {
    const miningData = await getMiningData(isFresh(req));
    res.json({
      status: 200,
      message: 'get mining successful',
      data: miningData,
      type: 'mining',
      errors: null
    });
  } catch {
    res.json({
      status: 500,
      type: 'mining',
      error: 'Server error'
    });
  }
});

router.get('/mempool', async (req: Request, res: Response) => {
  try {
    const mempoolData = await getMempoolData(isFresh(req));
    res.json({
      status: 200,
      message: 'get mempool successful',
      data: mempoolData,
      type: 'mempool',
      errors: null
    });
  } catch {
    res.json({
      status: 500,
      type: 'mempool',
      error: 'Server error'
    });
  }
});

// Mempool changes continuously between blocks, so refresh it every minute
// while a dashboard is open. Errors are contained so a failed RPC call can't
// crash the process; the next tick simply tries again.
setInterval(async () => {
  if (!SSE.hasClients()) return;
  try {
    SSE.sendUpdate({
      update: {
        type: 'mempool',
        data: await getMempoolData(true),
        timestamp: new Date().toISOString()
      }
    });
  } catch (err) {
    console.error('Mempool refresh failed:', err);
  }
}, 60000); // 1 min

router.get('/difficulty', async (req: Request, res: Response) => {
  try {
    const difficultyData = await getDifficultyData(isFresh(req));
    res.json({
      status: 200,
      message: 'get difficulty successful',
      data: difficultyData,
      type: 'difficulty',
      errors: null
    });
  } catch {
    res.json({
      status: 500,
      type: 'difficulty',
      error: 'Server error'
    });
  }
});

router.get('/nextblock', async (req: Request, res: Response) => {
  try {
    const nextBlockData = await getNextBlockData(isFresh(req));
    res.json({
      status: 200,
      message: 'get next block successful',
      data: nextBlockData,
      type: 'nextblock',
      errors: null
    });
  } catch {
    res.json({
      status: 500,
      type: 'nextblock',
      error: 'Server error'
    });
  }
});

router.get('/latestblocks', async (req: Request, res: Response) => {
  try {
    const latestBlocksData = await getLatestBlocksData(isFresh(req));
    res.json({
      status: 200,
      message: 'get latest blocks successful',
      data: latestBlocksData,
      type: 'latestblocks',
      errors: null
    });
  } catch {
    res.json({
      status: 500,
      type: 'latestblocks',
      error: 'Server error'
    });
  }
});

export default router;
