import fetch from 'node-fetch';
import fs from 'fs';
import dotenv from 'dotenv';

import {
  RPCResponse,
  BlockchainInfo,
  NetworkInfo,
  SmartFeeEstimate,
  BlockCount,
  BlockHash,
  Block,
  MempoolInfo,
  Difficulty,
  BlockTemplate
} from './types';
import { recordRpcSuccess, recordRpcFailure } from './health';

dotenv.config();

const HOST = 'localhost';
const PORT = process.env.RPC_PORT ? parseInt(process.env.RPC_PORT) : 8332;
const COOKIE_PATH = process.env.PATH_TO_COOKIE as string;

const BLOCK_CACHE_SIZE = 16;
// Every RPC call must settle: a request bitcoind never answers would otherwise
// hang its caller (and anything cached on it) forever. Kept below the client's
// 20s request timeout so a stall surfaces as an error the browser receives.
const RPC_TIMEOUT_MS = 15000;

class RPCClient {
  private url: string;
  private cookiePath: string;
  private cookie: string;
  private blockCache = new Map<string, Promise<Block>>();

  constructor(
    host: string = 'localhost',
    port: number = 8332,
    cookiePath: string
  ) {
    this.url = `http://${host}:${port}`;
    this.cookiePath = cookiePath;
    this.cookie = this.readCookie();
  }

  // bitcoind writes a new cookie every time it starts, so it is re-read on
  // any auth failure. A missing file (bitcoind not up yet, e.g. during a
  // reboot) yields an empty cookie instead of crashing; calls fail and are
  // retried by the dashboard service until bitcoind is ready.
  private readCookie(): string {
    try {
      return fs.readFileSync(this.cookiePath).toString('base64');
    } catch (error) {
      console.error(`Cannot read bitcoind cookie: ${(error as Error).message}`);
      return '';
    }
  }

  private post(method: string, params: unknown[]) {
    return fetch(this.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${this.cookie}`
      },
      body: JSON.stringify({
        jsonrpc: '1.0',
        id: 'rpc-client',
        method: method,
        params: params
      }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
    });
  }

  // Every bitcoind call goes through here, so it's also where reachability is
  // recorded for the dashboard's connection indicator.
  private async makeRequest<T>(
    method: string,
    params: unknown[] = []
  ): Promise<T> {
    try {
      const result = await this.request<T>(method, params);
      recordRpcSuccess();
      return result;
    } catch (error) {
      recordRpcFailure(error as Error);
      throw error;
    }
  }

  private async request<T>(method: string, params: unknown[]): Promise<T> {
    let response = await this.post(method, params);
    if (response.status === 401) {
      await response.text().catch(() => '');
      this.cookie = this.readCookie();
      response = await this.post(method, params);
    }

    if (!response.ok) {
      // Body carries bitcoind's reason, e.g. "Work queue depth exceeded" (503)
      // or a -28 "Loading block index" error while it warms up (500).
      const body = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status}: ${body.slice(0, 200)}`);
    }

    const json = (await response.json()) as RPCResponse<T>;
    if (json.error) {
      throw new Error(`RPC error: ${json.error.message}`);
    }

    return json.result;
  }

  public async getblockchaininfo(): Promise<BlockchainInfo> {
    return this.makeRequest('getblockchaininfo');
  }

  public async getnetworkinfo(): Promise<NetworkInfo> {
    return this.makeRequest('getnetworkinfo');
  }

  public async estimatesmartfee(
    conf_target: number,
    estimate_mode?: string
  ): Promise<SmartFeeEstimate> {
    return this.makeRequest('estimatesmartfee', [conf_target, estimate_mode]);
  }

  public async getblockcount(): Promise<BlockCount> {
    return this.makeRequest('getblockcount');
  }

  public async getbestblockhash(): Promise<BlockHash> {
    return this.makeRequest('getbestblockhash');
  }

  public async getblockhash(height: number): Promise<BlockHash> {
    return this.makeRequest('getblockhash', [height]);
  }

  // no support for verbosity argument yet
  // Blocks are immutable by hash, so recent ones are kept in memory. The
  // sections overlap on the same ~12 recent blocks; this turns ~20 getblock
  // calls per new block into 1-2.
  public async getblock(hash: string): Promise<Block> {
    let block = this.blockCache.get(hash);
    if (!block) {
      block = this.makeRequest<Block>('getblock', [hash]);
      this.blockCache.set(hash, block);
      block.catch(() => this.blockCache.delete(hash));
      if (this.blockCache.size > BLOCK_CACHE_SIZE) {
        // Maps iterate in insertion order, so the first key is the oldest.
        this.blockCache.delete(this.blockCache.keys().next().value as string);
      }
    }
    return block;
  }

  public async getmempoolinfo(): Promise<MempoolInfo> {
    return this.makeRequest('getmempoolinfo');
  }

  public async getdifficulty(): Promise<Difficulty> {
    return this.makeRequest('getdifficulty');
  }

  // not full support for this RPC method
  public async getblocktemplate(rules: string[]): Promise<BlockTemplate> {
    return this.makeRequest('getblocktemplate', [{ rules }]);
  }
}

export default new RPCClient(HOST, PORT, COOKIE_PATH);

// REFERENCE:
// this batch data structure works
// const body = JSON.stringify([
//   {
//     jsonrpc: '1.0',
//     id: 'curltext',
//     method: 'getblockcount',
//     params: []
//   },
//   {
//     jsonrpc: '1.0',
//     id: 'curltext',
//     method: 'getblockchaininfo',
//     params: []
//   }
// ]);

// const options = {
//   method: 'POST',
//   body: body
//   // headers: headers
// };
