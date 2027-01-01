# Ask Digi production improvements

This document lists the current setup, the issues in it, and the improvements for Newman University. Local development on a Mac with Colima can keep Docker Postgres and a local `.env`. Stage and production on AWS use the design below.

## 1. What the application is

Ask Digi is the portal students, staff, and admins sign in to. Digi stores users, password hashes, chats, room bookings, approvals, and the audit log in its own Postgres database.

Chat is answered by a separate Open WebUI server, which is the default runtime. Strands is an optional second runtime. An admin can switch runtime in Settings > AI connection. Users, chats, and bookings stay in Digi’s database either way.

When Open WebUI needs rooms, bookings, events, or memory, its tool modules call back to Digi. Caddy allows those calls only from the Open WebUI address, and the call must carry `PORTAL_INTERNAL_KEY`.

The course scheduler is optional. The portal Scheduling pages use `COURSE_SCHEDULING_DATABASE_URL`. The scheduler service uses the same URL.

People never receive Open WebUI accounts. Digi signs in to Open WebUI with three shared runtime accounts.

## 2. Current setup

The repository is a deployment package, not a release pipeline.

| Piece | Where it runs today |
|---|---|
| Caddy | Docker, HTTPS on ports 80 and 443 |
| Digi portal | Docker, port 3000, not published |
| Postgres 16 | Docker volume on the same host |
| Strands | Optional Compose profile |
| Course scheduler | Optional Compose profile |
| Open WebUI | Separate container or server |
| Images | Built by hand and stored as tarballs in git |
| Secrets | Host file `deployment/aws/.env` |
| Open WebUI connect | `python3 connect-owui.py` on the host |

An update today is `git pull`, `docker load`, and `docker compose up -d`.

On the local Mac, Colima runs the Digi stack. Open WebUI runs as `open-webui-local` on port 3001. The first Digi admin was created. Chat is not connected yet.

## 3. Issues with the current setup

### Release and testing

1. There is no CI. The repository has no GitHub workflows.
2. Portal tests call library functions and stub `fetch`. They do not start the portal, Postgres, or Open WebUI.
3. Scheduler tests that need a database skip unless `DATABASE_URL` points at real data. That data must not go into GitHub Actions.
4. There is no stage environment, no production approval, and no rollback to a previous image tag.
5. The committed portal image is documented as arm64, while the deploy guide names a `t3.medium`, which is x86_64. A Mac-built tarball may not run on that server.

### Data and secrets

6. Digi’s Postgres runs in a Docker volume on the application host. Users, password hashes, chats, and bookings live on that one disk.
7. Secrets sit in one host `.env` file: database passwords, `DIGI_SECRET_KEY`, `PORTAL_INTERNAL_KEY`, the Open WebUI admin token, runtime account passwords, and Microsoft mail secrets.
8. `DIGI_SECRET_KEY` encrypts the saved AI key. If it is lost, that key cannot be recovered. The current package does not put this secret in a managed store.
9. Backups are not part of the running system. The deploy guide leaves `pg_dump`, snapshots, and restore as later operator work.

### Access and runtime

10. The portal receives the Open WebUI admin API key as `OWUI_API_KEY`. Chat only needs the three runtime accounts. The admin key can manage Open WebUI.
11. `connect-owui.py` runs as host Python. It reads the full `.env` and writes runtime passwords back into that file.
12. Open WebUI tool calls depend on a public Digi URL and `OWUI_ALLOWED_IP`. If Open WebUI’s outbound address changes, tools fail.
13. Open WebUI is outside this package. Digi cannot chat on the default runtime without that server, a working model, and a working callback path.
14. One application host is a single point of failure. If that machine stops, the site stops.

### Local Mac only

15. Open WebUI has no admin API key, API keys are disabled, and no model id is set.
16. Open WebUI does not trust Caddy’s local certificate, so tool callbacks to `https://digi.local` will fail until the certificate is trusted.
17. Digi and Open WebUI are on different Docker networks. The portal reaches Open WebUI through the Mac.
18. Ports 80, 443, and 3001 are published on all interfaces.
19. This Mac has the standalone `docker-compose` program. `docker compose` is not available until the Compose plugin is linked.

