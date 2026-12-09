import { z } from "zod";

export const reviewInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(10000),
}).strict();
export const reviewIdSchema = z.string().min(1).max(64);
