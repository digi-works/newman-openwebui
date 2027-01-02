# Ask Digi: customer frontend, AWS deployment

What you are deploying: the Digi portal (sign-in, roles, chat, room booking, approvals, memory, booking emails and calendar invites), its own Postgres, and Caddy for HTTPS. **Not included:** Studio and Open WebUI itself. Optional services that only start when asked for: the course scheduler (`--profile scheduler`) and the Strands runtime (`--profile strands`, an alternative to Open WebUI). Digi connects to an Open WebUI that already exists.

```
people ──https──> Caddy ──> Digi portal ──> Postgres (this server)
                              │   ▲
          signs in as 3 shared│   │ tool calls (key + IP allow-list)
          runtime accounts    ▼   │
                         Open WebUI (separate instance) ──> model provider

 Digi portal ──https──> Microsoft Graph (optional: booking emails and calendar invites, sent from one mailbox)
```

## 0. What you need
- An AWS account, one **EC2** instance: Ubuntu 24.04, 2 vCPU / 4 GB RAM (t3.medium), 30 GB gp3 disk. Attach an **Elastic IP**.
- Security group: inbound **80** and **443** from anywhere, **22** from your admin IP only. Nothing else (Postgres is private inside Docker).
- A DNS name (`DIGI_DOMAIN`) with an **A record to the Elastic IP**. Caddy needs it to get the certificate.
- The Open WebUI instance: its https URL, an **admin API key**, its **public IP**, and at least one model already working in it.
- Open WebUI must be able to reach `https://DIGI_DOMAIN` (it calls Digi's tools there), and this server must be able to reach `OWUI_URL`.
- Optional, for emails: a Microsoft 365 mailbox to send from and an Entra app registration that may send as it (see **Room booking emails and calendar invites**). The server must reach `login.microsoftonline.com` and `graph.microsoft.com` (outbound https, allowed by default).

## 1. Prepare the server (once)
```bash
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 python3 git
sudo usermod -aG docker $USER      # log out and back in
```

## 2. Get the package and load the image
On the server (the repository is private: sign in with a GitHub account that has access, using a personal access token as the password):
```bash
git clone https://github.com/digi-works/newman-openwebui.git && cd newman-openwebui/deployment
docker load -i image/digiworks-portal.tar.gz        # prints: Loaded image: digiworks-portal:release
cd aws && cp .env.example .env && chmod 600 .env
```
(Using ECR instead: push the image, set `PORTAL_IMAGE` in `.env` to its URI and `aws ecr get-login-password | docker login ...`; skip `docker load`.)

## 3. Fill in `.env`
Open `.env` and set every value (comments explain each), including the Open WebUI ones: `OWUI_URL`, `OWUI_ADMIN_TOKEN` (an admin API key from Open WebUI > Settings > Account > API keys), `OWUI_ALLOWED_IP` and `OWUI_BASE_MODEL`. Step 4 will not start without them. Leave only the `OWUI_RUNTIME_*` lines empty; step 5 fills those in. The **Email** values are optional; leave them empty for now if you do not have them (see **Room booking emails and calendar invites**). Generate each secret with `openssl rand -base64 32` (one per line, all different). Keep a copy of **`DIGI_SECRET_KEY`** and the file somewhere safe that is not this server.

## 4. Start Digi and create the first Admin
```bash
docker compose up -d
docker compose run --rm portal node db/bootstrap-tenant.mjs
docker compose run --rm portal cat /data/first-admin.txt    # temporary password: copy it, then:
docker compose run --rm portal rm /data/first-admin.txt
```
Wait about a minute, then open `https://DIGI_DOMAIN` and sign in with `ADMIN_EMAIL` and that password (you must change it). The page loads now; chat will say the AI is not connected until step 5.

## 5. Connect to the new Open WebUI
1. Check the Open WebUI values you set in step 3: `OWUI_ADMIN_TOKEN`, `OWUI_URL`, `OWUI_ALLOWED_IP` (Open WebUI's public IP) and `OWUI_BASE_MODEL` (an id from its model list).
2. Make sure Open WebUI has a working model connection of its own (or save the provider key in Digi under Settings > AI connection, step 5).
3. Run, in this folder:
   ```bash
   python3 connect-owui.py
   ```
   It checks the token and the model, creates 3 shared runtime accounts (written into `.env` as `OWUI_RUNTIME_POOL`, with the first one also as `OWUI_RUNTIME_EMAIL`/`OWUI_RUNTIME_PASSWORD`), installs the six Digi tool modules in Open WebUI pointing at `https://DIGI_DOMAIN`, and creates the **Digi** model.
   To test only the address, the API key and the model first, without changing anything, run `python3 connect-owui.py --check`.
   Safe to re-run: Digi, its tools and their settings are left as they are in Open WebUI, so changes made there are kept (only the tools' portal address and key are corrected). To overwrite them with the versions in this repo, run `python3 connect-owui.py --reset`. For a normal update you do not need this step at all.
4. Apply it and reload Caddy's allow-list:
   ```bash
   docker compose up -d
   ```
5. In Digi: **Settings > AI connection**. Check Open WebUI shows healthy with 3 accounts; save the customer's AI key there if the provider needs one.
6. Test: sign in, open **New chat**, ask "Book me a study room tomorrow at 2pm". You should get the room form.

If something fails:
| Symptom | Cause / fix |
|---|---|
| `connect-owui.py`: "API key not recognised (401)" | Copy the whole `sk-...` key into `OWUI_ADMIN_TOKEN`; check `OWUI_URL` has no `/api` suffix |
| `connect-owui.py`: "not an admin (403)" or "refused the API key (403)" | Create the key while signed in as an admin; in Open WebUI turn on Admin Panel > Settings > General > Enable API Keys |
| `connect-owui.py`: "admin token rejected (403)" with a valid key | The server has the copy from before the Open WebUI 0.13 fix: `git pull`, then run it again |
| "model ... is not in that Open WebUI" | Set `OWUI_BASE_MODEL` to an id it prints |
| Chat answers but never calls tools | Open WebUI cannot reach `https://DIGI_DOMAIN/api/internal/...`: check DNS/firewall and that `OWUI_ALLOWED_IP` is the IP Open WebUI calls *from* (`docker compose logs caddy` shows 403s) |
| "AI connection" unhealthy | Server cannot reach `OWUI_URL`, or an account was deleted: re-run `connect-owui.py` |
| Nobody can sign in (e.g. the only Admin is locked out) | Reset the password from the server: see **Reset a password from the server** under section 6 |

## Room booking emails and calendar invites (optional)
Digi can email people about room bookings and send calendar invites, from one Microsoft 365 mailbox (`MAIL_FROM`). Once the `MS_*` and `MAIL_FROM` values are set, room booking emails are **on** as long as `BOOKING_MANAGER_EMAIL` is set too, and can be switched off with the switch in **Settings > Notifications**; the notification bell in Digi works either way.

**What happens when it is on**
- **New room request:** the room manager inbox gets an email with **Approve** and **Reject** buttons, and the requester gets "request received".
- **Approve / Reject:** each button opens a page in Digi where the manager adds a note and presses **Confirm decision**. Opening the link alone changes nothing (mail scanners open links too). The link works for 14 days and only while the request is still waiting. The decision is saved as the **Digi account with the manager's email address**, so that account must exist and be able to approve room requests (role **Staff** or **Admin**), and the usual rule applies: nobody decides their own request. Managers can still decide on the Bookings page as before.
- **Approved, declined, cancelled by someone else, replaced by a priority request, or expired:** the requester gets an email.
- **Calendar invites (always on once email is set up, no switch):** when someone asks Digi to schedule an event and invite people, Digi shows a confirmation card; after **Confirm**, everyone listed (and the person who asked) gets a real calendar invite with Yes / Maybe / No. Nothing is sent without that Confirm, and the person can stop it there. Replies go to the `MAIL_FROM` mailbox. This does not reserve a room.
- Emails are sent in the background and retried for a few minutes if Microsoft is briefly unavailable; each email goes out once. The last few results (sent or the error) are listed in Settings > Notifications.

**1. Microsoft (once, by your Microsoft 365 admin).** In the Microsoft Entra admin center:
1. Confirm the mailbox that will send exists and has an Exchange Online licence (a shared mailbox also works).
2. **App registrations > New registration**, single tenant, no redirect URI.
3. **API permissions > Add a permission > Microsoft Graph > Application permissions > Mail.Send**, then **Grant admin consent**. Digi needs nothing else (no Mail.Read).
4. **Certificates & secrets > New client secret**. Copy the **Value** at once, and note the expiry date: emails stop when it expires, so put a reminder in a calendar to make a new one before then.
5. Recommended: limit the app to that one mailbox with an Exchange **application access policy** (`New-ApplicationAccessPolicy -AccessRight RestrictAccess`), otherwise Mail.Send lets it send as anyone in the organisation.

**2. The server.** In `.env` set `MS_TENANT_ID`, `MS_CLIENT_ID` (both on the app's Overview page), `MS_CLIENT_SECRET` (the secret's Value), `MAIL_FROM` (the sending mailbox) and `BOOKING_MANAGER_EMAIL` (who receives new requests), then:
```bash
docker compose up -d
```

**3. Digi.** Sign in as an Admin or Staff member and open **Settings > Notifications**:
1. **Send me a test email**: it goes to your own address. If it fails, the message says what Microsoft answered (see the table below).
2. Check the **Room manager email**, and that the **Room booking email notifications** switch is on (green).
3. Make sure each room manager address has a Digi account with the Staff (or Admin) role: Settings > Users.
4. Try it: as a Student account, request a room. The manager should get the email within a few seconds; use **Reject** with a note and check the student gets "declined".

| In Settings > Notifications | Cause / fix |
|---|---|
| "Email is not set up on this server yet" | One of the four `MS_*`/`MAIL_FROM` values is empty in `.env`, or `docker compose up -d` was not run after setting them |
| `invalid_client` / "MS_CLIENT_SECRET is wrong or expired" | Make a new client secret in Entra, put its Value in `.env`, `docker compose up -d` |
| `ErrorAccessDenied` | Mail.Send is missing, admin consent was not granted, or an application access policy does not include `MAIL_FROM` |
| `ErrorInvalidUser` / `MailboxNotEnabledForRESTAPI` | `MAIL_FROM` is not a mailbox in that Microsoft tenant, or it has no Exchange Online licence |
| "No room manager email is set" | Enter one in Settings > Notifications |
| The manager's decision page says the address "needs an active Digi account that can approve" | Create that user in Settings > Users with the Staff role (same email address) |
| Emails arrive in junk | Ask the mail admin to allow `MAIL_FROM` for internal recipients; Microsoft signs them, so this is usually only the first few |

## Optional: copy rooms, events, classes and bookings from Supabase
Copies buildings, rooms, events, the class schedule (courses become events so rooms show as busy during classes) and room bookings from the Supabase pilot database (schema `newmann`) into Digi. Supabase is only read. Safe to re-run: rows already copied are skipped. Run it in this folder after step 4, using the Supabase **Session pooler** connection string (Supabase > Connect > Session pooler; the direct connection is IPv6 only and most AWS servers cannot reach it):
```bash
# 1. dry run: prints what it would copy and every row it would skip, writes nothing
docker compose run --rm -v "$PWD/scripts:/import:ro" -e SUPABASE_DB_URL='postgresql://...' portal node /import/import-supabase.mjs --dry-run
# 2. if the report looks right, the real copy (all or nothing)
docker compose run --rm -v "$PWD/scripts:/import:ro" -e SUPABASE_DB_URL='postgresql://...' portal node /import/import-supabase.mjs
```
Skipped rows are listed with the reason: a room whose building is missing, an occurrence without times, an archived event, or a booking that overlaps one already holding that room (approved bookings are copied first, so they win). Booking times are read as the university's local time.

## 6. Running it
- Logs: `docker compose logs -f portal`. Updates: see **Updating an existing deployment** below.
- Backup (daily, from cron): `docker compose exec -T postgres pg_dump -U postgres -Fc digi > digi-$(date +%F).dump`, then copy it off the server (S3). Also keep `.env`. Restore: `pg_restore -U postgres -d digi --clean`.
- Add users: Admin > Users in the portal. Rooms and roles are managed there too.

### Reset a password from the server
For when nobody can reset it in the portal, e.g. the only Admin is locked out (Staff cannot reset an Admin, and there is no forgot-password page). In this folder, keeping the **single quotes** around the password (otherwise the shell changes characters such as `$`):
```bash
docker compose run --rm -v "$PWD/scripts:/import:ro" -e EMAIL=admin@example.edu -e PASSWORD='the new password' portal node /import/reset-password.mjs
```
It prints `... now signs in with the password you set.` It also clears a "locked for 15 minutes" block, signs the account out everywhere and records the reset in the audit log. Leave out `PASSWORD` to set a random temporary one instead, which the person must change at first sign-in: it is written to the portal's data volume, read it with `docker compose run --rm portal sh -c 'cat /data/reset-password.txt && rm /data/reset-password.txt'`.

## Updating an existing deployment
Run from the `deployment/aws` folder. `.env` and the data volumes are never touched; database migrations run by themselves when the portal starts.

1. Get the new version:
   ```bash
   git pull
   ```
2. Load the new portal image and restart with it (this also applies any change to `docker-compose.yml`):
   ```bash
   docker load -i ../image/digiworks-portal.tar.gz
   docker compose up -d
   ```
   If the update changed `caddy/Caddyfile` (listed under **This update**), reload Caddy too; `up -d` does not notice a changed Caddyfile:
   ```bash
   docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile
   ```
3. If the update changed Digi's tool modules (listed under **This update** below), update just those in Open WebUI. Their name, access and settings there are kept:
   ```bash
   python3 connect-owui.py --update digi_rooms,digi_bookings
   ```
   Do not use `--reset` for an update: it overwrites Digi and all its tools with this repo's versions, undoing anything changed in Open WebUI.
4. If the update changed Digi's instructions (listed under **This update**), add the new lines by hand in Open WebUI > Workspace > Models > Digi > System prompt. `connect-owui.py` never changes the prompt of an existing Digi.
5. Check: sign in, open **Settings > AI connection** (Open WebUI should show as connected), and ask Digi a question in **New chat**.

### This update: Scheduler round 2, PR #16 (QA instance only)
This update has three parts, all in one portal image: the Timetable, Scheduler chat and "Did you know?" changes (below), the **Term data table** and the **Scheduler round 2 wording and layout** (the two "Earlier update" sections after this one). One deploy covers all three; the server only needs to be on the update before it (PR #15, the course scheduling Dashboard).

What changes on the server:
- **Portal image only** (`deployment/image/digiworks-portal.tar.gz`). The scheduler, Strands, Postgres and Caddy images stay as they are.
- **Two database migrations**, applied by the portal by itself when it starts (nothing to run by hand):
  - `0021_scheduler_names.sql`: renames permission text to "See the Scheduler". Roles and grants don't change.
  - `0022_did_you_know_per_role.sql`: adds `roles.show_did_you_know`, on for every role.
  - Both are additive, so the previous portal image still works with them if you roll back.
- **No change** to `.env`, `docker-compose.yml`, the Caddyfile, Digi's tool modules (no `connect-owui.py`) or Digi's instructions.

What's new (Portal image, NU-82 round 2):
- **Timetable** (NU-119 to NU-123):
  - Monday to Sunday always, 7am to 10pm with every hour labelled.
  - A **Week** picker: the whole term, or one week at a time with dates, so 8-week and partial-term classes show only in their weeks.
  - A class that meets at different times on different days is drawn at each day's own time.
  - **Export** offers PDF and Excel only. The PDF is titled by the room, instructor, subject or group, with the term under it, and without the exporter, the draft label, or the Enrolled, Changed and Problems columns.
- **Scheduler chat** (NU-125 to NU-127):
  - Keeps its place when you switch pages, refresh or lose the connection.
  - Sessions are listed under **Recent chats**. They're kept in the browser while the Scheduler chat is a preview.
  - **New chat** asks Digi or Scheduler chat.
- **Did you know?** (NU-91): Settings > Permissions has a per-role switch, Admin included.

**Steps.** On the QA server, in the `newman-openwebui/deployment/aws` folder, after PR #16 is merged into `feature/latest`:
1. Check you're on `feature/latest` and get the update. The pull downloads the new image file (about 90 MB).
   ```bash
   git branch --show-current          # should print: feature/latest
   git pull
   git log --oneline -1               # should show the PR #16 merge
   ```
2. Keep the running image, so you can roll back:
   ```bash
   docker tag digiworks-portal:release digiworks-portal:before-pr16
   ```
3. Load the new image:
   ```bash
   docker load -i ../image/digiworks-portal.tar.gz   # prints: Loaded image: digiworks-portal:release
   ```
4. Restart with the same profiles as before. Only the portal container is recreated:
   ```bash
   docker compose --profile scheduler --profile strands up -d
   ```
5. Check the migrations ran (give it about 30 seconds after the restart):
   ```bash
   docker compose logs portal | grep migrate
   # should show: migrate: applied 0021_scheduler_names.sql
   #              migrate: applied 0022_did_you_know_per_role.sql   (then "migrate: up to date" on later starts)
   docker compose ps                  # portal, scheduler, strands, postgres and caddy all "Up" (portal "healthy" after about a minute)
   ```
6. Check in the browser. Sign in as an Admin and check the following (chat and bookings work as before):
   - **Scheduler > Timetable**: the week shows Mon to Sun from 7:00am, and the **Week** dropdown next to the room lets you pick **Week 2**.
   - **Scheduler > Term data**: the table has separate Day, Start time and End time columns, and **Export** offers Excel, CSV and PDF.
   - **New chat** in the sidebar: it asks **Digi** or **Scheduler chat**.
   - **Settings > Permissions > Admin**: there's a **Show "Did you know?"** switch.

**Roll back**, if something is wrong. This puts back the previous portal; the two migrations can stay:
```bash
docker tag digiworks-portal:before-pr16 digiworks-portal:release
docker compose --profile scheduler --profile strands up -d
```
When everything works, you can remove the saved copy: `docker image rm digiworks-portal:before-pr16`.

### Earlier update: Term data table, sort, filter, views and export (QA instance only)
- Portal image, Scheduler > Term data > Classes (NU-82 round 2, NU-99 to NU-112):
  - Separate columns (Course, Number, Section, Title, Day, Start time, End time, Room, Instructor, Enrolled, Seat limit, Room type, Modality, Starts, Institute, Status); the default view shows Course, Number, Section, Day, Start time, End time, Room and Instructor.
  - A class that meets at different times on different days stays on one row, a line per day.
  - Click a header to sort, drag it to move the column; one **Filter** button for every column; **Columns** and **Views** (Default, Instructor, Room, and named views saved in the browser).
  - Comma-separated search (e.g. `NSG 4053, Smith, EH120`), and **Export** of the filtered table as Excel, CSV, or PDF with the Newman logo (new route `POST /api/scheduling/term/export`, needs "See the Scheduler").
- No database migration. Nothing to change in `.env`, `docker-compose.yml`, the Caddyfile, the tool modules or Digi's instructions; the scheduler and Strands images stay as they are. If the previous update is already in place, run:
  ```bash
  git pull
  docker load -i ../image/digiworks-portal.tar.gz
  docker compose --profile scheduler --profile strands up -d
  ```
  Check: sign in as an Admin, open **Scheduler > Term data > Classes**, search `HNRS 1004, ACCT 2113`, then **Export > PDF**.

### Earlier update: Scheduler round 2 feedback, wording and layout (QA instance only)
- Portal image, Scheduler section (NU-82 round 2):
  - Wording: "Course Scheduler" reads **Scheduler** (the AI page is **Scheduler chat**), "Issues" reads **Schedule Checks**, Instructor never Faculty, the Term data column "How" reads **Modality**, and no developer words on screen.
  - One button-style **Term** selector on Dashboard, Term data, Schedule Checks and Timetable; the term dropdown shows draft counts and **[Current Active Term]** / **[Current Planning Term]** from Newman's academic calendar. No breadcrumbs.
  - Dashboard: Term and Import term file side by side, then a compact **Plan next term** with hover text; a term with no file shows one line instead of a big box; the Flexible schedule percentage stays inside its tile.
  - Term data opens on the planning term (not the Dashboard's choice), its heading shows the term code (2026FA), and the "Imported from…" line is gone (it is in History).
  - Timetable opens on the draft marked final, else the term's starting point, now called **Original Rollover** for a rolled-over term.
- One small database migration (`0021_scheduler_names.sql`) runs by itself at start: it renames the permission text to **See the Scheduler**. Roles and grants don't change.
- Nothing to change in `.env`, `docker-compose.yml`, the Caddyfile, the tool modules or Digi's instructions; the scheduler and Strands images stay as they are. If the previous update is already in place, run:
  ```bash
  git pull
  docker load -i ../image/digiworks-portal.tar.gz
  docker compose --profile scheduler --profile strands up -d
  ```
  Check: sign in as an Admin, open **Scheduler > Dashboard** and the Term dropdown (Fall 2026 [Current Active Term], Spring 2027 [Current Planning Term]), then **Term data** (opens on Spring 2027).

### Earlier update: course scheduling Dashboard, Plan next term and History (QA instance only)
- Portal image, Scheduling section:
  - **Dashboard** (new first page): term picker, health over drafts, timetables list, and **Plan next term**, which rolls a timetable into a later term; the scheduler makes the first draft and fixes its clashes.
  - **Issues**: fixes are selected together and published as one draft; the bigger class in a clash is marked Priority; a **Needs review** list of classes with no or few students (under 5), which suggested fixes never move.
  - **Timetable**: hover shows room and building; Move offers only free instructor times, rooms by building with an Available / All filter, and names the class in a busy room.
  - **Term data**: a Starts filter by week, each class's dates, instructor load (full, can take more, over), "Flexible schedule" instead of "Arranged".
  - **History**: a Course scheduling tab listing imports, rollovers, drafts, edits and approvals.
  - No portal database migration in this update.
- Course scheduler image: new `/rollover` call (Plan next term) and the class in a busy room on Move. A rollover never changes shared rooms or instructors.
- Nothing to change in `.env`, `docker-compose.yml`, the Caddyfile, the tool modules or Digi's instructions; the Strands image stays as it is. If the previous update is already in place, run:
  ```bash
  git pull
  docker load -i ../image/digiworks-portal.tar.gz
  cat ../image/course-scheduler.tar.gz.part-* | docker load
  docker compose --profile scheduler --profile strands up -d
  ```
  Check: sign in as an Admin, open **Scheduling > Dashboard** for Fall 2026; press **Plan next term** and see the preview (the preview saves nothing; only **Roll over** creates the new term).

### Earlier update: complete event lists and campus time (QA instance only)
- Portal image, both runtimes:
  - Event and game lists include everything the search found: the AI is given the number found, told to leave none out, and searches again for each new events question (RT-05, reopened).
  - "This weekend" is Saturday and Sunday, worked out by Digi.
  - Event lists start with a line saying that times are campus time (US Central) and what time it is there now.
- Tool modules: `digi_events` 0.2.1 (gives the number of events found). Check in Open WebUI > Workspace > Tools that Digi Events shows version 0.2.1.
- Nothing to change in `.env`, `docker-compose.yml`, the Caddyfile or Digi's instructions; the scheduler and Strands images stay as they are. If the previous update is already in place, run:
  ```bash
  git pull
  docker load -i ../image/digiworks-portal.tar.gz
  docker compose --profile scheduler --profile strands up -d
  python3 connect-owui.py --update digi_events
  ```
  Check in a new chat: "List all the Newman Jets athletics fixtures this week, home or away" and "What's going on this week?".

### Earlier update: fixes from the AI runtime comparison (QA instance only)
- Portal image, both runtimes:
  - "This week" is today to Sunday and "next week" Monday to Sunday, worked out by Digi and given to the AI with every weekday, so dates and weekdays are right; an event search without an end date covers 7 days, not 8 (RT-03, RT-04, RT-09).
  - Questions about the Jets, games or fixtures find the athletics events instead of answering "no events" (RT-05).
  - Digi and every worker politely decline off-topic requests such as writing code (RT-06).
  - "Which rooms are free tomorrow at 2pm?" is answered at once for one hour and any size, saying what was assumed, instead of asking for an end time (RT-07).
  - Lists of what is on leave out events that have already ended.
- Tool modules: `digi_rooms` 0.5.1 (check_room_availability uses one hour when no end time is given). Run step 3 with `--update digi_rooms`. Check in Open WebUI > Workspace > Tools that Digi Rooms shows version 0.5.1.
- Digi's instructions (step 4), in Open WebUI > Workspace > Models > Digi > System prompt:
  - Under "Room requests", change the end of the check_room_availability line from `(ask for the end time if they did not give one).` to `(if they gave no end time, use one hour from the start and say so).`
  - Add this line under "Room requests", after "Never say a room is booked…":
    > - When someone asks which rooms are free at a time, without wanting to book yet, call find_available_rooms right away instead of asking questions: use "Room availability" as the purpose, one hour from the start if they gave no end time, and 1 person if they gave no group size. Say in one short sentence what you assumed.
- Nothing to change in `.env`, `docker-compose.yml` or the Caddyfile; the scheduler and Strands images stay as they are. Run:
  ```bash
  git pull
  docker load -i ../image/digiworks-portal.tar.gz
  docker compose --profile scheduler --profile strands up -d
  python3 connect-owui.py --update digi_rooms
  ```
  Then make the two prompt changes above. Check: ask Digi "What events are on this week?" (today to Sunday) and "Which rooms are available tomorrow at 2pm?" (a list, not a question).

### Earlier update: Strands answers like Open WebUI (QA instance only)
- Portal image only. On Strands, Digi now has the same tools, answers and instructions as on Open WebUI: campus events, calendar invites, checking one named room, and looking a room up by name. Open WebUI is not changed.
- Nothing to change in `.env`, `docker-compose.yml`, the Caddyfile, Open WebUI, the tool modules or Digi's instructions; the scheduler and Strands images stay as they are. Run:
  ```bash
  git pull
  docker load -i ../image/digiworks-portal.tar.gz
  docker compose --profile scheduler --profile strands up -d
  ```
  (or plain `docker compose up -d` if `.env` has `COMPOSE_PROFILES=scheduler,strands`). Check: sign in and ask Digi a question in **New chat**.

### Earlier update: course scheduling Part 2 and the Strands runtime (QA instance only)
**QA instance only. Do not deploy this update to production until QA has signed it off.** Full steps and checks: [`QA-UPDATE.md`](QA-UPDATE.md).
- Portal image: Scheduling gets the **Term data** page (import Newman's term file with a preview; Classes, Rooms and Instructors tabs), **Try** and **Apply** for suggested fixes, a redesigned **Timetable**, and **Export** (PDF, Excel, Word, CSV, Calendar; one view, everything, or several at once as a zip). No portal database migration.
- New images: `../image/course-scheduler.tar.gz.part-aa` and `part-ab` (load with `cat ../image/course-scheduler.tar.gz.part-* | docker load`; split because GitHub refuses files over 100 MB) and `../image/strands-runtime.tar.gz`.
- `docker-compose.yml`: adds the `strands` service (only starts with `--profile strands`) and passes `STRANDS_RUNTIME_KEY` to the portal.
- `.env`: `SCHEDULER_URL=http://scheduler:8090`, `SCHEDULER_API_KEY`, `STRANDS_RUNTIME_URL=http://strands:8000`, `STRANDS_RUNTIME_KEY` (make each key with `openssl rand -hex 32`). Start with `docker compose --profile scheduler --profile strands up -d`, and use both flags on every later `up -d`.
- Open WebUI stays the default runtime; an Admin switches to Strands (and back) in **Settings > AI connection**.

### Earlier update: course scheduling, Version 1 (QA instance only)
**QA instance only. Do not deploy this update to production until QA has signed it off.**
- Portal image: a new **Scheduling** section, read only. **Issues** lists the course scheduler's checks on the Fall 2026 timetable (room and instructor clashes, capacity, availability) with checked suggested fixes; **Timetable** shows a timetable as a week; **Download for Excel** saves the timetable on screen as a CSV. Two small database migrations (`0019_course_scheduling.sql`, `0020_course_scheduling_manage.sql`, the new permissions) run by themselves at start. Admins see Scheduling at once; other roles need **See course scheduling** ticked in Settings > Permissions.
- `.env`: set `COURSE_SCHEDULING_DATABASE_URL` (the course scheduler's Neon database; ask DigiWorks for it, and keep it private). Empty means the Scheduling page says it is not connected and nothing else changes. Leave `SCHEDULER_URL` and `SCHEDULER_API_KEY` empty: the scheduler service (Generate draft) stays off for this version.
- `docker-compose.yml`: passes those values to the portal, and adds the `scheduler` service, which only starts with `--profile scheduler`, so a plain `docker compose up -d` does not start it.
- Nothing to change in the Caddyfile, Open WebUI, the tool modules or Digi's instructions: copy the new `docker-compose.yml`, add the `.env` line, then run steps 1, 2 and 5. Check: sign in as an Admin and open **Scheduling**; Issues and Timetable show Fall 2026, and **Download for Excel** saves a CSV.

### Earlier update: chats work again on Open WebUI 0.13
- Portal image: every chat answered "The AI service could not answer (404)" (earlier "(400)") on Open WebUI 0.13. Open WebUI 0.13 refuses a message whose chat it has not saved, and the portal sent its own chat number without saving a chat there first. The portal now opens a chat in Open WebUI for each message, sends the message with that chat's number, and deletes the chat afterwards, so the runtime accounts do not fill up with chats. Nothing to change in `.env`, the Caddyfile, Open WebUI or the tool modules: run steps 1, 2 and 5. Check: a question in **New chat** gets an answer instead of the 404.

### Earlier update: Admins approve their own requests, security headers
- Portal image: **Forgot password?** on the sign-in page opens `/forgot-password`. Someone enters their email and Digi emails them a link (`/reset-password`) to choose a new password; it works once, for 30 minutes, signs them out everywhere and lifts a lock from too many attempts. The page says the same whether or not the address has an account, and asking is limited to 3 links per address per 15 minutes. It uses the same email settings as room booking emails (`MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MAIL_FROM`); on a server without them the page says to ask an Admin, as before. The link uses `PUBLIC_URL` when set, otherwise `https://DIGI_DOMAIN`. One small database migration (`0018_password_resets.sql`) runs by itself at start (QA DEF-30).
- Portal image: Admins can approve or decline their own room requests; other roles can once an Admin turns on **Approve own requests** for them in Settings > Permissions (migration `0017_approve_own_bookings.sql` runs by itself at start). The portal now sends `Strict-Transport-Security` and `Content-Security-Policy` itself (QA DEF-06) and no longer sends `X-Powered-By: Next.js` (QA DEF-08). It also answers `/robots.txt` itself in plain text (`User-agent: *` / `Disallow: /`) and `/sitemap.xml` with a plain 404, instead of the 12 KB HTML 404 page, the same answers as the Caddyfile (QA DEF-09).
- `Caddyfile`: drops Caddy's `Via: 1.1 Caddy` header and any `Server` header (QA DEF-08). It has moved to `caddy/Caddyfile`, and `docker-compose.yml` now mounts the `caddy` folder instead of the single file. With the old file mount, Caddy kept reading the Caddyfile from before `git pull` (git replaces the file, the mount stays on the old one), so a reload changed nothing and none of the earlier Caddyfile fixes (`/robots.txt`, `/sitemap.xml`, JSON API errors, 421, 501) reached the server. Step 2's `docker compose up -d` recreates Caddy with the new mount, so this time no separate reload is needed, and later reloads work. Check:
  ```bash
  curl -sI https://your.domain/login | grep -iE 'strict-transport|content-security|via|powered'
  ```
  Expected: the first two lines only. Also `curl -s https://your.domain/robots.txt` answers `User-agent: *` / `Disallow: /` in plain text.
- `Caddyfile`: a request for any other Host is refused with `421 Misdirected Request` on plain HTTP too. Before, port 80 redirected it to `https://<that host>` (QA DEF-46); the site's own address still goes to HTTPS. Over HTTPS, `strict_sni_host` (already in the file) now takes effect with the mount fix above. Check:
  ```bash
  curl -si -H 'Host: evil.example.com' https://your.domain/login | head -1   # HTTP/2 421
  curl -si -H 'Host: evil.example.com' http://your.domain/login | head -1    # HTTP/1.1 421 Misdirected Request
  curl -si http://your.domain/login | grep -i '^location'                     # https://your.domain/login
  ```
- Tool modules: `digi_bookings` 0.5.0 (`list_bookings` says who requested each booking, finds a booking by its reference on any date, and without a date also lists requests still waiting whose day has passed, so Digi no longer says a person's own waiting request does not exist, QA DEF-61). Run step 3 with `--update digi_bookings`. Check in Open WebUI > Workspace > Tools that Digi Bookings shows version 0.5.0.
- If Digi answers that it "could not tell who is asking" for every tool, the portal log says why: `docker compose logs portal | grep 'tool gateway'`.

### Earlier update: Digi can answer questions about campus events
- Portal image: a new read-only tool, `events.search`, looks up the events imported into Digi by date or name (campus time; classes only when asked). Anyone who can use Digi may use it, Faculty and Students included. Faculty booking access is unchanged: they request, view, change and cancel their own bookings, and cannot see other people's or approve. One small database migration (`0016_events_search.sql`) runs by itself at start.
- Tool modules: `digi_events` (new `search_events`). Run step 3 with `--update digi_events`.
- Digi's instructions: add this section above "Calendar invites" (step 4):
  > Campus events (you have a tool for this)
  > - When someone asks what is happening on campus, about an event, or about a game day, call search_events with the dates and any name words they gave, and answer only from what it returns.
  > - If it finds nothing, say Digi has no events listed for those dates and suggest Student Life (events) or Athletics (games).
- Answers come only from the imported events; if the Supabase import has not been run, Digi says none are listed.

### Earlier update: same room form everywhere, booking email fixes
- Portal image:
  - The **Request a room** page (Bookings > + Request a room) now has the same form as the one Digi shows in chat.
  - **Settings > Notifications** has a sliding on/off switch for room booking emails, and no Calendar invites option: invites are sent whenever email is set up, after the person confirms them in chat.
  - Room booking emails now start **on** when email and `BOOKING_MANAGER_EMAIL` are set, unless someone already switched them off. Before, they started off, so requests and approvals were not emailed until someone found the switch.
  - Approve / Reject links in manager emails are checked strictly.
  - **Stop** in chat ends the answer on the server too, and only what was shown is saved, so a reload or History no longer reveals an answer that was stopped (QA DEF-50).
  - **History** says when your conversations could not be loaded and offers Try again, instead of showing "No conversations yet" (QA DEF-52).
  - If Digi tells someone to press Confirm but no confirmation card was prepared, the answer now says so and how to get the card, instead of leaving them looking for it.
  - Conversations with a worker that no longer exists show as **Retired worker · read only** in History (not "Agent"), and open read only instead of a dead end (QA DEF-07).
  - **Settings > Users** shows "Temporary password" as its own badge next to Active / Disabled, instead of loose text that wrapped around the badge.
  - **Settings > Users** can delete an account (trash button, asks first; needs the Disable users permission, and only an Admin can delete an Admin). Their conversations and memories go with it; room bookings and the audit trail stay, without the link to the person (QA DEF-33).
  - **Copy** on an answer copies the text as shown (no `**` markdown; pastes into email or documents with the formatting) and says "Copied" (QA DEF-38).
  - **Change password** flags "The new passwords do not match" while typing (the browser will not submit it), and the hint says plainly not to include the first part of your email address (QA DEF-40).
  - Screen readers: after a rejected sign-in the Email and Password fields are marked invalid and point at the error, and the Add user field an error is about is marked the same way (QA DEF-43).
  - Unknown `/api/...` paths (including `/API/...`) answer `404 {"error":"No such API endpoint.","code":"no_such_endpoint"}` from the portal itself, not the HTML 404 page, as Caddy already did (QA DEF-44).
  - A method an API route does not take answers `405` in JSON with an `Allow` header, `OPTIONS` answers `204` with `Allow` even when signed out, and a method the portal never implements answers `501` in JSON (QA DEF-45).
  - Times on Settings > Users, Approvals, Bookings, Notifications and AI updates are shown in campus time (Central), the same on the server and in the browser, which removes the React hydration error on a full load of Settings > Users (QA DEF-51).
  - A room search for a time that has already passed says "That time has already passed" (in chat and on the Request a room page) instead of listing free rooms the request step would then refuse (QA DEF-53).
  - **Settings > AI**: "Switch to Strands" (or back) is disabled while that runtime cannot be reached or cannot run what is installed, with a line saying what has to happen first (QA DEF-55).
  - Every `/api/*` answer carries `Cache-Control: no-store`, like the pages, so data is never kept by a browser or proxy cache (QA DEF-56).
  - The notification bell says "1 unread notification" (not "notifications"), its rows are menu items that arrow keys move between, and choosing one closes the panel (QA DEF-57).
  - **Settings > Memory** shows when each note was added ("Added Oct 16, 2026, 11:38 AM", campus time) (QA DEF-58).
  - Copy: the AI updates page links to the Permissions page instead of naming a module that only exists once a capability is installed; the "Tool connections" permission says plainly that there is no screen for it (tool servers are set up through the admin API); the home page reads "Ask Digi, your Digital Institutional Gateway for Information, about events…" (QA DEF-59).
  - **Approvals** lists every waiting room request (room, time, size, purpose, who asked, reference) with Approve / Decline, the same decision as on Bookings; your own requests are listed but another approver has to decide them.
  - One small database migration (`0015_permission_copy.sql`, rewords one permission's description) runs by itself at start.
- Tool modules: `digi_rooms` (the chat room form starts at today, 2 to 3 pm, 6 people, like the page; Digi looks up one room by name, so "the capacity of St. John's Chapel" or "Performance Hall" is answered instead of "not listed", and a room list covers every room and says when it shows only part of them, QA DEF-49) and `digi_bookings` (request_room says the card only exists once it is called). Run step 3 with `--update digi_rooms,digi_bookings`.
- `Caddyfile`: TRACE, PURGE and other methods the portal never implements answer `501` in JSON under `/api/*` (the portal's server would give a 500 or an empty 400); the old 405 rewrite is gone because the portal now sends its own 405 with `Allow` (QA DEF-45). A request whose Host header is not this site is refused with `421 Misdirected Request` instead of an empty 200 (`strict_sni_host`, QA DEF-46). `/api/*` answers get `Cache-Control: no-store` when they have none (QA DEF-56). Check and reload it:
  ```bash
  docker compose exec caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile
  ```
- Digi's instructions: add this line under "Honesty rules" (step 4):
  > - A confirmation card exists only when request_room, cancel_booking or another tool that prepares an action was called in this reply. Never say a card is shown, or tell someone to press Confirm, without calling that tool in this reply. If they ask where the card is, or it is not showing, call the tool again with the same details.

### Earlier update: room booking emails and calendar invites
- Portal image: **Settings > Notifications** (switch room booking emails and calendar invites on or off, room manager inbox, test email, recent email results); room manager emails with Approve / Reject; requester emails for every change; calendar invites from Digi. One database migration (`0014_booking_emails.sql`) runs by itself at start. Nothing is emailed until someone switches it on.
- The portal is now built from source kept in this repo (`deployment/image/portal`, see **Building the portal image**); all the earlier QA fixes are part of it. The image runs exactly as before.
- `docker-compose.yml` and `.env.example`: new optional **Email** values (`MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MAIL_FROM`, `BOOKING_MANAGER_EMAIL`). Copy that block from `.env.example` into your `.env` and fill it in when you have the Microsoft values; then follow **Room booking emails and calendar invites**.
- Tool modules: new `digi_events` (calendar invites). Run step 3 with `--update digi_events`; it is created and added to Digi.
- Digi's instructions: add this section above "Honesty rules" (step 4):
  > Calendar invites (you have a tool for this)
  > - When someone asks you to schedule an event or meeting and invite people, call send_calendar_invite with the title, date, start and end time, and the attendees' email addresses. Ask for anything missing; never guess an email address.
  > - This only prepares the invite: Digi shows a confirmation card and it is sent when they press Confirm. Never say it is sent. It does not reserve a room; if they need one, help them request it first.

### Earlier update (QA fixes): only if your server does not have it yet
- Portal image: QA fixes (room request form no longer books an older search's date, Approvals page points to room requests waiting on Bookings, Settings > AI connection loads at once, booking references shown in the Bookings table, home page date and greeting in campus time, Help opens a chat with Digi, Reset password in Settings > Users asks first and is not offered on your own account, cancelling a booking asks first, the room request form says what is wrong with it instead of only the browser's bubble, a room search that had to give up the building and the equipment names both, Settings > AI updates explains the Release address instead of showing releases.example.com, waiting requests on Bookings show "Approve or decline" to people who can decide them, deleting a chat on History asks first, the sign-in page has Forgot password? and signed-out API calls get 401 "Please sign in.", the Add user error clears once the form is edited), and tables in chat replies.
- `docker-compose.yml`: Strands' health check now fails at once (Strands is not part of this package).
- `Caddyfile`: adds the Strict-Transport-Security and Content-Security-Policy headers, and answers /robots.txt with a short plain-text file (crawlers stay out) and /sitemap.xml with a plain 404 instead of the HTML error page, and answers unknown `/api/*` paths with a JSON 404 (`"code":"no_such_endpoint"`) and a wrong method with a JSON 405 (`"code":"method_not_allowed"`). Reload Caddy (step 2).
- Tool modules: `digi_rooms` (new `check_room_availability`, so Digi checks a named room before saying it is free) and `digi_bookings` (Digi calls a waiting request "Waiting", as the Bookings page does, not "Tentative"). Run step 3 with `--update digi_rooms,digi_bookings`.
- Digi's instructions: add this line under "Room requests" (step 4):
  > - When someone asks whether a specific room is free, call check_room_availability with the room, date, start and end time (ask for the end time if they did not give one). Never say a specific room is free or taken without it, and repeat its answer as it is.

## Building the portal image
`../image/digiworks-portal.tar.gz` is built from `../image/portal` (the portal's source, Next.js). You only need this to change the portal; deploying uses the tarball. On a machine with Docker (the image is **arm64**, like the EC2 instance it runs on; build on an arm64 machine such as an Apple Silicon Mac or a Graviton instance):
```bash
cd deployment/image/portal
docker build -t digiworks-portal:release .
docker save digiworks-portal:release | gzip > ../digiworks-portal.tar.gz
```
The folders under `../image/patches` are the earlier fixes that were applied to the built image before the source was in the repo; they are all part of `portal` now and are kept only as a record.

## Before real students use it
Enable snapshots of the EBS volume, put the daily dump in S3, and ask for Studio/MFA when you want operator access; none of that is in this package.
