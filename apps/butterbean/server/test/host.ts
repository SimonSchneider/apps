// Runs the work that reads offers, with a clock that only moves when asked to.
import assert from "node:assert/strict";
import type { Server } from "../../../../server/app.ts";
import { Person, start } from "../../../../server/testing.ts";
import { app } from "../app.ts";
import { Client, type Fetch } from "../offers/client.ts";
import type { Primat } from "../offers/primat.ts";
import { Service, type Source } from "../offers/service.ts";

export class Host {
  now: number;
  /** How often somebody asked for something that has to be read first. */
  asked = 0;
  readonly server: Server;
  readonly service: Service;
  readonly client: Client;
  private next: number;

  constructor(at: string, fetch: Fetch, sources: Source[], primat?: Primat) {
    this.now = this.next = Date.parse(at);
    this.server = start(app, { OFFERS: "off" });
    this.server.store.now = () => this.now;
    this.client = new Client(fetch, { now: () => this.now, sleep: async (ms) => void (this.now += ms) });
    const wake = () => {
      this.asked++;
      this.next = this.now;
    };
    this.service = new Service(this.server.store, this.client, sources, wake, primat);
  }

  /** Lets time pass, and everything happen that is due by then. */
  async sleep(ms: number): Promise<void> {
    const end = this.now + ms;
    while (this.next <= end) {
      this.now = Math.max(this.now, this.next);
      const wait = await this.service.step();
      this.next = this.now + wait;
    }
    this.now = Math.max(this.now, end);
  }

  /** Puts stores on somebody's list. */
  async choose(...shops: [chain: string, branch: string][]): Promise<void> {
    const anna = new Person(app, this.server, "Anna");
    const res = await anna.sync(
      anna.write("list", "list-aaa", "list-aaa", { name: "x" }),
      ...shops.map(([chain, branch], i) => anna.write("shop", "list-aaa", `shop-aaa${i}`, { name: "x", chain, branch })),
    );
    assert.equal(res.changes.length, shops.length + 1);
  }
}
