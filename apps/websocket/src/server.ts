import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
dotenv.config({ path: process.env.ENV_FILE ?? fileURLToPath(new URL("../.env", import.meta.url)) });
import { createServer } from "node:http";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { createClient } from "redis";
import type { ClientToServerEvents, ServerToClientEvents } from "@live-reviews/shared";

if (!process.env.REDIS_URL) throw new Error("Missing required environment variable: REDIS_URL");
const origins = (process.env.CORS_ORIGINS ?? "http://localhost:5173").split(",").map((v) => v.trim());
const httpServer = createServer((req, res) => {
  if (req.url === "/health") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ status: "ok", service: "websocket" })); return; }
  if (req.url === "/ready") { void pub.ping().then(() => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ status: "ready" })); }).catch(() => { res.writeHead(503, { "content-type": "application/json" }); res.end(JSON.stringify({ status: "unavailable" })); }); return; }
  res.writeHead(404).end();
});
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, { cors: { origin: origins }, transports: ["websocket", "polling"] });
const pub = createClient({ url: process.env.REDIS_URL });
const sub = pub.duplicate();
for (const client of [pub, sub]) client.on("error", (error) => console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", service: "websocket", message: "Redis connection error", error: error.message })));
await Promise.all([pub.connect(), sub.connect()]);
io.adapter(createAdapter(pub, sub));
io.on("connection", (socket) => {
  socket.join("reviews:all");
});
const port = Number(process.env.WS_PORT ?? 4001);
httpServer.listen(port, () => console.log(JSON.stringify({ time: new Date().toISOString(), level: "info", service: "websocket", message: `Listening on ${port}` })));
async function shutdown() { await new Promise<void>((resolve) => io.close(() => resolve())); await Promise.all([pub.quit(), sub.quit()]); process.exit(0); }
process.on("SIGTERM", shutdown); process.on("SIGINT", shutdown);
