"""Importing a term file (the portal's Import button): bad files are refused in plain words; a newer file of a term becomes a new original
timetable beside the old ones, and sections missing from it are marked no longer offered. The database tests run in a transaction that is
rolled back, so nothing is kept."""
import io, pathlib

import openpyxl
import pytest

from scheduler.term_file import COLUMNS, FileProblem, read_file

FILE = pathlib.Path("~/Downloads/2026FA_courses_Mel_8-5-2026.xlsx").expanduser()


def xlsx(rows):
    wb = openpyxl.Workbook()
    for r in rows: wb.active.append(r)
    buf = io.BytesIO(); wb.save(buf)
    return buf.getvalue()


@pytest.mark.parametrize("content, says", [
    (b"not a spreadsheet", "isn't an Excel .xlsx file"),
    (xlsx([["Name", "Email"], ["a", "b"]]), "doesn't look like the university's section list"),
    (xlsx([COLUMNS]), "no sections"),
])
def test_files_that_are_not_a_section_list_are_refused_in_plain_words(content, says):
    with pytest.raises(FileProblem, match=says):
        read_file(content)


@pytest.fixture()
def cur():
    from scheduler import model
    psycopg = pytest.importorskip("psycopg")
    try:
        url = model.database_url()
    except SystemExit:
        pytest.skip("DATABASE_URL not set")
    if not FILE.exists():
        pytest.skip("the Fall 2026 file is not in ~/Downloads")
    conn = psycopg.connect(url)
    try:
        c = conn.cursor()
        if not c.execute("select 1 from course_scheduling.schedule_runs where solver_version = 'actual-timetable' and term_id = '2026FA'").fetchone():
            pytest.skip("no real data loaded")
        yield c
    finally:
        conn.rollback(); conn.close()


def edited(drop_last: int, move_first_timed_to: str | None):
    wb = openpyxl.load_workbook(FILE); ws = wb.worksheets[0]
    head = [c.value for c in ws[1]]
    di, bi, ei = head.index("ALL_DAYS"), head.index("ALL_BEGIN_TIMES"), head.index("ALL_END_TIMES")
    moved = None
    if move_first_timed_to:
        for row in ws.iter_rows(min_row=2):
            if isinstance(row[di].value, str) and row[di].value.strip() and ";" not in str(row[bi].value):
                row[bi].value, row[ei].value = move_first_timed_to, "07:50 AM"; moved = row
                break
    dropped = [ws.cell(r, head.index("CRS_CDE") + 1).value.split() for r in range(ws.max_row - drop_last + 1, ws.max_row + 1)]
    ws.delete_rows(ws.max_row - drop_last + 1, drop_last)
    buf = io.BytesIO(); wb.save(buf)
    return buf.getvalue(), ["2026FA-" + s[0] + s[1] + "-" + s[2] for s in dropped], moved is not None


@pytest.mark.needs_db
def test_the_same_file_again_changes_nothing(cur):
    from scheduler.term_file import build, preview
    data, notes = build(cur, FILE.read_bytes(), FILE.name)
    p = preview(cur, data, notes)
    assert p["loaded"] and p["term"] == "2026FA"
    assert p["added"] == [] and p["removed"] == [] and p["changed"] == []


@pytest.mark.needs_db
def test_a_newer_file_is_a_new_original_and_older_timetables_still_check(cur):
    from scheduler.checker import check
    from scheduler.model import load_run, load_term
    from scheduler.term_file import build, merge, preview
    content, dropped, moved = edited(3, "07:00 AM")
    data, notes = build(cur, content, "newer.xlsx")
    p = preview(cur, data, notes)
    assert sorted(p["removed"]) == sorted(dropped)
    assert moved and any(c["what"] == ["time"] for c in p["changed"])

    before = cur.execute("select count(*) from course_scheduling.schedule_runs").fetchone()[0]
    run_id, summary = merge(cur, data, "test-import")
    assert cur.execute("select count(*) from course_scheduling.schedule_runs").fetchone()[0] == before + 1   # nothing deleted
    assert cur.execute("select solver_version from course_scheduling.schedule_runs where run_id = %s", (run_id,)).fetchone()[0] == "actual-timetable"
    assert summary["removed_sections"] == 3
    assert cur.execute("select count(*) from course_scheduling.rule_violations where run_id = %s", (run_id,)).fetchone()[0] > 0   # checked
    off = {r[0] for r in cur.execute("select section_id from course_scheduling.sections where term_id = '2026FA' and not is_active")}
    assert off == set(dropped)

    # the original from the first file still checks, now without the sections no longer offered
    term_id, rows = load_run(cur, 1)
    assert not off & {a.section_id for a in rows}
    check(load_term(cur, term_id), rows)
