import { cpSync, existsSync, mkdirSync } from "node:fs";
const source = new URL("../src/generated/client", import.meta.url);
const destination = new URL("../dist/generated/client", import.meta.url);
if (!existsSync(source)) throw new Error("Prisma client is missing; run the db:generate script first.");
mkdirSync(new URL("../dist/generated", import.meta.url), { recursive: true });
cpSync(source, destination, { recursive: true, force: true });
