import { createClient } from "redis";
import { prisma } from "@live-reviews/database";

type RedisInstance = ReturnType<typeof createClient>;
type ReviewCacheRecord = { id: string; title: string; content: string; createdAt: Date | string; updatedAt: Date | string };

const stopWords = new Set(["the", "is", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "at", "by", "it", "this", "that"]);
const intEnv = (key: string, fallback: number) => Math.max(1, Number.parseInt(process.env[key] ?? "", 10) || fallback);
export const normalizeKeywords = (query: string) => [...new Set(query.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter((word) => word.length > 1 && !stopWords.has(word)).map((word) => word.slice(0, 80)))];
const keywordCountsKey = "search:keywords:counts:v2";
const maxKeywords = 10_000;
export const POPULAR_SEARCH_CACHE_SIZE = 1_000;
const entityTtl = 300;

export async function loadSearchKeywordCounts(redis: RedisInstance) {
  const keywords = await prisma.searchKeyword.findMany({ orderBy: [{ count: "desc" }, { keyword: "asc" }], take: maxKeywords });
  if (keywords.length) {
    const args = keywords.flatMap(({ keyword, count }) => [keyword, String(count)]);
    await redis.eval(`for i=1,#ARGV,2 do local old=redis.call('ZSCORE',KEYS[1],ARGV[i]); local value=tonumber(ARGV[i+1]); if not old or tonumber(old)<value then redis.call('ZADD',KEYS[1],value,ARGV[i]) end end; redis.call('ZREMRANGEBYRANK',KEYS[1],0,-10001); return 1`, { keys: [keywordCountsKey], arguments: args });
  }
}

export async function persistSearchKeywordCounts(redis: RedisInstance) {
  const entries = await redis.zRangeWithScores(keywordCountsKey, 0, -1);
  for (let start = 0; start < entries.length; start += 100) {
    const batch = entries.slice(start, start + 100);
    await prisma.$transaction(batch.map(({ value: keyword, score }) => prisma.searchKeyword.upsert({
      where: { keyword },
      create: { keyword, count: Math.min(2_147_483_647, Math.floor(score)) },
      update: { count: Math.min(2_147_483_647, Math.floor(score)) },
    })));
  }
}

export async function trackQuery(redis: RedisInstance, query: string) {
  const words = normalizeKeywords(query);
  if (!words.length) return;
  for (const word of words) {
    await redis.eval(`local score=redis.call('ZSCORE',KEYS[1],ARGV[1]); if not score and redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[2]) then return 0 end; local count=redis.call('ZINCRBY',KEYS[1],1,ARGV[1]); if redis.call('ZSCORE',KEYS[2],ARGV[1]) then redis.call('ZADD',KEYS[2],count,ARGV[1]); local size=redis.call('ZCARD',KEYS[2]); if size>tonumber(ARGV[3]) then local evicted=redis.call('ZRANGE',KEYS[2],0,size-tonumber(ARGV[3])-1); for _,term in ipairs(evicted) do redis.call('DEL','reviews:popular:v2:'..term); redis.call('ZREM',KEYS[2],term) end end end; return 1`, { keys: [keywordCountsKey, "reviews:popular:cache:index"], arguments: [word, String(maxKeywords), String(POPULAR_SEARCH_CACHE_SIZE)] }).catch(() => undefined);
  }
}

export async function isPopularSearchKeyword(redis: RedisInstance, keyword: string) {
  const rank = await redis.zRevRank(keywordCountsKey, keyword).catch(() => null);
  return rank !== null && rank < POPULAR_SEARCH_CACHE_SIZE;
}

export async function popularKeywords(redis: RedisInstance) {
  const result = await redis.sendCommand(["ZREVRANGE", keywordCountsKey, "0", String(intEnv("POPULAR_KEYWORD_DISPLAY_LIMIT", 10) - 1), "WITHSCORES"]) as string[];
  return Array.from({ length: Math.floor(result.length / 2) }, (_, i) => ({ keyword: result[i * 2], count: Number(result[i * 2 + 1]) }));
}

export const popularSearchCacheKey = (keyword: string) => `reviews:popular:v2:${keyword}`;
export async function getCachedPopularSearchResults(redis: RedisInstance, keyword: string) {
  const cached = await redis.get(popularSearchCacheKey(keyword));
  if (!cached) return null;
  try { return JSON.parse(cached) as { data: ReviewCacheRecord[]; total: number }; }
  catch { await redis.del(popularSearchCacheKey(keyword)); return null; }
}
export async function cachePopularSearchResults(redis: RedisInstance, keyword: string, data: ReviewCacheRecord[], total: number) {
  const key = popularSearchCacheKey(keyword);
  await redis.set(key, JSON.stringify({ data, total }));
  const count = await redis.zScore(keywordCountsKey, keyword) ?? 0;
  await redis.zAdd("reviews:popular:cache:index", { score: count, value: keyword });
  const evicted = await redis.zRange("reviews:popular:cache:index", 0, -POPULAR_SEARCH_CACHE_SIZE - 1);
  if (evicted.length) {
    await redis.del(evicted.map(popularSearchCacheKey));
    await redis.zRem("reviews:popular:cache:index", evicted);
  }
}

export async function cacheReview(redis: RedisInstance, review: ReviewCacheRecord) {
  const isLatest = await redis.zScore("reviews:latest:ids:v1", review.id).catch(() => null);
  if (isLatest !== null) await redis.set(`review:${review.id}`, JSON.stringify(review));
  else await redis.set(`review:${review.id}`, JSON.stringify(review), { EX: entityTtl });
}
export async function invalidateReviewCaches(redis: RedisInstance) {
  const keywords = await redis.zRange("reviews:popular:cache:index", 0, -1).catch(() => [] as string[]);
  if (keywords.length) await redis.del(keywords.map(popularSearchCacheKey)).catch(() => undefined);
  await redis.del("reviews:popular:cache:index").catch(() => undefined);
}
