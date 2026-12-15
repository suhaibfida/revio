import { createClient } from "redis";
import type { Review } from "@live-reviews/shared";
import { prisma } from "@live-reviews/database";

type RedisInstance = ReturnType<typeof createClient>;
const latestIdsKey = "reviews:latest:ids:v1";
const latestTotalKey = "reviews:latest:total:v1";
const latestVersionKey = "reviews:latest:version:v1";
export const LATEST_REVIEW_CACHE_SIZE = 1000;
export const LATEST_REVIEW_CACHE_TTL_SECONDS = 24 * 60 * 60;

export async function markLatestReviewCacheStale(redis: RedisInstance) {
  await redis.multi().incr(latestVersionKey).del(latestTotalKey).exec();
}

export async function refreshLatestReviewCache(redis: RedisInstance) {
  const version = await redis.get(latestVersionKey) ?? "0";
  const [reviews, total] = await prisma.$transaction([
    prisma.review.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: LATEST_REVIEW_CACHE_SIZE }),
    prisma.review.count(),
  ]);

  if (reviews.length) {
    const entities = redis.multi();
    for (const review of reviews) entities.set(`review:${review.id}`, JSON.stringify(review));
    await entities.exec();
  }

  const args = [version, String(total), String(reviews.length)];
  for (const review of reviews) args.push(String(new Date(review.createdAt).getTime()), review.id);
  const previousIds = await redis.eval(
    `local version=redis.call('GET',KEYS[3]) or '0';
     if version ~= ARGV[1] then return false end;
     local old=redis.call('ZRANGE',KEYS[1],0,-1);
     redis.call('DEL',KEYS[1]);
     local count=tonumber(ARGV[3]);
     for i=1,count do redis.call('ZADD',KEYS[1],ARGV[3+(i-1)*2+1],ARGV[3+(i-1)*2+2]) end;
     redis.call('SET',KEYS[2],ARGV[2],'EX',ARGV[4]);
     return old`,
    { keys: [latestIdsKey, latestTotalKey, latestVersionKey], arguments: [...args, String(LATEST_REVIEW_CACHE_TTL_SECONDS)] },
  ) as string[] | null;

  if (!previousIds) return false;
  const current = new Set(reviews.map((review) => review.id));
  const staleIds = previousIds.filter((id) => !current.has(id));
  if (staleIds.length) await redis.del(staleIds.map((id) => `review:${id}`));
  return true;
}

export async function getLatestReviewsFromCache(redis: RedisInstance, limit: number, offset: number) {
  const totalValue = await redis.get(latestTotalKey);
  if (totalValue === null) return null;
  const total = Number(totalValue);
  if (!Number.isSafeInteger(total) || total < 0) return null;
  const expected = Math.min(limit, Math.max(0, Math.min(total, LATEST_REVIEW_CACHE_SIZE) - offset));
  const ids = expected ? await redis.sendCommand(["ZREVRANGE", latestIdsKey, String(offset), String(offset + expected - 1)]) as string[] : [];
  if (ids.length !== expected) return null;
  const entities = ids.length ? await redis.mGet(ids.map((id) => `review:${id}`)) : [];
  if (entities.some((entity) => entity === null)) return null;
  try {
    return { data: entities.map((entity) => JSON.parse(entity!) as Review), total };
  } catch {
    return null;
  }
}
