-- Course scheduler: importing a term file again (the portal's Import button, scheduler/term_file.py).
-- A section that is not in a newer file of its term is marked no longer offered rather than deleted, because older timetables still name it.
-- The scheduler adds this itself when it is missing (scheduler/model.py ensure_columns); this file is for doing it by hand:
--   psql "$DATABASE_URL" -f db/002_import.sql

alter table course_scheduling.sections add column if not exists is_active boolean not null default true;
