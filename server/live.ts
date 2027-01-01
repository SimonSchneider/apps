// Tells connected devices that there's something new to fetch. It carries no
// data: devices always fetch by syncing, where access is checked.

/** So that the web app notices when a connection has silently died. */
const HEARTBEAT = 25_000;

interface Listener {
  device: string;
  send: (text: string) => void;
  end: () => void;
}

export class Live {
  private readonly listeners = new Map<string, Set<Listener>>();

  /** Has these users' devices sync, except the one that made the change. */
  notify(users: Iterable<string>, except = ""): void {
    for (const user of new Set(users)) {
      for (const l of this.listeners.get(user) ?? []) if (!except || l.device !== except) l.send("data: sync\n\n");
    }
  }

  /** A stream of server-sent events, each meaning "sync now", until the session ends. */
  stream(user: string, device: string, lasts: number): Response {
    const encoder = new TextEncoder();
    const all = this.listeners.get(user) ?? new Set();
    this.listeners.set(user, all);
    let listener: Listener;
    let timer: ReturnType<typeof setInterval>;
    const ends = Date.now() + lasts;
    const stop = () => {
      clearInterval(timer);
      all.delete(listener);
      if (all.size === 0 && this.listeners.get(user) === all) this.listeners.delete(user);
    };
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        listener = {
          device,
          send(text) {
            // Someone who doesn't read anymore gets no more. They come back.
            if ((stream.desiredSize ?? 0) < -100) return this.end();
            stream.enqueue(encoder.encode(text));
          },
          end() {
            stop();
            stream.close();
          },
        };
        all.add(listener);
        timer = setInterval(() => (Date.now() >= ends ? listener.end() : listener.send("event: ping\ndata:\n\n")), HEARTBEAT);
        listener.send(": connected\n\n");
      },
      cancel: stop,
    });
    // nginx would hold events back.
    return new Response(body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
  }

  /** Ends a user's streams. Their devices then sync, which tells those that were signed out. */
  disconnect(user: string): void {
    this.notify([user]);
    for (const l of [...(this.listeners.get(user) ?? [])]) l.end();
  }

  /** Ends all streams, so that they don't hold up a shutdown. */
  end(): void {
    for (const all of [...this.listeners.values()]) for (const l of [...all]) l.end();
  }
}
