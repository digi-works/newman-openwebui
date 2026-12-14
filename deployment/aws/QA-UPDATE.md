# QA update: course scheduling Part 2, and the Strands runtime (QA instance only)

**QA instance only. Do not deploy this update to production until QA has signed it off.**
Run everything from the `deployment/aws` folder. `.env` and the data volumes are never touched by `git pull`.

## What is new
- **Portal image** (`../image/digiworks-portal.tar.gz`), Scheduling section:
  - **Term data** page: upload Newman's term file (Excel). You see what changed before saving; the import becomes a new "original" timetable and every earlier draft is kept. Classes, Rooms and Instructors tabs with search and filters.
  - **Issues**: each suggested fix has **Try** (checks it, saves nothing) and **Apply** (saves it as a new draft; the original never changes).
  - **Timetable**: redesigned (details panel, "Not placed" list, legend), one searchable picker for the original and the drafts.
  - **Export**: PDF, Excel, Word, CSV or Calendar, for one view, the whole timetable, or several rooms or instructors at once (one zip).
  - No portal database migration in this update.
- **Course scheduler service** (`../image/course-scheduler.tar.gz.part-aa` and `part-ab`, new): Generate, Try, Apply and Import need it. It was off in Version 1; it is on from this update.
- **Strands runtime** (`../image/strands-runtime.tar.gz`, new): a second AI runtime next to Open WebUI. Open WebUI stays the default; an Admin switches in **Settings > AI connection** and can switch back at any time.
- **`docker-compose.yml`**: adds the `strands` service (only starts with `--profile strands`) and passes `STRANDS_RUNTIME_KEY` to the portal. The `scheduler` service was already there (`--profile scheduler`).

## Steps
1. Get the update and load the three images:
   ```bash
   git pull
   docker load -i ../image/digiworks-portal.tar.gz
   cat ../image/course-scheduler.tar.gz.part-* | docker load
   docker load -i ../image/strands-runtime.tar.gz
   docker image ls | grep -E "digiworks-portal|course-scheduler|digiworks-strands"   # all three, tag "release"
   ```
   The scheduler image is in two parts (`part-aa`, `part-ab`) because GitHub refuses files over 100 MB; the `cat` joins them.
2. Make two keys (each one long random value; they never leave this server, nobody needs to send them to you):
   ```bash
   openssl rand -hex 32   # for SCHEDULER_API_KEY
   openssl rand -hex 32   # for STRANDS_RUNTIME_KEY
   ```
3. Add these lines to `.env` (keep `COURSE_SCHEDULING_DATABASE_URL` as it is from Version 1):
   ```
   SCHEDULER_URL=http://scheduler:8090
   SCHEDULER_API_KEY=<first value from step 2>
   STRANDS_RUNTIME_URL=http://strands:8000
   STRANDS_RUNTIME_KEY=<second value from step 2>
   ```
4. Start everything with both profiles (this restarts the portal with the new image and settings):
   ```bash
   docker compose --profile scheduler --profile strands up -d
   docker compose ps          # portal, postgres, caddy, scheduler, strands are all "running"
   ```
   From now on use the same two `--profile` flags whenever you run `docker compose up -d`, or the scheduler and Strands stop being started.
5. Nothing to change in the Caddyfile, Open WebUI, the tool modules or Digi's instructions. Neither new service publishes a port; only the portal talks to them, with the keys above.

## Check
- **Scheduling**: sign in as an Admin. **Scheduling > Term data** shows Fall 2026 with the Classes, Rooms and Instructors tabs. **Timetable > Export** downloads a PDF. On **Issues**, **Try** on a suggested fix answers "Checked just now: …" (Try saves nothing).
- **Strands**: open **Settings > AI connection**. Strands shows as reachable. Press **Switch to Strands**: Digi first runs a real test turn with the AI key saved on that page, and only switches if it answers. Ask Digi a question in **New chat** (for example a room search). To go back, press **Switch to Open WebUI** on the same page.
- If the switch is refused, the page says why (Strands not reachable: check `docker compose logs strands`; no AI key saved: save it on the same page). Nothing changes when it is refused.

## Roll back
- Strands only: switch back to Open WebUI in Settings > AI connection. To stop the service as well: `docker compose stop strands`.
- Everything: `git checkout` the previous commit, `docker load -i ../image/digiworks-portal.tar.gz`, `docker compose up -d`.
