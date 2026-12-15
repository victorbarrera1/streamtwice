# Roadmap

- **0.2: test your own chat.** Point the browser observer at your page (`--url`) with a small adapter
  that reads the visible text, message count, counter and loading state.
- Proxy mode: put StreamTwice between your client and your real SSE endpoint and inject the same faults.
- More fault modes: half-written frames, out-of-order ids, slow server, server restarts that reset ids.
- Vercel AI SDK and plain `EventSource` reference clients.
- Record a real stream to a scenario file.
- WebSocket transport.
