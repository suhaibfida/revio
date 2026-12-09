import test from "node:test";
import assert from "node:assert/strict";
import { upsertReview, replaceReview, removeReview } from "../dist/index.js";
const review = (id, createdAt, title = id) => ({ id, title, content: "text", createdAt, updatedAt: createdAt });
test("created review upserts without duplicates and sorts newest first", () => {
  const old = review("old", "2024-01-01T00:00:00.000Z");
  const incoming = review("new", "2025-01-01T00:00:00.000Z");
  assert.deepEqual(upsertReview([old], incoming).map((item) => item.id), ["new", "old"]);
  assert.deepEqual(upsertReview([old], old).map((item) => item.id), ["old"]);
});
test("updated review replaces the matching entry", () => {
  const updated = review("one", "2025-01-01T00:00:00.000Z", "Changed");
  assert.equal(replaceReview([review("one", "2024-01-01T00:00:00.000Z")], updated)[0].title, "Changed");
});
test("deleted review removes by id", () => {
  assert.deepEqual(removeReview([review("a", "2024-01-01"), review("b", "2024-01-02")], "a").map((item) => item.id), ["b"]);
});
