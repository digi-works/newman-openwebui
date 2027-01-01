"""Planning the next term (scheduler.rollover). The pure parts always run; the rollover itself needs DATABASE_URL pointing at a database
with the real Fall 2026 data, and only ever writes to a term that has no timetable yet, which it removes again at the end."""
from datetime import date, timedelta

import pytest

from scheduler.rollover import Plan, _split_course, term_name, week_shift


def test_dates_move_by_whole_weeks_so_a_class_keeps_its_weekday():
    shift = week_shift(date(2026, 8, 24), date(2027, 8, 23))
    assert shift == timedelta(days=364)
    assert (date(2026, 8, 17) + shift).weekday() == date(2026, 8, 17).weekday()
    assert week_shift(date(2026, 8, 24), date(2027, 1, 19)) == timedelta(days=147)


def test_names_and_course_codes():
    assert term_name("2027FA") == "Fall 2027" and term_name("2027SP") == "Spring 2027"
    assert _split_course("NSG4053") == ("NSG", "4053")


def test_plan_settings_map_to_the_solver():
    assert Plan().settings().fresh is False
    assert Plan(keep=False).settings().fresh is True
    assert Plan(student_clashes=False, preferences=False).settings().student_clash == 0
    assert Plan(preferences=False).settings().preference == 0


@pytest.fixture()
def cur():
    from scheduler import model
    try:
        url = model.database_url()
    except SystemExit:
        pytest.skip("DATABASE_URL not set")
    psycopg = pytest.importorskip("psycopg")
    with psycopg.connect(url) as conn, conn.cursor() as c:
        if not c.execute("select 1 from course_scheduling.schedule_runs where run_id = 1 and term_id = '2026FA'").fetchone():
            pytest.skip("no Fall 2026 data")
        target = next((t for t, in c.execute(
            """select term_id from course_planning.academic_terms a where start_date > '2026-08-24'
                and not exists (select 1 from course_scheduling.schedule_runs r where r.term_id = a.term_id) order by start_date""")), None)
        if not target:
            pytest.skip("no free term to plan")
        yield c, target
        conn.rollback()   # nothing a test does here is kept


@pytest.mark.needs_db
def test_a_dry_run_writes_nothing(cur):
    c, target = cur
    from scheduler.rollover import rollover
    before = c.execute("select count(*) from course_scheduling.schedule_runs").fetchone()[0]
    out = rollover(c, 1, target, dry_run=True)
    assert out["sections"] > 500 and out["term"] == target
    assert c.execute("select count(*) from course_scheduling.schedule_runs").fetchone()[0] == before


@pytest.mark.needs_db
def test_rolling_over_keeps_every_class_and_makes_a_first_draft(cur):
    pytest.importorskip("ortools")
    c, target = cur
    from scheduler.rollover import rollover
    out = rollover(c, 1, target, Plan(time_limit=30), by="test", dry_run=False)
    old = c.execute("select count(*) from course_scheduling.sections where term_id = '2026FA' and is_active").fetchone()[0]
    assert out["sections"] == old
    kinds = dict(c.execute("select run_id, solver_version from course_scheduling.schedule_runs where term_id = %s", (target,)).fetchall())
    assert kinds[out["start_run"]] == "rollover" and out["draft_run"] in kinds
    # instructors keep their ids, and nobody new is invented
    new_fac = c.execute("""select count(distinct a.faculty_id) from course_scheduling.schedule_assignments a where a.run_id = %s
                            and a.faculty_id not in (select faculty_id from course_scheduling.schedule_assignments where run_id = 1 and faculty_id is not null)""",
                        (out["start_run"],)).fetchone()[0]
    assert new_fac == 0


@pytest.mark.needs_db
def test_a_term_that_already_has_a_timetable_is_refused(cur):
    c, _ = cur
    from scheduler.rollover import rollover
    from scheduler.term_file import FileProblem
    with pytest.raises(FileProblem):
        rollover(c, 1, "2026FA")
    with pytest.raises(FileProblem, match="comes before"):
        rollover(c, 1, "2025FA")


@pytest.mark.needs_db
def test_a_draft_carries_every_class_even_ones_it_has_no_row_for(cur):
    """A solver draft stores no row for a class with no time, room or instructor; the rollover must still carry it."""
    c, target = cur
    from scheduler.rollover import rollover
    draft = c.execute("select max(run_id) from course_scheduling.schedule_runs where term_id = '2026FA' and solver_version <> 'actual-timetable'").fetchone()[0]
    if not draft:
        pytest.skip("no Fall 2026 draft")
    one = rollover(c, 1, target, dry_run=True)
    two = rollover(c, draft, target, dry_run=True)
    assert two["sections"] == one["sections"]


@pytest.mark.needs_db
def test_a_rollover_changes_no_shared_room_or_instructor(cur):
    """Rooms and instructors serve every term: rolling a timetable over must not change their type, size, load or availability."""
    c, target = cur
    from scheduler.rollover import Plan, rollover
    q = lambda sql: sorted(c.execute(sql).fetchall())
    rooms = "select room_id, capacity, room_type from course_scheduling.rooms"
    people = "select faculty_id, employment, max_credit_load from course_scheduling.faculty"
    avail = "select faculty_id, days, start_time, end_time, kind from course_scheduling.faculty_availability"
    before = q(rooms), q(people), q(avail)
    rollover(c, 1, target, Plan(time_limit=5), "test", dry_run=False)
    assert (q(rooms), q(people), q(avail)) == before
