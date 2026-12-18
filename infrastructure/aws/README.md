# AWS and Cloudflare deployment

This repository provides containers and workflow templates; deployment is not performed from this workspace. Provision resources in the account first and populate GitHub variables/secrets.

## AWS topology

- S3 private bucket for Vite static assets. Keep the bucket private and use Cloudflare Origin Rules/Cloudflare Tunnel or a Cloudflare Worker origin fetch with scoped credentials; do not enable public writes. Configure SPA fallback to `/index.html`, immutable one-year caching for hashed assets, and `no-cache` for `index.html`.
- Cloudflare DNS proxy and TLS (Full/Strict) for the application domain, with cache rules for static assets and a purge by zone ID on frontend deployments. Provide `S3_BUCKET`, `CLOUDFLARE_ZONE_ID`, and `CLOUDFLARE_API_TOKEN` as GitHub variables/secrets.
- An ECS cluster with separate API and WebSocket services, task definitions, and ALB target groups with `/health` checks. Fargate or ECS on EC2 can be used. Use HTTPS listeners and a WebSocket listener/path; set ALB idle timeout to at least 120 seconds and deregistration delay to allow reconnects.
- ElastiCache Redis in private subnets with in-transit encryption and AUTH where supported. Restrict security groups to the API and websocket task security groups. Put Neon pooled `DATABASE_URL`, direct migration URL, and Redis secret in Secrets Manager or SSM, and reference them from the ECS task definitions.
- Two ECR repositories: `live-reviews-api` and `live-reviews-websocket`. CloudWatch log groups and alarms should cover target health, CPU, memory, 5xx, and Redis connectivity.
- GitHub Actions assumes a narrowly scoped deployment role using OIDC (`AWS_ROLE_ARN` secret). Grant it ECR push access to both repositories, ECS task-definition describe/register and service update/describe access, and `iam:PassRole` for the ECS task and execution roles used by the task definitions.

The API and websocket workflows require these GitHub repository variables: `AWS_ACCOUNT_ID`, `AWS_REGION`, `ECR_API_REPOSITORY`, `ECR_WS_REPOSITORY`, `ECS_CLUSTER`, `ECS_API_SERVICE`, `ECS_WS_SERVICE`, `ECS_API_TASK_DEFINITION`, `ECS_WS_TASK_DEFINITION`, `ECS_API_CONTAINER_NAME`, `ECS_WS_CONTAINER_NAME`, `API_HEALTH_URL`, and `WS_HEALTH_URL`. Set the `AWS_ROLE_ARN` repository secret to the IAM role ARN. The task-definition values may be family names or ARNs; container names must match the corresponding definitions. Configure each ECS service, task definition, networking, load balancer, runtime secret references, and task/execution roles in AWS before deploying. Runtime secrets stay in Secrets Manager or SSM and are never baked into images.

## Required manual resources

Create VPC/private subnets, ECS cluster and services, task and execution roles, ALB listeners and target groups, ElastiCache, ECR repos, CloudWatch log groups, and the IAM OIDC provider and deployment role. Establish DNS and TLS in Cloudflare. Ensure `/api` routes reach the API target group and the socket endpoint reaches the websocket target group. Use the API target group URL as `VITE_API_URL` and websocket listener URL as `VITE_WS_URL` during frontend build.
