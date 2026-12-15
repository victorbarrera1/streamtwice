import { mountChat } from "./mount.js";

/** Side-by-side page for the visual demo: /app/index.html. Asks the server for a fresh pair of runs. */
async function main() {
  const container = document.getElementById("panels");
  const caption = document.getElementById("caption");
  if (!container) return;
  const res = await fetch(`/api/pair${location.search}`);
  if (!res.ok) {
    container.textContent = `Could not create runs: HTTP ${res.status}`;
    return;
  }
  const pair = (await res.json()) as { scenario: { name: string; description?: string }; runs: { client: string; run: string }[] };
  if (caption) caption.textContent = `${pair.scenario.name}: ${pair.scenario.description ?? ""}`;
  container.innerHTML = "";
  await Promise.all(
    pair.runs.map(({ client, run }) => {
      const panel = document.createElement("div");
      panel.className = "panel";
      container.appendChild(panel);
      return mountChat({ root: panel, baseUrl: location.origin, runId: run, client, title: `${client} client` });
    }),
  );
}

void main();
