import { once } from "node:events";
import { createServer } from "node:http";
import { clearCache, setPolyfills } from "@growthbook/growthbook";
import { EventSource } from "eventsource";
import {
  destroyGrowthBookClient,
  getGrowthBookClient,
  initializeGrowthBookClient,
} from "back-end/src/services/growthbook";

test("shutdown closes the SDK event stream and permits a fresh initialization", async () => {
  const events = new Set<EventSource>();
  const server = createServer((req, res) => {
    if (req.url?.startsWith("/api/features/")) {
      res.writeHead(200, {
        "content-type": "application/json",
        "x-sse-support": "enabled",
      });
      res.end(JSON.stringify({ features: {} }));
    } else if (req.url?.startsWith("/sub/")) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(": connected\n\n");
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Expected TCP");
    const local = (url: string) =>
      "http://127.0.0.1:" + address.port + new URL(url).pathname;
    // Exercise the real SDK and HTTP stream without depending on the public CDN.
    class LocalStream extends EventSource {
      constructor(url: string) {
        super(local(url));
        events.add(this);
      }
    }
    setPolyfills({
      fetch: (url: string, options: RequestInit) => fetch(local(url), options),
      EventSource: LocalStream,
    });
    for (let attempt = 1; attempt <= 2; attempt++) {
      await initializeGrowthBookClient();
      const client = getGrowthBookClient();
      expect(events.size).toBe(attempt);
      const stream = Array.from(events)[attempt - 1];
      if (stream.readyState === EventSource.CONNECTING) {
        await once(stream, "open", { signal: AbortSignal.timeout(3000) });
      }
      expect(stream.readyState).toBe(EventSource.OPEN);
      destroyGrowthBookClient();
      expect(client?.isDestroyed()).toBe(true);
      expect(stream.readyState).toBe(EventSource.CLOSED);
    }
  } finally {
    destroyGrowthBookClient();
    await clearCache();
    setPolyfills({ fetch, EventSource });
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}, 15000);
