import { Subscriber } from 'zeromq';
import SSE from '../sse';
import {
  getSummaryData,
  getFeeData,
  getMiningData,
  getMempoolData,
  getDifficultyData,
  getNextBlockData,
  getLatestBlocksData
} from '../../routes/dashboard/data';

export default class BlockSubscriber {
  private socket: Subscriber;

  constructor(url: string) {
    this.socket = new Subscriber();
    this.setupSocket(url);
  }

  private async setupSocket(url: string) {
    try {
      this.socket.connect(url);
      console.log('Connected to ZeroMQ endpoint for new block hash');
      // Only new-block notifications. Subscribing to everything would treat
      // any other topic bitcoind publishes on this endpoint (e.g. hashtx) as
      // a new block and trigger a full recompute.
      this.socket.subscribe('hashblock');
      // Listen for messages
      for await (const [, message] of this.socket) {
        // Contain failures to this block. Letting an error escape would exit
        // the loop and silently stop all future block updates.
        try {
          await this.handleNewBlock(message);
        } catch (error) {
          console.error('Failed to handle new block:', error);
        }
      }
    } catch (error) {
      console.error('Failed to connect or subscribe:', error);
    }
  }

  private async handleNewBlock(hashData: Buffer) {
    const blockHash = hashData.toString('hex');
    const date = new Date().toLocaleString();
    console.log('New Block Hash Received at: ', date);
    console.log('New Block Hash Received:', blockHash);

    // Everything below is loaded fresh for the new tip (bypassing the cache),
    // which also updates the section cache for subsequent page loads.

    // summary
    const summaryData = await getSummaryData(true);
    SSE.sendUpdate({
      update: {
        type: 'summary',
        data: summaryData,
        timestamp: new Date().toISOString()
      }
    });
    // fees
    const feeData = await getFeeData(true);
    SSE.sendUpdate({
      update: {
        type: 'fees',
        data: feeData,
        timestamp: new Date().toISOString()
      }
    });
    // mining
    const miningData = await getMiningData(true);
    SSE.sendUpdate({
      update: {
        type: 'mining',
        data: miningData,
        timestamp: new Date().toISOString()
      }
    });
    // mempool
    const mempoolData = await getMempoolData(true);
    SSE.sendUpdate({
      update: {
        type: 'mempool',
        data: mempoolData,
        timestamp: new Date().toISOString()
      }
    });
    // difficulty
    const difficultyData = await getDifficultyData(true);
    SSE.sendUpdate({
      update: {
        type: 'difficulty',
        data: difficultyData,
        timestamp: new Date().toISOString()
      }
    });
    // next block
    const nextBlockData = await getNextBlockData(true);
    SSE.sendUpdate({
      update: {
        type: 'nextblock',
        data: nextBlockData,
        timestamp: new Date().toISOString()
      }
    });
    // latest blocks
    const latestBlocksData = await getLatestBlocksData(true);
    SSE.sendUpdate({
      update: {
        type: 'latestblocks',
        data: latestBlocksData,
        timestamp: new Date().toISOString()
      }
    });
  }
}
