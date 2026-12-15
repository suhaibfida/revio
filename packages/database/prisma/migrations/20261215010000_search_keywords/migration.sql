CREATE TABLE "SearchKeyword" (
    "keyword" VARCHAR(80) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchKeyword_pkey" PRIMARY KEY ("keyword")
);

CREATE INDEX "SearchKeyword_count_idx" ON "SearchKeyword"("count");
