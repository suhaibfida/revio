import { prisma } from "@live-reviews/database";
import type { ReviewInput } from "@live-reviews/shared";

export class ReviewNotFoundError extends Error {}
export const reviewService = {
  list: (limit: number, offset: number, query = "", sort = "newest", since?: Date) => {
    const where = {
      ...(query ? { OR: [
        { title: { contains: query, mode: "insensitive" as const } },
        { content: { contains: query, mode: "insensitive" as const } },
      ] } : {}),
      ...(since ? { createdAt: { gte: since } } : {}),
    };
    const orderBy = sort === "oldest"
      ? [{ createdAt: "asc" as const }, { id: "asc" as const }]
      : sort === "title"
        ? [{ title: "asc" as const }, { id: "asc" as const }]
        : [{ createdAt: "desc" as const }, { id: "desc" as const }];
    return prisma.$transaction([
      prisma.review.findMany({ where, orderBy, take: limit, skip: offset }),
      prisma.review.count({ where }),
    ]);
  },
  async get(id: string) {
    const review = await prisma.review.findUnique({ where: { id } });
    if (!review) throw new ReviewNotFoundError("Review not found");
    return review;
  },
  create: (input: ReviewInput) => prisma.review.create({ data: input }),
  async update(id: string, input: ReviewInput) {
    try { return await prisma.review.update({ where: { id }, data: input }); }
    catch (error) { if (isMissing(error)) throw new ReviewNotFoundError("Review not found"); throw error; }
  },
  async delete(id: string) {
    try { return await prisma.review.delete({ where: { id } }); }
    catch (error) { if (isMissing(error)) throw new ReviewNotFoundError("Review not found"); throw error; }
  },
};
function isMissing(error: unknown) { return typeof error === "object" && error !== null && "code" in error && error.code === "P2025"; }