## 4. Target production design

Stage and production each have their own hostname, secrets, and database. They do not share data.

- People reach Digi over HTTPS.
- Caddy, the portal, Strands, the scheduler, and the connect job run as containers.
- One RDS Postgres instance holds two databases: `digi` for the portal, and `course_scheduling` if scheduling is used. Each service has its own database user.
- Secrets Manager holds the secrets. Terraform creates RDS, Secrets Manager, networking, and the host role. Secret values are not stored in Terraform files or git.
- Open WebUI stays a separate server.
- GitHub builds images, runs tests, promotes a tag to stage, then promotes that same tag to production.
- Rollback redeploys the previous known-good tag. It does not rebuild an old commit on the server.

Local Colima keeps Docker Postgres and `.env`.

## 5. Improvements in detail

### 5.1 Pull request checks

Every pull request runs before merge:

- Portal: `npm ci`, `npm test`, and `npm run lint` in `deployment/image/portal`.
- Scheduler: unit tests in `course-scheduler/tests` that do not need a database.
- No image publish from a pull request.
- A failed check blocks merge.

### 5.2 Integration tests

Integration tests use synthetic data only.

- Start Postgres 16 in CI.
- Create the Digi roles and database the same way production will.
- Build the portal image, start it, and wait until `/login` returns 200. The image already runs migrations on start.
- Start the scheduler against a small checked-in fixture and test health, a rejected API key, and one schedule change.
- Keep the current Neon tests for local use. Mark them so CI does not run them.
- Do not put the Fall 2026 university file, Neon password, or student records into GitHub.

### 5.3 Image build and registry

On merge to `main`:

- Build the portal, course scheduler, Strands, and connect images.
- Publish multi-arch images, `linux/amd64` and `linux/arm64`, so a Mac build and an x86 server can both pull the right image.
- Tag each image with the git commit.
- Stop treating `deployment/image/digiworks-portal.tar.gz` and the scheduler tarball parts as the release path.

Suggested image names:

- `ghcr.io/digi-works/digiworks-portal`
- `ghcr.io/digi-works/course-scheduler`
- `ghcr.io/digi-works/digiworks-strands`
- `ghcr.io/digi-works/digi-connect`

### 5.4 Twice-daily stage build

Twice a day, for example 07:00 and 15:00 US Central:

- If `main` has no new commits since the last stage tag, stop.
- If it has new commits, run integration tests.
- If those tests pass, tag the images with a calendar tag such as `2026.12.29.1` and deploy that tag to stage.
- Stage uses its own RDS database, secrets, and hostname.

### 5.5 Promote to production

Production does not rebuild.

- A reviewer approves promotion of a stage tag that already passed stage.
- Production pulls that same tag.
- Production has its own RDS database, secrets, hostname, and Open WebUI allow-list.
- A failed stage check blocks promotion.

### 5.6 Rollback

- Keep the previous stage tag and the previous production tag.
- Rollback means deploying that previous tag to the same environment.
- Database migrations must stay backward compatible for one release, or the rollback plan must include a tested database restore.
- After rollback, check sign-in, Settings > AI connection, and one chat.

### 5.7 Terraform and one RDS instance

Terraform creates:

- The VPC placement and security groups
- One RDS Postgres instance, not publicly reachable
- Secrets Manager secrets, without the secret values in git
- The IAM role the application host uses to read those secrets
- Backup settings for RDS

On that RDS instance:

- Database `digi`, owned for migrations by `digi_owner`, used at runtime by `digi_app`
- `digi_app` stays unable to bypass row-level security
- Database `course_scheduling` only if scheduling is in scope, with its own user
- The portal uses `DIGI_DATABASE_URL` and `DIGI_MIGRATE_URL` pointed at RDS, with TLS
- The Docker Postgres container is not used in stage or production

