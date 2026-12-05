import express, { Request, Response, NextFunction, Router } from 'express';
import SSE from '../../services/sse';
import {
  SectionType,
  getSection,
  fetchFresh,
  onClientConnected
} from '../../services/dashboard';

const router: Router = express.Router();

// URL path -> section type (they differ only for system status).
const SECTION_PATHS: Record<string, SectionType> = {
  summary: 'summary',
  price: 'price',
  status: 'systemStatus',
  fees: 'fees',
  mining: 'mining',
  mempool: 'mempool',
  difficulty: 'difficulty',
  nextblock: 'nextblock',
  latestblocks: 'latestblocks'
};

// Live updates. A connecting (or reconnecting) dashboard immediately receives
// everything in memory, so data missed while disconnected is caught up.
router.get('/stream', (req: Request, res: Response) => {
  onClientConnected(String(SSE.init(req, res)));
});

// Page loads are served from memory. A section's reload arrow passes
// ?fresh=true to force a real fetch, which also updates memory.
router.get(
  '/:section',
  async (req: Request, res: Response, next: NextFunction) => {
    const type = SECTION_PATHS[req.params.section];
    if (!type) return next();
    try {
      const data =
        req.query.fresh === 'true' ? await fetchFresh(type) : getSection(type);
      if (data === undefined) throw new Error('not loaded yet');
      res.json({
        status: 200,
        message: `get ${type} successful`,
        data,
        type,
        errors: null
      });
    } catch {
      res.json({ status: 500, type, error: 'Server error' });
    }
  }
);

export default router;
