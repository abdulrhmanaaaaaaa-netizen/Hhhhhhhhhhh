import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import aiHandler from "./api/ai.js";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const mime = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".mjs":"text/javascript; charset=utf-8", ".json":"application/json; charset=utf-8", ".svg":"image/svg+xml", ".webp":"image/webp", ".png":"image/png", ".jpg":"image/jpeg", ".jpeg":"image/jpeg" };
const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  if (url.pathname.startsWith("/api/ai")) return aiHandler(req, res);
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end("Bad request"); return; }
  let target = resolve(root, `.${pathname}`);
  const rootPrefix = root.endsWith(sep) ? root : root + sep;
  if (target !== root && !target.startsWith(rootPrefix)) { res.writeHead(403).end("Forbidden"); return; }
  try {
    const info = await stat(target);
    if (info.isDirectory()) target = resolve(target, "index.html");
    await stat(target);
    res.setHeader("Content-Type", mime[extname(target)] || "application/octet-stream");
    res.setHeader("X-Content-Type-Options", "nosniff");
    createReadStream(target).pipe(res);
  } catch {
    res.writeHead(404, { "Content-Type":"text/plain; charset=utf-8" }).end("Not found");
  }
});
const port = Number(process.env.PORT || 3000);
server.listen(port, "0.0.0.0", () => console.log(`فَهِّم dev server listening on ${port}`));
