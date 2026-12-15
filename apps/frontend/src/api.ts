import type { Review, ReviewInput, ReviewsResponse } from "@live-reviews/shared";
const base = (import.meta.env.VITE_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${base}${path}`, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error?.message ?? `Request failed (${response.status})`);
  return body;
}
export async function listReviews() { return (await request<ReviewsResponse>("/api/reviews?limit=100")).data; }
export async function searchReviews({query,sort,period,limit,offset}:{query:string;sort:string;period:string;limit:number;offset:number}) {
  const params = new URLSearchParams({ q: query, sort, period, limit: String(limit), offset: String(offset) });
  return request<ReviewsResponse>(`/api/reviews?${params}`);
}
export async function getReview(id: string) { return (await request<{data: Review}>(`/api/reviews/${encodeURIComponent(id)}`)).data; }
export async function createReview(input: ReviewInput) { return (await request<{data: Review}>("/api/reviews", {method:"POST",body:JSON.stringify(input)})).data; }
export async function updateReview(id: string,input: ReviewInput) { return (await request<{data: Review}>(`/api/reviews/${encodeURIComponent(id)}`,{method:"PUT",body:JSON.stringify(input)})).data; }
export async function deleteReview(id: string) { return request<{data:{id:string}}>(`/api/reviews/${encodeURIComponent(id)}`,{method:"DELETE"}); }
export async function getPopularSearches() { return request<{keywords:{keyword:string;count:number}[]}>("/api/search/popular"); }
