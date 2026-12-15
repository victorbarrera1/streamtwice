import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { ServerResponse } from "node:http";
import type { StaticRoute } from "./server.js";

/** Project root, resolved the same way from src/node (tests) and dist/node (built CLI). */
export const PROJECT_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DIST = new URL("../../dist/", import.meta.url);
const PUBLIC = new URL("../../public/", import.meta.url);

const TYPES: Record<string, string> = {
  js: "text/javascript; charset=utf-8",
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
};

/**
 * Serves the browser page under /app/: compiled browser-safe modules from dist/core and
 * dist/browser, and the HTML/CSS from public/. Only these exact patterns are served.
 */
export function appRoute(): StaticRoute {
  return {
    prefix: "/app/",
    async handle(path: string, res: ServerResponse) {
      let file: URL | undefined;
      const moduleMatch = /^\/app\/(core|browser)\/([a-z-]+\.js)$/.exec(path);
      const pageMatch = /^\/app\/([a-z-]+\.(?:html|css))$/.exec(path);
      if (moduleMatch) file = new URL(`${moduleMatch[1]}/${moduleMatch[2]}`, DIST);
      else if (pageMatch) file = new URL(pageMatch[1]!, PUBLIC);
      if (!file) return false;
      try {
        const body = await readFile(file);
        const ext = file.pathname.split(".").pop() ?? "";
        res.writeHead(200, { "content-type": TYPES[ext] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
        return true;
      } catch {
        res.writeHead(404, { "content-type": "text/plain" }).end("asset not found (did you run `npm run build`?)");
        return true;
      }
    },
  };
}
