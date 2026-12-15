export interface Review { id: string; title: string; content: string; createdAt: string; updatedAt: string }
export interface ReviewInput { title: string; content: string }
export interface ReviewsResponse { data: Review[]; pagination: { limit: number; offset: number; total: number } }
export const MAX_REVIEW_WORDS = 10_000;
export const MAX_REVIEW_CHARACTERS = 100_000;
export function countWords(value: string) { const trimmed=value.trim(); return trimmed ? trimmed.split(/\s+/u).length : 0; }
export interface ApiError { error: { message: string; code: string } }
export interface ServerToClientEvents {
  "review:created": (review: Review) => void;
  "review:updated": (review: Review) => void;
  "review:deleted": (payload: { id: string }) => void;
}
export interface ClientToServerEvents { "reviews:join": () => void }
export const REVIEW_EVENTS = ["review:created", "review:updated", "review:deleted"] as const;

export function upsertReview(reviews: Review[], review: Review): Review[] {
  return [review, ...reviews.filter((item) => item.id !== review.id)].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
export function replaceReview(reviews: Review[], review: Review): Review[] {
  return reviews.map((item) => item.id === review.id ? review : item);
}
export function removeReview(reviews: Review[], id: string): Review[] {
  return reviews.filter((item) => item.id !== id);
}
