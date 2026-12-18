# Live Reviews

A small multi-user review board. People can add, edit, and remove reviews over HTTP; connected browsers receive committed changes through Redis and a separate Socket.IO service.
<img width="1563" height="982" alt="Untitled-2026-10-17-1238" src="https://github.com/user-attachments/assets/b0f6448b-eb8b-4f5f-8b89-cde149026a70" />
<img width="1286" height="603" alt="image" src="https://github.com/user-attachments/assets/73d803cf-fad8-453e-b512-65c9c8900e8f" />
<img width="1177" height="517" alt="image" src="https://github.com/user-attachments/assets/68ef123f-a4de-441c-8913-be7cf024d35e" />
<img width="1312" height="591" alt="image" src="https://github.com/user-attachments/assets/596dd9e5-8577-4af8-8145-7796674b62df" />
<img width="1193" height="557" alt="image" src="https://github.com/user-attachments/assets/025b47a5-b5c4-4fc1-a523-615ed2729fc7" />
<img width="1217" height="540" alt="image" src="https://github.com/user-attachments/assets/12cb6da7-6912-45d2-a064-114f3d4dd310" />









## Assignment and current state

The supplied brief asks for a TypeScript Turborepo/pnpm monorepo with React/Vite, Express, Neon/PostgreSQL/Prisma, Redis, Socket.IO, and deployment scaffolding for AWS and Cloudflare. This repository started with only a placeholder package manifest and no original assignment README. The implementation below covers application code and deployment templates; cloud account provisioning and deployment require external credentials and resources.

## Architecture

### HTTP CRUD

```mermaid
flowchart LR
  Browser -->|REST| API[Express API]
  API -->|Prisma| Neon[(Neon PostgreSQL)]
  API --> Browser
```

### Commit to live event

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant P as Neon PostgreSQL
  participant R as Redis Pub/Sub
  participant W as Socket.IO service
  participant C as Connected clients
  B->>A: POST / PUT / DELETE
  A->>P: Commit write
  P-->>A: Success
  A->>R: Redis Emitter event
  R->>W: Adapter subscription
  W->>C: review:created / updated / deleted
```

**All reviews** initially gets its selected page from the API, which reads reviews from PostgreSQL (or its configured cache). Search, sort, date-filter, and page changes request the newly selected results from the API. Between those requests, Socket.IO events update the current in-memory results directly. Creating, editing, and deleting use the REST API; the API saves each change and publishes its event through Redis.

### Multiple instances and production

```mermaid
flowchart LR
  B[Browser] --> CF[Cloudflare DNS/CDN]
  CF --> S3[(Private S3 static origin)]
  B --> ALB[Application Load Balancer]
  ALB --> API1[API ECS Service]
  ALB --> WS1[WebSocket ECS Service]
  API1 --> N[(Neon pooled PostgreSQL)]
  API1 --> R[(ElastiCache Redis)]
  WS1 --> R
  API1 --> ECR[ECR images]
  WS1 --> ECR
  API1 --> CW[CloudWatch]
  WS1 --> CW
