"""Loads the university's real section list (an Excel export, one row per section) into course_scheduling, replacing the mock data.

What the file gives is stored as given: sections, meeting days and times, rooms, instructors, enrollment, part of term, dates.
What it doesn't give is estimated from it, and every estimated column is named in that row's `estimated` column:
seat caps, room capacity and type, instructor employment and maximum load, which lecture a lab belongs to.
Student groups are still built from the catalog's program requirements (source 'mock_level'): the file has no student data.
Instructor availability is mock (source 'mock'), made up around what each person really teaches, so it never blocks a class they teach.
The timetable as the university ran it is saved as one schedule run (solver_version 'actual-timetable'), so the checker can score it.

    .venv/bin/python real/load_real.py ~/Downloads/2026FA_courses_Mel_8-5-2026.xlsx --dry-run   # parse and write real/REPORT.md only
    .venv/bin/python real/load_real.py ~/Downloads/2026FA_courses_Mel_8-5-2026.xlsx --rebuild   # drop course_scheduling and load the file
    .venv/bin/python real/load_real.py ~/Downloads/2027SP_courses.xlsx --import                  # add a term, or a newer file of one, keeping every timetable
                                                                                                # (what the portal's Import button does)

Never changes course_planning. Refuses to drop course_scheduling if it holds solver runs other than an actual timetable.
"""
import pathlib, re, sys
from collections import Counter

import psycopg

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from scheduler.model import database_url, ensure_columns, load_run, load_term   # noqa: E402
from scheduler import together   # noqa: E402
from scheduler.term_file import ACTUAL, FileProblem, build, merge   # noqa: E402  (reading the file lives in the scheduler, for the portal's Import)


def report(data, notes):
    secs = data["sections"]
    L = [f"# Real data report ({data['term']})", "",
         f"Loaded by `real/load_real.py` from `{data['file']}` (sha256 `{data['digest'][:12]}`). It replaces the mock data in `course_scheduling`.", "",
         "## Counts", "", "| Table | Rows | Real or estimated |", "|---|---|---|",
         f"| `sections` | {len(secs)} | Real; `seat_cap` estimated (enrollment rounded up to 5, at least 5) |",
         f"| `time_slots` | {len(data['slots'])} | Real: every meeting pattern used. `kind` derived: evening from 17:00, lab for 105 minutes or longer |",
         f"| `buildings` | {len(data['buildings'])} | Real codes (names unknown, so the code is the name) |",
         f"| `rooms` | {len(data['rooms'])} | Real; `capacity` (largest section held) and `room_type` (what is taught in it) estimated |",
         f"| `faculty` | {len(data['faculty'])} | Real names; `employment` (9+ credits = full time) and `max_credit_load` estimated |",
         f"| `faculty_qualifications` | {len(data['quals'])} | Real: each instructor is qualified for what they teach this term |",
         f"| `faculty_availability` | {len(data['avail'])} | **Mock** (source 'mock'): never blocks a class the person really teaches |",
         f"| `corequisite_pairs` | {len(data['pairs'])} | From the catalog |",
         f"| `student_groups` | {len(data['groups'])} | Still guessed from program requirements (no student data) |",
         f"| `student_group_courses` | {len(data['gcourses'])} | Same |",
         f"| `source_sections` | {len(data['source'])} | The file itself, row for row |",
         f"| `schedule_runs` / `schedule_assignments` | 1 / {len(data['actual'])} | The timetable as run (`solver_version = '{ACTUAL}'`) |", "",
         "## Sections", "", "| | Sections |", "|---|---|"]
    for k, v in Counter(s["delivery_mode"] for s in secs).most_common(): L.append(f"| {k} | {v} |")
    for k, v in sorted(Counter(s["subterm"] for s in secs).items()): L.append(f"| part of term `{k}` | {v} |")
    L += ["", "## Rooms by estimated type", "", "| Type | Rooms |", "|---|---|"]
    for k, v in Counter(r[3] for r in data["rooms"]).most_common(): L.append(f"| {k} | {v} |")
    L += ["", "## Things to know", ""] + [f"- {n}" for n in notes] + [""]
    (HERE / "REPORT.md").write_text("\n".join(L), encoding="utf8")


