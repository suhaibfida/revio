import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
dotenv.config({ path: process.env.ENV_FILE ?? fileURLToPath(new URL("../.env", import.meta.url)) });
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { createClient } from "redis";
import { Emitter } from "@socket.io/redis-emitter";
import { ZodError } from "zod";
import { reviewService, ReviewNotFoundError } from "./services/reviews.js";
import { reviewInputSchema, reviewIdSchema } from "./validation.js";
import { prisma } from "@live-reviews/database";
import { cachePopularSearchResults, cacheReview, getCachedPopularSearchResults, invalidateReviewCaches, isPopularSearchKeyword, loadSearchKeywordCounts, normalizeKeywords, popularKeywords, persistSearchKeywordCounts, popularSearchCacheKey, trackQuery } from "./services/redis-search.js";
import { getLatestReviewsFromCache, markLatestReviewCacheStale, refreshLatestReviewCache, LATEST_REVIEW_CACHE_SIZE, LATEST_REVIEW_CACHE_TTL_SECONDS } from "./services/redis-review-cache.js";

const required = ["DATABASE_URL", "DIRECT_URL", "REDIS_URL"];
for (const key of required) if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
const redis = createClient({ url: process.env.REDIS_URL });
redis.on("error", (error) => console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", service: "api", message: "Redis connection error", error: error.message })));
await redis.connect();
await loadSearchKeywordCounts(redis).catch((error) => console.warn(JSON.stringify({ time: new Date().toISOString(), level: "warn", service: "api", message: "Could not warm search keyword counts", error: error instanceof Error ? error.message : "Unknown error" })));
await refreshLatestReviewCache(redis).catch((error) => console.warn(JSON.stringify({ time: new Date().toISOString(), level: "warn", service: "api", message: "Could not warm latest review cache", error: error instanceof Error ? error.message : "Unknown error" })));
const latestReviewRefreshTimer = setInterval(() => {
  void refreshLatestReviewCache(redis).catch((error) => console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", service: "api", message: "Scheduled latest review cache refresh failed", error: error instanceof Error ? error.message : "Unknown error" })));
}, LATEST_REVIEW_CACHE_TTL_SECONDS * 1000);
latestReviewRefreshTimer.unref();
const searchKeywordPersistTimer = setInterval(() => {
  void persistSearchKeywordCounts(redis).catch((error) => console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", service: "api", message: "Scheduled search keyword persistence failed", error: error instanceof Error ? error.message : "Unknown error" })));
}, 24 * 60 * 60 * 1000);
searchKeywordPersistTimer.unref();
let activePublication: Promise<number> | undefined;
const emitterRedis = new Proxy(redis, { get(target, property) {
  if (property === "publish") return (channel: string, message: string) => { activePublication = target.publish(channel, message); return activePublication; };
  const value = Reflect.get(target, property, target) as unknown;
  return typeof value === "function" ? value.bind(target) : value;
} });
const emitter = new Emitter(emitterRedis);
async function emitReview(event: "review:created" | "review:updated" | "review:deleted", payload: unknown) {
  activePublication = undefined;
  const accepted = emitter.to("reviews:all").emit(event, payload);
  if (!accepted || !activePublication) throw new Error("Redis Emitter did not submit the review event");
  await activePublication;
}
const app = express();
app.set("trust proxy", 1);
const origins = (process.env.CORS_ORIGINS ?? "http://localhost:5173").split(",").map((v) => v.trim());
app.use(cors({ origin: origins, credentials: false }));
app.use(express.json({ limit: "512kb" }));
const generalLimit = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false, store: new RedisStore({ sendCommand: (...args: string[]) => redis.sendCommand(args) as Promise<number> }) });
const writeLimit = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false, store: new RedisStore({ prefix: "rl:write:", sendCommand: (...args: string[]) => redis.sendCommand(args) as Promise<number> }) });
app.use(generalLimit);
app.get("/health", (_req, res) => res.json({ status: "ok", service: "api" }));
app.get("/ready", async (_req, res) => { try { await Promise.all([redis.ping(), prisma.$queryRaw`SELECT 1`]); res.json({ status: "ready" }); } catch { res.status(503).json({ status: "unavailable" }); } });
const asyncRoute = (fn: express.RequestHandler): express.RequestHandler => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
async function refreshReviewCaches(changedId?: string) {
  await Promise.all([
    invalidateReviewCaches(redis).catch(() => undefined),
    markLatestReviewCacheStale(redis).catch(() => undefined),
    ...(changedId ? [redis.del(`review:${changedId}`).catch(() => undefined)] : []),
  ]);
  await refreshLatestReviewCache(redis).catch((error) => console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", service: "api", message: "Could not refresh latest review cache", error: error instanceof Error ? error.message : "Unknown error" })));
}
app.get("/api/reviews", asyncRoute(async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? "50"), 10) || 50));
  const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? "0"), 10) || 0);
  const query = String(req.query.q ?? "").trim().slice(0, 160);
  const requestedSort = String(req.query.sort ?? "newest");
  const sort = ["newest", "oldest", "title"].includes(requestedSort) ? requestedSort : "newest";
  const period = String(req.query.period ?? "all");
  const days = period === "7days" ? 7 : period === "30days" ? 30 : 0;
  const since = days ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : undefined;
  if (!query && !since && sort === "newest" && offset + limit <= LATEST_REVIEW_CACHE_SIZE) {
    let cached = await getLatestReviewsFromCache(redis, limit, offset).catch(() => null);
    if (!cached) {
      await refreshLatestReviewCache(redis).catch(() => undefined);
      cached = await getLatestReviewsFromCache(redis, limit, offset).catch(() => null);
    }
    if (cached) { res.json({ data: cached.data, pagination: { limit, offset, total: cached.total } }); return; }
  }
  if (query) await trackQuery(redis, query).catch(() => undefined);
  const words = normalizeKeywords(query);
  const popular = words.length === 1 && await isPopularSearchKeyword(redis, words[0]).catch(() => false);
  const key = popular && offset === 0 && period === "all" && sort === "newest" ? popularSearchCacheKey(words[0]) : "";
  if (key) {
    const cached = await getCachedPopularSearchResults(redis, words[0]).catch(() => null);
    if (cached) {
      res.json({ data: cached.data.slice(0, Math.min(limit, 10)), pagination: { limit: Math.min(limit, 10), offset: 0, total: cached.total } });
      return;
    }
  }
  const resultLimit = key ? Math.min(limit, 10) : limit;
  const [data, total] = await reviewService.list(resultLimit, offset, query, sort, since);
  const response = { data, pagination: { limit: resultLimit, offset, total } };
  if (key) await Promise.all([cachePopularSearchResults(redis, words[0], data, total).catch(() => undefined), ...data.map((review) => cacheReview(redis, review).catch(() => undefined))]);
  res.json(response);
}));
app.get("/api/search/popular", asyncRoute(async (_req, res) => { res.json({ keywords: await popularKeywords(redis).catch(() => []) }); }));
app.get("/api/reviews/:id", asyncRoute(async (req, res) => {
  const id = reviewIdSchema.parse(req.params.id);
  const cached = await redis.get(`review:${id}`).catch(() => null);
  if (cached) { try { res.json({ data: JSON.parse(cached) }); return; } catch { await redis.del(`review:${id}`).catch(() => undefined); } }
  const review = await reviewService.get(id);
  await cacheReview(redis, review).catch(() => undefined);
  res.json({ data: review });
}));
app.post("/api/reviews", writeLimit, asyncRoute(async (req, res) => {
  const data = await reviewService.create(reviewInputSchema.parse(req.body));
  await refreshReviewCaches();
  try { await emitReview("review:created", data); res.status(201).json({ data, realtime: "published" }); }
  catch (error) { console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", service: "api", message: "Review committed but real-time publish failed", reviewId: data.id, error: error instanceof Error ? error.message : "Unknown error" })); res.setHeader("X-Review-Event", "unavailable"); res.status(201).json({ data, realtime: "unavailable" }); }
}));
app.put("/api/reviews/:id", writeLimit, asyncRoute(async (req, res) => {
  const data = await reviewService.update(reviewIdSchema.parse(req.params.id), reviewInputSchema.parse(req.body));
  await refreshReviewCaches(data.id);
  try { await emitReview("review:updated", data); res.json({ data, realtime: "published" }); }
  catch (error) { console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", service: "api", message: "Review committed but real-time publish failed", reviewId: data.id, error: error instanceof Error ? error.message : "Unknown error" })); res.setHeader("X-Review-Event", "unavailable"); res.json({ data, realtime: "unavailable" }); }
}));
app.delete("/api/reviews/:id", writeLimit, asyncRoute(async (req, res) => {
  const data = await reviewService.delete(reviewIdSchema.parse(req.params.id));
  await refreshReviewCaches(data.id);
  const payload = { id: data.id };
  try { await emitReview("review:deleted", payload); res.json({ data: payload, realtime: "published" }); }
  catch (error) { console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", service: "api", message: "Review committed but real-time publish failed", reviewId: data.id, error: error instanceof Error ? error.message : "Unknown error" })); res.setHeader("X-Review-Event", "unavailable"); res.json({ data: payload, realtime: "unavailable" }); }
}));
const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) { res.status(400).json({ error: { message: error.issues.map((i) => i.message).join(", "), code: "INVALID_INPUT" } }); return; }
  if (error instanceof ReviewNotFoundError) { res.status(404).json({ error: { message: error.message, code: "NOT_FOUND" } }); return; }
  console.error(JSON.stringify({ time: new Date().toISOString(), level: "error", service: "api", message: error instanceof Error ? error.message : "Unknown error" }));
  res.status(500).json({ error: { message: "Internal server error", code: "INTERNAL_ERROR" } });
};
app.use(errors);
const port = Number(process.env.API_PORT ?? 4000);
const server = app.listen(port, () => console.log(JSON.stringify({ time: new Date().toISOString(), level: "info", service: "api", message: `Listening on ${port}` })));
async function shutdown() { clearInterval(latestReviewRefreshTimer); clearInterval(searchKeywordPersistTimer); await new Promise<void>((resolve) => server.close(() => resolve())); await persistSearchKeywordCounts(redis).catch(() => undefined); await Promise.all([redis.quit(), prisma.$disconnect()]); process.exit(0); }
process.on("SIGTERM", shutdown); process.on("SIGINT", shutdown);