```

The same Redis adapter channel lets separate Socket.IO processes broadcast to each other's connections. Redis Pub/Sub is not durable: on socket reconnection, the frontend reloads its list from the REST API. A transactional outbox is a future option if guaranteed event delivery becomes a requirement.

## Workspace

```text
apps/frontend       React, Vite, Router, REST and Socket.IO client
apps/api            Express CRUD API, validation, Redis Emitter, rate limits
apps/websocket      Independent Socket.IO server and Redis Adapter
packages/database   Prisma schema/client for Neon PostgreSQL
packages/shared     Review and socket event types
infrastructure/     Docker, local Compose, AWS deployment notes
.github/workflows   Frontend, API and WebSocket build/deploy workflows
```

## Local setup

Requirements: Node 22, pnpm 9, Redis 7, and PostgreSQL (or a Neon database). Local `.env` files are provided with sample localhost PostgreSQL values; these are not real credentials. Replace them with your database settings before using the API. Keep `DATABASE_URL` as Neon’s pooled runtime URL and `DIRECT_URL` as its direct migration URL in production. Never put either in the frontend.

```sh
corepack enable
pnpm install
pnpm --filter @live-reviews/database db:generate
pnpm --filter @live-reviews/database db:migrate
pnpm db:seed
```

The seed command inserts three fictional demo reviews and is safe to rerun. It requires a reachable PostgreSQL database and applied migrations.

To run the frontend, API, WebSocket service, and Redis in Docker, copy `apps/api/.env.example` to `apps/api/.env` and `apps/websocket/.env.example` to `apps/websocket/.env`. Set reachable PostgreSQL `DATABASE_URL` and `DIRECT_URL` values in `apps/api/.env`, then run:

```sh
docker compose -f infrastructure/docker/docker-compose.yml up --build
```

Open `http://localhost:5173`. Vite runs in development mode in the frontend container, with the repository mounted so source changes are picked up. Its browser requests use the host ports `4000` and `4001`. PostgreSQL is not included in Compose, so use Neon or a PostgreSQL instance reachable from Docker. If PostgreSQL runs on your laptop, use `host.docker.internal` in its connection URLs instead of `localhost`. Stop the stack with `Ctrl+C` or `docker compose -f infrastructure/docker/docker-compose.yml down`.

For development without Docker Compose, run Redis and each app in its own terminal:

```sh
pnpm --filter @live-reviews/api dev
pnpm --filter @live-reviews/websocket dev
pnpm --filter @live-reviews/frontend dev
```

Open `http://localhost:5173`. API health is `/health` and `/ready`; Socket.IO health is on port 4001 `/health`. The default app is shared and unauthenticated, matching the assignment’s all-users-can-view premise. Before exposing it to the public, add a real authentication policy if review authorship/access control is required.

### Environment

| Variable | Used by | Purpose |
|---|---|---|
| `DATABASE_URL` | API / Prisma | Neon pooled PostgreSQL runtime connection |
| `DIRECT_URL` | Prisma CLI | Neon direct connection for migrations |
| `REDIS_URL` | API and websocket | Redis connection; local default is `redis://localhost:6379` |
| `POPULAR_KEYWORD_DISPLAY_LIMIT` | API | Popular search response size (10) |
| `API_PORT`, `WS_PORT` | Services | HTTP ports, defaults 4000 and 4001 |
| `CORS_ORIGINS` | Services | Comma-separated permitted browser origins |
| `VITE_API_URL`, `VITE_WS_URL` | Frontend build | Public API and Socket.IO listener URLs |
| `AWS_REGION`, `ECR_*`, `S3_BUCKET` | Deploy workflows | AWS destination configuration |
| `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN` | Frontend workflow | Cache purge; token needs zone cache purge scope |

## Database

The Prisma `Review` model has `id`, `title`, `content`, `createdAt`, and `updatedAt`. Apply schema migrations with `pnpm --filter @live-reviews/database db:migrate`; create a new migration during development with `pnpm --filter @live-reviews/database exec prisma migrate dev --name <name>`. Prisma Client is a process singleton. Database writes commit before the API emits a Redis event. List pagination is `limit` (1–100, default 50) and `offset`; results are newest first.

## API and events

All success responses wrap results in `data`; errors use `{ "error": { "message", "code" } }`.

| Method | Path | Result |
|---|---|---|
| GET | `/api/reviews?limit=50&offset=0` | Paginated list |
| GET | `/api/reviews/:id` | One review |
| POST | `/api/reviews` | Create, returns 201 |
| PUT | `/api/reviews/:id` | Replace title/content |
| DELETE | `/api/reviews/:id` | Delete, returns deleted ID |
| GET | `/api/search/popular` | Top tracked keywords and search counts |
| GET | `/health`, `/ready` | Liveness / Redis readiness |