def write(cur, data, rebuild):
    if cur.execute("select 1 from information_schema.schemata where schema_name = 'course_scheduling'").fetchone():
        if not rebuild: sys.exit("course_scheduling already exists. Use --rebuild to drop it and load the file.")
        runs = cur.execute("select count(*) from course_scheduling.schedule_runs where solver_version <> %s", (ACTUAL,)).fetchone()[0]
        if runs: sys.exit(f"course_scheduling holds {runs} solver run(s); not dropping it.")
        cur.execute("drop schema course_scheduling cascade")
    ddl = (ROOT / "db" / "001_schema.sql").read_text(encoding="utf8")
    cur.execute(re.sub(r"^\s*(begin|commit);\s*$", "", ddl, flags=re.M | re.I))
    ensure_columns(cur)
    cs, t = "course_scheduling.", data["term"]
    cur.executemany(f"insert into {cs}time_slots (slot_id, days, start_time, end_time, kind) values (%s, %s, %s, %s, %s)", data["slots"])
    cur.executemany(f"insert into {cs}buildings (building_id, name, campus) values (%s, %s, %s)", [(b, b, c) for b, c in data["buildings"]])
    cur.executemany(f"insert into {cs}rooms (room_id, building_id, capacity, room_type, estimated) values (%s, %s, %s, %s, %s)", data["rooms"])
    cur.executemany(f"insert into {cs}faculty (faculty_id, name, department_id, employment, max_credit_load, campus, estimated) values (%s, %s, %s, %s, %s, %s, %s)", data["faculty"])
    cur.executemany(f"insert into {cs}faculty_qualifications (faculty_id, subject, course_id) values (%s, %s, %s)", data["quals"])
    cur.executemany(f"insert into {cs}faculty_availability (faculty_id, days, start_time, end_time, kind, source) values (%s, %s, %s, %s, %s, 'mock')", data["avail"])
    cols = ["section_id", "course_id", "section_code", "seat_cap", "credits", "delivery_mode", "campus", "slot_kind", "required_room_type",
            "subterm", "first_date", "last_date", "enrolled", "estimated"]
    cur.executemany(f"insert into {cs}sections (term_id, {', '.join(cols)}, fixed_faculty_id) values (%s, {', '.join(['%s'] * (len(cols) + 1))})",
                    [(t, *[s[c] for c in cols], s["teacher"][0] if s["teacher"] else None) for s in data["sections"]])
    cur.executemany(f"update {cs}sections set linked_section_id = %s where section_id = %s",
                    [(s["linked_section_id"], s["section_id"]) for s in data["sections"] if s["linked_section_id"]])
    cur.executemany(f"insert into {cs}corequisite_pairs (course_id, coreq_course_id) values (%s, %s)", data["pairs"])
    cur.executemany(f"insert into {cs}student_groups (group_id, term_id, program_id, label, source) values (%s, %s, %s, %s, %s)", data["groups"])
    cur.executemany(f"insert into {cs}student_group_courses (group_id, course_id) values (%s, %s)", data["gcourses"])
    cur.executemany(f"insert into {cs}source_sections values ({', '.join(['%s'] * 16)})", data["source"])
    placed = sum(1 for a in data["actual"] if a[4])
    run_id = cur.execute(f"""insert into {cs}schedule_runs (term_id, input_hash, settings, solver_version, status, plan_status, placed_count, unplaced_count,
                                 created_by, approved_by, approved_at)
                             values (%s, %s, %s, %s, 'done', 'approved', %s, %s, 'real/load_real.py', 'the university (as run)', now()) returning run_id""",
                         (t, data["digest"], psycopg.types.json.Jsonb({"source_file": data["file"]}), ACTUAL, placed, len(data["actual"]) - placed)).fetchone()[0]
    cur.executemany(f"insert into {cs}schedule_assignments (run_id, section_id, slot_id, room_id, faculty_id, placed, reason) values (%s, %s, %s, %s, %s, %s, %s)",
                    [(run_id, *a) for a in data["actual"]])
    # sections taught together (stacked courses, one class at several sites), found in the timetable as run
    term_id, rows = load_run(cur, run_id)
    combined = together.infer(load_term(cur, term_id), rows)
    cur.executemany(f"insert into {cs}combined_sections (combine_id, section_id, kind, source) values (%s, %s, %s, 'inferred')", combined)
    data["combined"] = combined
    return run_id


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1: sys.exit(__doc__)
    path = pathlib.Path(args[0]).expanduser()
    with psycopg.connect(database_url()) as conn:
        with conn.cursor() as cur:
            try:
                data, notes = build(cur, path.read_bytes(), path.name)
            except FileProblem as e:
                sys.exit(str(e))
            report(data, notes)
            if "--dry-run" in sys.argv:
                print(f"dry run: {len(data['sections'])} {data['term']} sections parsed; nothing written to Neon; see real/REPORT.md"); return
            if "--import" in sys.argv:
                run_id, summary = merge(cur, data, "real/load_real.py")
                conn.commit()
                print(f"{data['term']} imported from {data['file']} as a new original timetable, run {run_id}: {summary}"); return
            run_id = write(cur, data, "--rebuild" in sys.argv)
        conn.commit()
    n = len({c for c, _, _ in data["combined"]})
    print(f"course_scheduling loaded with {data['term']} from {data['file']}; the timetable as run is solver run {run_id}; "
          f"{n} groups of sections taught together ({len(data['combined'])} sections); see real/REPORT.md")


if __name__ == "__main__":
    main()
