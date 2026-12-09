# AWS and Cloudflare deployment

This repository provides containers and workflow templates; deployment is not performed from this workspace. Provision resources in the account first and populate GitHub variables/secrets.

## AWS topology

- S3 private bucket for Vite static assets. Keep the bucket private and use Cloudflare Origin Rules/Cloudflare Tunnel or a Cloudflare Worker origin fetch with scoped credentials; do not enable public writes. Configure SPA fallback to `/index.html`, immutable one-year caching for hashed assets, and `no-cache` for `index.html`.
- Cloudflare DNS proxy and TLS (Full/Strict) for the application domain, with cache rules for static assets and a purge by zone ID on frontend deployments. Provide `S3_BUCKET`, `CLOUDFLARE_ZONE_ID`, and `CLOUDFLARE_API_TOKEN` as GitHub variables/secrets.
- Separate EC2 Auto Scaling groups for API and WebSocket containers, separate ALB target groups and `/health` checks. Use HTTPS listeners and a WebSocket listener/path; set ALB idle timeout to at least 120 seconds and deregistration delay to allow reconnects.
- ElastiCache Redis in private subnets with in-transit encryption and AUTH where supported. Restrict security groups to API and websocket instance groups. Put Neon pooled `DATABASE_URL`, direct migration URL, and Redis secret in Secrets Manager or SSM.
- Two ECR repositories: `live-reviews-api` and `live-reviews-websocket`. CloudWatch log groups and alarms should cover target health, CPU, memory, 5xx, and Redis connectivity.
- GitHub Actions assumes a narrowly scoped deployment role using OIDC (`AWS_ROLE_ARN` secret). Limit it to ECR push, SSM deployment, and required S3 upload/invalidation operations. Configure the target instance SSM agent and deploy document/commands yourself.

The workflow files intentionally require repository variables for account IDs, role ARN, bucket, Cloudflare zone and endpoint URLs. Without those provisioned values they cannot deploy. API and websocket runtime secrets are supplied by the EC2/SSM deployment, never baked into images.

## Required manual resources

Create VPC/private subnets, ALB listeners and target groups, ASGs/launch templates, ElastiCache, ECR repos, CloudWatch groups, IAM OIDC role and SSM deployment document. Establish DNS and TLS in Cloudflare. Ensure `/api` routes reach API and the socket endpoint reaches the websocket target group. Use the API target group URL as `VITE_API_URL` and websocket listener URL as `VITE_WS_URL` during frontend build.