Titles are trimmed and limited to 160 characters; content is trimmed, limited to 10,000 words, and capped at 100,000 characters. Missing IDs return 404, invalid inputs return 400. Redis-backed limits are 120 requests/minute overall and 20 write requests/minute. Redis errors are logged; API writes can still commit if Redis is temporarily unavailable, but their live notification may be missed (REST reconciliation repairs state on reload/reconnect). For durable notification delivery, consider a transactional outbox.

The API emits `review:created` and `review:updated` with a full review, and `review:deleted` with `{ id }`. Responses include `realtime: "published"` or `"unavailable"`; a publish failure is logged and indicated in the response while preserving the committed CRUD result. All Reviews applies incoming events to reviews already in its current page; a created review is inserted on page 1 when it matches the active search and filters. If a client misses an event while disconnected, reloading the page fetches the current results again.

Redis is also the shared rate-limit store and Socket.IO transport. The newest 1,000 reviews are cached as a sorted ID index plus review records in Redis; the API warms this cache at startup and refreshes it after writes. Unfiltered newest-first pages inside those 1,000 reviews are served from Redis. Search terms are normalized and stop words and short terms are removed. Redis tracks up to 10,000 unique words and increments counts for repeated searches. The API snapshots those lifetime counts to PostgreSQL every 24 hours and on shutdown; PostgreSQL restores the counts if Redis is empty after a restart. `GET /api/search/popular` returns the top `POPULAR_KEYWORD_DISPLAY_LIMIT` terms (10). Results for popular single-word searches are cached as complete responses with no expiration, and review writes invalidate those caches; only the top 1,000 searched words are eligible, and Redis retains at most 1,000 such result caches. Individual non-recent review responses use `review:{id}` with a 300-second TTL. After a successful write, the API refreshes the recent-review cache and explicitly invalidates indexed popular-search keys, without scanning Redis. PostgreSQL remains authoritative.

## Build, typecheck, tests

```sh
pnpm turbo build --filter=frontend
pnpm turbo build --filter=api
pnpm turbo build --filter=websocket
pnpm typecheck
pnpm test
```

## Docker

Set app environment files, then build the two independent runtime images from repository root:

```sh
docker build -f infrastructure/docker/Dockerfile.api -t live-reviews-api .
docker build -f infrastructure/docker/Dockerfile.websocket -t live-reviews-websocket .
docker compose -f infrastructure/docker/docker-compose.yml up --build
```

Compose starts local Redis plus API and websocket processes; Neon remains an external database. Containers run as non-root. Redis is intentionally unauthenticated only in local Compose.

## AWS, Cloudflare, CI/CD

See [infrastructure/aws/README.md](infrastructure/aws/README.md) for the deployment topology and manual resource setup. Cloudflare fronts the static site from an S3 origin; CloudFront and RDS are not used. API and websocket workflows build on PRs and deploy on pushes to `main`, assuming AWS via GitHub OIDC, pushing SHA-tagged ECR images, registering updated ECS task definitions, updating ECS services, and checking service health. Configure the listed repository variables, secret, ECS services and task definitions, and IAM roles. Runtime database/Redis secrets belong in Secrets Manager or SSM references in ECS task definitions, not CI or image layers.

The frontend workflow syncs hashed assets with long caching and `index.html` with no-cache headers. Configure S3 SPA fallback and Cloudflare origin/TLS/cache behavior as described in the AWS guide. AWS/Cloudflare resources and deployment have not been provisioned from this repo.

## Known limitations

- No user identity or authentication is in the brief’s shared-review model; all connected users can view and mutate all reviews.
- Redis Pub/Sub notifications are best effort; there is no outbox.
- Automated behavioral tests require a disposable Neon database and Redis; workflows currently run install, type checks and builds, not cloud-backed integration tests.
- S3 private origin access and ALB/ECS/ElastiCache/IAM resources require manual AWS setup.