The current init script `deployment/aws/init/01-init.sh` runs only when the Docker volume is first created. RDS needs the same roles, databases, and grants applied once.

Two RDS instances are not required. A second instance is only for later isolation.

### 5.8 Secrets Manager

Move these out of the host `.env` for stage and production:

- RDS passwords and connection URLs
- `DIGI_SECRET_KEY`
- `PORTAL_INTERNAL_KEY`
- Open WebUI URL, admin token, base model, and allowed callback address
- Runtime account emails and passwords, after the connect job creates them
- `STRANDS_RUNTIME_KEY`
- Scheduler API key and scheduling database URL
- Microsoft mail settings, if email is enabled

Each service receives only its own secrets:

- Portal: Digi database URLs, `DIGI_SECRET_KEY`, `PORTAL_INTERNAL_KEY`, runtime accounts, Strands URL and key, mail settings
- Scheduler: scheduling database URL and scheduler API key
- Strands: `STRANDS_RUNTIME_KEY`
- Connect job: Open WebUI URL, admin token, domain, and portal key

Create the secrets in Terraform. Put the values in with the AWS CLI or the console. Back up `DIGI_SECRET_KEY` apart from the application host.

### 5.9 Open WebUI admin key

Today Compose passes `OWUI_ADMIN_TOKEN` into the portal. Change that so:

- The portal uses only the runtime accounts for chat
- The connect job is the only process that uses the admin token
- The admin token is stored in Secrets Manager

### 5.10 Connect job in a container

Replace host `python3 connect-owui.py` with a container built from:

- `deployment/aws/connect-owui.py`
- `deployment/aws/scripts/create-digi.py`
- `deployment/aws/scripts/install-digi-tools.py`
- `deployment/aws/owui-tools/`

The container runs as a non-root user, publishes no port, and does not receive database passwords, `DIGI_SECRET_KEY`, or mail secrets. After it creates the runtime accounts, those passwords are written to Secrets Manager.

The server no longer needs host Python for this step. The promoted image tag is the tool version that gets installed.

### 5.11 Backups and restore

Before students use stage or production:

- Turn on RDS automated backups
- Keep a separate copy of `DIGI_SECRET_KEY`
- Restore into a scratch database and sign in once, to prove the backup works
- Record which image tag was running when the backup was taken

### 5.12 Host failure

The first production host can still be one machine, but it needs a replacement path: a known image tag, secrets from Secrets Manager, and RDS that survives the machine. A later step is a second application host behind a load balancer.

### 5.13 Open WebUI dependency

For each environment, record:

- Open WebUI URL
- The model id Digi is built on
- The outbound address Caddy must allow
- Who can create the admin API key

If that address changes, update the allow-list before expecting tool calls to work.

### 5.14 Local development, kept separate

Do not point the Mac stack at stage or production RDS.

To finish local chat only:

- Create an Open WebUI admin API key and enable API keys
- Set a working model id
- Trust Caddy’s local certificate in the browser and in the Open WebUI container
- Put the real key and model id in the local `.env`
- Run the connect step
- Sign in to Digi and ask a room-booking question

## 6. Order of work

1. Pull request unit tests and lint
2. Integration tests with synthetic Postgres data
3. Image build and registry publish from `main`
4. Twice-daily stage deploy of a tested tag
5. Production promotion of that same tag, with approval
6. Rollback to the previous tag
7. Terraform for one RDS instance, Secrets Manager, and networking
8. Point stage at RDS and Secrets Manager
9. Remove the Open WebUI admin key from the portal
10. Run connect as a container
11. Backup and restore test
12. Production cutover
13. Host replacement, then a second host if the university wants it

## 7. What stays the same

- People sign in only to Digi
- Open WebUI remains the default chat runtime until Strands is switched on
- Strands and the course scheduler stay optional
- Local Colima keeps Docker Postgres and `.env`
- Real university data stays out of GitHub Actions
