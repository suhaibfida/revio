CREATE TABLE "Review" (
    "id" TEXT NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "content" VARCHAR(10000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Review_createdAt_idx" ON "Review"("createdAt");
