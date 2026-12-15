import { z } from "zod";
import { countWords, MAX_REVIEW_CHARACTERS, MAX_REVIEW_WORDS } from "@live-reviews/shared";

export const reviewInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(MAX_REVIEW_CHARACTERS).refine((content) => countWords(content) <= MAX_REVIEW_WORDS, `Review must be ${MAX_REVIEW_WORDS.toLocaleString()} words or fewer`),
}).strict();
export const reviewIdSchema = z.string().min(1).max(64);
