-- Synthetic scheduler data for CI. No university rows.
set search_path = course_scheduling;

insert into time_slots (slot_id, days, start_time, end_time, kind) values
  ('MWF-0900', 'MWF', '09:00', '09:50', 'lecture'),
  ('MWF-1000', 'MWF', '10:00', '10:50', 'lecture');

insert into buildings (building_id, name) values ('DEM', 'Demo Hall');

insert into rooms (room_id, building_id, capacity, room_type) values
  ('L1', 'DEM', 30, 'lecture'),
  ('L2', 'DEM', 30, 'lecture');

insert into faculty (faculty_id, name, employment, max_credit_load) values
  ('P1', 'Prof One', 'full_time', 12),
  ('P2', 'Prof Two', 'full_time', 12);

insert into faculty_qualifications (faculty_id, subject, course_id) values
  ('P1', 'HIST', null),
  ('P2', 'HIST', null);

insert into sections (section_id, term_id, course_id, section_code, seat_cap, credits, delivery_mode, slot_kind, required_room_type) values
  ('HIS-1', 'TESTCI', 'HIST1013', 'A', 25, 3, 'IN_PERSON', 'lecture', 'lecture'),
  ('HIS-2', 'TESTCI', 'HIST2013', 'A', 25, 3, 'IN_PERSON', 'lecture', 'lecture');

insert into schedule_runs (term_id, input_hash, solver_version, status, plan_status, placed_count, unplaced_count, created_by)
values ('TESTCI', 'ci-fixture', 'actual-timetable', 'done', 'draft', 2, 0, 'fixture');

insert into schedule_assignments (run_id, section_id, slot_id, room_id, faculty_id, placed, reason)
select run_id, 'HIS-1', 'MWF-0900', 'L1', 'P1', true, 'fixture'
from schedule_runs where term_id = 'TESTCI' and created_by = 'fixture';

insert into schedule_assignments (run_id, section_id, slot_id, room_id, faculty_id, placed, reason)
select run_id, 'HIS-2', 'MWF-0900', 'L1', 'P2', true, 'fixture'
from schedule_runs where term_id = 'TESTCI' and created_by = 'fixture';
