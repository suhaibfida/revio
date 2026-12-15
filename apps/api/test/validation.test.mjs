import test from "node:test";
import assert from "node:assert/strict";
import { reviewInputSchema, reviewIdSchema } from "../dist/validation.js";

test("review input trims fields and accepts valid bounds", () => {
  assert.deepEqual(reviewInputSchema.parse({ title: " Nice ", content: " Helpful " }), { title: "Nice", content: "Helpful" });
});
test("review input rejects empty, overlong, and unexpected fields", () => {
  assert.equal(reviewInputSchema.safeParse({ title: " ", content: "x" }).success, false);
  assert.equal(reviewInputSchema.safeParse({ title: "x".repeat(161), content: "x" }).success, false);
  assert.equal(reviewInputSchema.safeParse({ title: "Title", content: "word ".repeat(10001) }).success, false);
  assert.equal(reviewInputSchema.safeParse({ title: "Title", content: "x".repeat(100001) }).success, false);
  assert.equal(reviewInputSchema.safeParse({ title: "Title", content: "Text", admin: true }).success, false);
});
test("review content accepts up to 10,000 words", () => {
  assert.equal(reviewInputSchema.safeParse({ title: "Title", content: "word ".repeat(10000) }).success, true);
});
test("review id validates length", () => {
  assert.equal(reviewIdSchema.safeParse("review_1").success, true);
  assert.equal(reviewIdSchema.safeParse("").success, false);
  assert.equal(reviewIdSchema.safeParse("x".repeat(65)).success, false);
});
