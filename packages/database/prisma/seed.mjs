import dotenv from "dotenv";
import { PrismaClient } from "../src/generated/client/index.js";

dotenv.config({ path: new URL("../.env", import.meta.url) });
const prisma = new PrismaClient();
const samples = [
  {
    id: "demo-review-welcome",
    title: "A lovely place to slow down",
    content: "The whole experience felt thoughtful, from the warm welcome to the little details. I left in a better mood than I arrived.",
  },
  {
    id: "demo-review-easy",
    title: "Simple, clear, and easy to use",
    content: "Everything was straightforward and I could find what I needed right away. It made the process feel refreshingly painless.",
  },
  {
    id: "demo-review-small-touch",
    title: "The small touches made it memorable",
    content: "It is clear that someone cared about the details. Friendly service and a calm atmosphere made this stand out for me.",
  },
];

try {
  for (const sample of samples) {
    await prisma.review.upsert({ where: { id: sample.id }, create: sample, update: { title: sample.title, content: sample.content } });
  }
  console.log(`Seeded ${samples.length} demo reviews (safe to run again).`);
} finally {
  await prisma.$disconnect();
}
