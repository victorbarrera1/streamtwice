import { mountChat } from "./mount.js";

/** Single chat page used by the Playwright observer: /app/chat.html?run=<id>&client=<name> */
interface StreamTwiceWindow {
  __streamtwice?: { timeline: { entry: unknown; epochMs: number }[]; settled: boolean };
}

const params = new URLSearchParams(location.search);
const root = document.getElementById("root");
const state = { timeline: [] as { entry: unknown; epochMs: number }[], settled: false };
(window as unknown as StreamTwiceWindow).__streamtwice = state;

if (root) {
  mountChat({
    root,
    baseUrl: location.origin,
    runId: params.get("run") ?? "",
    client: params.get("client") ?? "",
    onRecord: (entry, epochMs) => state.timeline.push({ entry, epochMs }),
    onSettled: () => {
      state.settled = true;
      document.body.dataset.settled = "true";
    },
  }).catch((error: unknown) => {
    state.settled = true;
    document.body.dataset.settled = "true";
    document.body.dataset.error = String(error);
  });
}
