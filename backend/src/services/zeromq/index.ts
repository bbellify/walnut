import { Subscriber } from 'zeromq';
import { onNewBlock } from '../dashboard';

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
      for await (const [, message] of this.socket) {
        console.log(
          `New block ${message.toString('hex')} at ${new Date().toLocaleString()}`
        );
        // Not awaited: blocks arriving mid-update (e.g. a catch-up burst after
        // a reboot) are collapsed by onNewBlock into one extra pass instead of
        // queueing a full recompute each. onNewBlock never rejects.
        void onNewBlock();
      }
    } catch (error) {
      console.error('Failed to connect or subscribe:', error);
    }
  }
}
