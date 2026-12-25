"""The university's section list for one term (an Excel export, one row per section): reading it, previewing what it would change, and
importing it. Used by the portal's Import button (service /import) and by real/load_real.py.

What the file gives is stored as given: sections, meeting days and times, rooms, instructors, enrollment, part of term, dates.
What it doesn't give is estimated from it, and every estimated column is named in that row's `estimated` column:
seat caps, room capacity and type, instructor employment and maximum load, which lecture a lab belongs to.
Student groups are still built from the catalog's program requirements (source 'mock_level'): the file has no student data.
Instructor availability is mock (source 'mock'), made up around what each person really teaches, so it never blocks a class they teach.

Importing never deletes a timetable. The file becomes a new "original" timetable of its term (solver_version 'actual-timetable'), and
drafts made earlier stay. Sections, rooms and instructors are updated from the file, but a value someone gave for real is never replaced
by a guess. Sections of the term that are not in the file any more are marked no longer offered (is_active false), not deleted, because
older timetables still name them.
"""
import hashlib, io, math, random, re
from collections import Counter, defaultdict
from datetime import datetime, time

import openpyxl
from psycopg.types.json import Jsonb

from . import together
from .model import ensure_columns, load_run, load_term

CS = "course_scheduling."
ACTUAL = "actual-timetable"
ROLLOVER = "rollover"   # a timetable carried into a new term from an earlier one (scheduler.rollover); a starting point, like an original
MAX_BYTES = 10 * 1024 * 1024
COLUMNS = ["YR_CDE", "TRM_CDE", "CRS_CDE", "CRS_TITLE", "LAST_NAME", "FIRST_NAME", "ALL_DAYS", "ALL_BEGIN_TIMES", "ALL_END_TIMES",
           "LOCATION", "BUILDING", "ROOM", "CRS_ENROLLMENT", "SUBTERM_CDE", "FIRST_BEGIN_DTE", "LAST_END_DTE"]
TERM_CODES = {10: "FA", 20: "SP", 30: "SU"}
CAMPUS = {"NU": "Wichita", "OLN": "Online", None: "Unknown"}
CLASSROOM_BUILDINGS = {"BGSC", "DEMAT", "ECK", "SHH"}                      # Newman's own classroom buildings in this file
CLINICAL_SITES = {"VCSF", "VCSJ", "VCST", "WMC", "KHC", "RJDVA", "WIN"}   # hospital placements (Radiologic Technology clinicals)
NO_ROOM = {"ONLIN", "TBA"}                                                # Zoom, or not decided yet

# What kind of room a course needs, from its catalog entry (the same rules as the step 1 mock, mock/build_mock.py)
ARRANGED = re.compile(r"applied music|intercollegiate|cheer|field experience|internship|practicum|independent study|directed study|capstone clinical|student teaching", re.I)
STUDIO = re.compile(r"painting|drawing|clay|sculpture|printmaking|photography|3d design|design 2|installation", re.I)
ART_COMPUTER = re.compile(r"software|digital imaging|layout|responsive design|user experience|data visualization", re.I)
NURSING_SIM = re.compile(r"assessment|foundations of clinical practice|skills|simulation", re.I)
NOT_COMPUTER = re.compile(r"seminar|career|project labs", re.I)
SCIENCE, HEALTH, COMPUTING = {"BIOL", "CHEM", "PHSC", "ANTH"}, {"NSG", "SONO", "RADT", "RC"}, {"CS", "MIS", "BDA", "DSCI"}


class FileProblem(ValueError):
    """The file can't be imported; the message says why in plain words."""


def room_type_for(c):
    """The kind of room an in-person section of catalog course c needs, or None for one that meets without a classroom."""
    if ARRANGED.search(c["title"]): return None
    s, t = c["subject"], c["title"]
    if c["is_lab"]:
        return "science_lab" if s in SCIENCE else "nursing_sim" if s in HEALTH else "computer_lab" if s in COMPUTING else "lecture"
    if s == "ART" and STUDIO.search(t): return "studio"
    if (s in COMPUTING and not NOT_COMPUTER.search(t)) or (s == "ART" and ART_COMPUTER.search(t)): return "computer_lab"
    if s == "NSG" and NURSING_SIM.search(t): return "nursing_sim"
    return "lecture"


def clean(v):
    if v is None: return None
    if isinstance(v, str):
        v = re.sub(r"\s+", " ", v).strip()
        return None if v in ("", "NULL", "None") else v
    return v


def as_time(v):
    if isinstance(v, time): return v
    return datetime.strptime(v.strip(), "%I:%M %p").time()


def as_date(v):
    if isinstance(v, datetime): return v.date()
    if v is None: return None
    return datetime.strptime(str(v).strip()[:10], "%Y-%m-%d").date()


def meetings(r):
    """[(days, start, end)] from the three ALL_* columns; several meetings are separated by ';'."""
    days_raw = r["ALL_DAYS"] if isinstance(r["ALL_DAYS"], str) else ""
    if not days_raw.strip() or clean(r["ALL_BEGIN_TIMES"]) is None: return []
    begins = r["ALL_BEGIN_TIMES"].split(";") if isinstance(r["ALL_BEGIN_TIMES"], str) else [r["ALL_BEGIN_TIMES"]]
    ends = r["ALL_END_TIMES"].split(";") if isinstance(r["ALL_END_TIMES"], str) else [r["ALL_END_TIMES"]]
    days = days_raw.split(";")
    if not len(begins) == len(ends) == len(days):
        raise ValueError("the days, start times and end times don't line up")
    return [(re.sub(r"\s", "", d), as_time(b), as_time(e)) for d, b, e in zip(days, begins, ends)]


def slot_of(days, start, end):
    mins = (end.hour * 60 + end.minute) - (start.hour * 60 + start.minute)
    kind = "evening" if start >= time(17) else "lab" if mins >= 105 else "lecture"
    return (f"{days}-{start:%H%M}-{end:%H%M}", days, start, end, kind)


def slug(last, first):
    return re.sub(r"[^a-z0-9]+", "-", f"{last} {first}".lower()).strip("-")


def round5(n): return max(5, int(math.ceil(n / 5.0) * 5))


def mock_availability(faculty, by_teacher):
    """Invented availability for real instructors, in the same proportions as the step 1 mock, but fitted to their real classes this term:
    a day off or a morning off is only given when they teach nothing then, and a preference covers the days and hours they really teach."""
    rng = random.Random(2026)
    taught = {fid: [s["slot"] for s in ss if s["slot"]] for (fid, _), ss in by_teacher.items()}
    def free(fid, days, st, en): return not any(set(days) & set(sl[1]) and st < sl[3] and sl[2] < en for sl in taught[fid])
    out = []
    for fid, _, _, emp, *_ in faculty:
        r = rng.random()
        if r < 0.12:
            days_off = [d for d in "MTWRF" if free(fid, d, time(7), time(22))]
            if days_off: out.append((fid, rng.choice(days_off), time(7), time(22), "unavailable"))
        elif emp == "adjunct" and r < 0.40 and free(fid, "MTWRF", time(7), time(12)):
            out.append((fid, "MTWRF", time(7), time(12), "unavailable"))
        if rng.random() < 0.25 and taught[fid]:
            days = "".join(d for d in "MTWRFSU" if any(d in sl[1] for sl in taught[fid]))
            st, en = min(sl[2] for sl in taught[fid]), max(sl[3] for sl in taught[fid])
            out.append((fid, days, time(st.hour), time(min(23, en.hour + (en.minute > 0))), "preferred"))
    return out


def read_file(content: bytes):
    """The rows of the first sheet, as dicts by header. Refuses anything that isn't the university's section list."""
    if len(content) > MAX_BYTES:
        raise FileProblem("The file is larger than 10 MB.")
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception:   # noqa: BLE001  (openpyxl raises many kinds)
        raise FileProblem("This isn't an Excel .xlsx file that can be opened.")
    rows = list(wb.worksheets[0].iter_rows(values_only=True))
    if not rows:
        raise FileProblem("The first sheet is empty.")
    head = [h.strip() if isinstance(h, str) else h for h in rows[0]]
    missing = [c for c in COLUMNS if c not in head]
    if missing:
        raise FileProblem(f"This doesn't look like the university's section list: it has no {', '.join(missing)} column{'s' if len(missing) > 1 else ''}.")
    out = [dict(zip(head, r)) for r in rows[1:] if any(c not in (None, "") for c in r)]
    if not out:
        raise FileProblem("The file has a header but no sections.")
    return out


def _section(r, term, courses, notes):
    """One section record and its source row, from one row of the file."""
    subject, number, code = clean(r["CRS_CDE"]).split(" ")
    course_id = subject + number
    title = clean(f"{r['CRS_TITLE'] or ''}{(r.get('CRS_TITLE_2') or '').rstrip() if clean(r.get('CRS_TITLE_2')) else ''}")
    last, first = clean(r["LAST_NAME"]), clean(r["FIRST_NAME"])
    teacher = None if (last, first) == ("Staff", "TBD") or not last else (slug(last, first), f"{first} {last}")
    if "_TEACHER" in r:   # a rollover names the instructor by id, so the id stays as it is
        teacher = r["_TEACHER"]
    meets = meetings(r)
    loc, bld, room = clean(r["LOCATION"]), clean(r["BUILDING"]), clean(r["ROOM"])
    sid = f"{term}-{course_id}-{code}"
    if len(meets) > 1:
        notes.append(f"**Two meetings, one kept:** `{sid}` meets " + " and ".join(f"{d} {s:%H:%M}-{e:%H:%M}" for d, s, e in meets)
                     + "; a section holds one time slot, so only the first is kept (the full value is in `source_sections`).")
    cat = courses.get(course_id)
    credits = int(cat["credits"]) if cat else int(number[-1])
    online = loc == "OLN" or bld == "ONLIN"
    room_id = None if online or bld is None or bld in NO_ROOM else f"{bld}-{room}" if room != bld else bld
    if loc not in ("NU", "OLN", None) and room_id: room_kind = "off_site"
    elif bld in CLINICAL_SITES: room_kind = "clinical_site"
    elif room_id and bld not in CLASSROOM_BUILDINGS: room_kind = "off_site"
    else: room_kind = None   # a campus classroom: type estimated from what is taught in it
    if online: delivery = "ONLINE_LIVE" if meets else "ONLINE_ASYNC"
    elif not meets: delivery = "ARRANGED"
    else: delivery = "IN_PERSON"
    slot = slot_of(*meets[0]) if meets else None
    enrolled = int(r["CRS_ENROLLMENT"] or 0)
    first_date, last_date = as_date(r["FIRST_BEGIN_DTE"]), as_date(r["LAST_END_DTE"])
    sec = dict(section_id=sid, course_id=course_id, subject=subject, section_code=code, title=title, credits=credits,
               enrolled=enrolled, seat_cap=round5(enrolled), delivery_mode=delivery, campus=CAMPUS.get(loc, loc),
               slot=slot if delivery in ("IN_PERSON", "ONLINE_LIVE") else None,
               room_id=room_id if delivery == "IN_PERSON" else None, room_kind=room_kind, building=bld, teacher=teacher,
               subterm=clean(str(r["SUBTERM_CDE"])), first_date=first_date, last_date=last_date,
               in_catalog=cat is not None, estimated=["seat_cap"])
    src = (term, sid, None, clean(str(r["SUBTERM_CDE"])), clean(r.get("INSTITUT_DIV_CDE")), title,
           teacher[1] if teacher else None, enrolled, first_date, last_date, loc, bld, room,
           "; ".join(f"{s:%H:%M}" for _, s, _ in meets) or None, "; ".join(f"{e:%H:%M}" for _, _, e in meets) or None,
           "; ".join(d for d, _, _ in meets) or None)
    return sec, src


def build(cur, content: bytes, file_name: str):
    """(data, notes): everything the file gives, and what is estimated from it, ready to write. Raises FileProblem with a plain message."""
    return build_rows(cur, read_file(content), file_name, hashlib.sha256(content).hexdigest())


def build_rows(cur, raw: list, file_name: str, digest: str):
    """build() from rows already read: the file's, or a rollover's (scheduler.rollover)."""
    terms = {(r["YR_CDE"], r["TRM_CDE"]) for r in raw}
    if len(terms) != 1:
        raise FileProblem(f"The file holds {len(terms)} terms; export one term at a time.")
    (yr, trm), = terms
    try:
        term = f"{int(yr)}{TERM_CODES[int(trm)]}"
    except (KeyError, TypeError, ValueError):
        raise FileProblem(f"The file's term isn't one we know (year {yr}, term code {trm}).")

    courses = {r[0]: dict(zip(["course_id", "subject", "title", "department_id", "credits", "course_level", "is_lab", "coreq"], r))
               for r in cur.execute("select course_id, subject, title, department_id, credits, course_level, is_lab, corequisite_text from course_planning.courses")}
    dept_of_subject = dict(cur.execute("select code, department_id from course_planning.departments").fetchall())
    programs = {r[0]: r[1:] for r in cur.execute("select program_id, name, degree_type from course_planning.programs")}
    reqs = cur.execute("select program_id, course_id, requirement_type from course_planning.program_requirements where requirement_type in ('REQUIRED', 'CAPSTONE')").fetchall()
    notes, source = [], []

    # ---- one record per section ----
    secs = []
    for row_no, r in enumerate(raw, start=2):
        try:
            sec, src = _section(r, term, courses, notes)
        except Exception as e:   # noqa: BLE001
            raise FileProblem(f"Row {row_no} ({clean(r.get('CRS_CDE')) or 'no course code'}) can't be read: {e}.")
        secs.append(sec)
        source.append((src[0], src[1], file_name, *src[3:]))
    dupes = [k for k, n in Counter(s["section_id"] for s in secs).items() if n > 1]
    if dupes:
        raise FileProblem(f"These sections appear more than once: {', '.join(dupes[:5])}{' and more' if len(dupes) > 5 else ''}.")

    # ---- rooms: real ids; capacity and type estimated from the sections held in them ----
    room_secs = defaultdict(list)
    for s in secs:
        if s["room_id"]: room_secs[s["room_id"]].append(s)
    rooms, buildings = [], {}
    for rid, ss in sorted(room_secs.items()):
        # a room's kind comes from all its classes: a campus classroom stays one when a partner-campus class is put in it
        kinds = {s["room_kind"] for s in ss}
        kind = kinds.pop() if len(kinds) == 1 else None
        if kind is None:
            campus = [s for s in ss if s["room_kind"] is None] or ss
            votes = Counter((room_type_for(courses[s["course_id"]]) if s["course_id"] in courses else "lecture") for s in campus)
            votes.pop(None, None)
            kind = sorted(votes.items(), key=lambda kv: (-kv[1], kv[0] != "lecture", kv[0]))[0][0] if votes else "lecture"
        cap = max(s["seat_cap"] for s in ss)
        rooms.append((rid, ss[0]["building"], cap, kind, ["capacity", "room_type"]))
        buildings.setdefault(ss[0]["building"], ss[0]["campus"])
        for s in ss:
            s["required_room_type"] = kind; s["estimated"].append("required_room_type")
    for s in secs:
        s.setdefault("required_room_type", None)
        if s["delivery_mode"] == "IN_PERSON" and not s["room_id"]:   # meets at a set time, but the file names no room
            s["required_room_type"] = "lecture"; s["estimated"].append("required_room_type")
        s["slot_kind"] = ("lab" if s["slot"][4] == "lab" else "lecture") if s["slot"] else None

    # ---- time slots: every meeting pattern actually used ----
    slots = sorted({s["slot"] for s in secs if s["slot"]})

    # ---- instructors: real names and assignments; employment and maximum load estimated ----
    by_teacher = defaultdict(list)
    for s in secs:
        if s["teacher"]: by_teacher[s["teacher"]].append(s)
    faculty, quals = [], set()
    for (fid, name), ss in sorted(by_teacher.items()):
        load = sum(s["credits"] for s in ss)
        depts = Counter(dept_of_subject[s["subject"]] for s in ss if s["subject"] in dept_of_subject)
        dept = sorted(depts.items(), key=lambda kv: (-kv[1], kv[0]))[0][0] if depts else None
        full = load >= 9
        campus = Counter(s["campus"] for s in ss).most_common(1)[0][0]
        faculty.append((fid, name, dept, "full_time" if full else "adjunct", max(load, 12 if full else 6), campus, ["employment", "max_credit_load"]))
        quals |= {(fid, s["subject"], s["course_id"]) for s in ss}
    shared = [fid for fid, n in Counter(fid for fid, _ in by_teacher).items() if n > 1]
    if shared:
        raise FileProblem(f"Two instructors' names give the same id: {', '.join(shared[:5])}.")
    avail = mock_availability(faculty, by_teacher)
    unknown_subjects = sorted({s["subject"] for s in secs if s["subject"] not in dept_of_subject})
    if unknown_subjects: notes.append(f"**Subjects with no department in the catalog:** {', '.join(unknown_subjects)}.")

    # ---- lecture and lab pairs (from the catalog), and which lecture section each lab belongs to (estimated) ----
    pairs = set()
    for cid, c in courses.items():
        for subj, num in re.findall(r"\b([A-Z]{2,4})\s*(\d{4})\b", (c["coreq"] or "").replace("&nbsp;", " ")):
            if subj + num in courses and subj + num != cid: pairs.add((cid, subj + num))
    by_course = defaultdict(list)
    for s in secs: by_course[s["course_id"]].append(s)
    linked = 0
    for lab in (s for s in secs if s["in_catalog"] and courses[s["course_id"]]["is_lab"] and s["slot"]):
        partners = sorted({b if a == lab["course_id"] else a for a, b in pairs if lab["course_id"] in (a, b)})
        lectures = [s for p in partners if not courses[p]["is_lab"] for s in by_course.get(p, []) if s["slot"]]
        if lectures:
            lab["linked_section_id"] = next((s for s in lectures if s["section_code"] == lab["section_code"]), lectures[0])["section_id"]
            lab["estimated"].append("linked_section_id"); linked += 1
    for s in secs: s.setdefault("linked_section_id", None)

    # ---- student groups: still from the catalog (the file has no student data) ----
    timed = {s["course_id"] for s in secs if s["slot"]}
    by_prog = defaultdict(set)
    for pid, cid, _ in reqs:
        if cid in timed and programs[pid][1] not in ("MINOR", "CERT") and courses[cid]["course_level"] >= 1000:
            by_prog[(pid, courses[cid]["course_level"])].add(cid)
    groups, gcourses = [], []
    for (pid, level), cids in sorted(by_prog.items()):
        if len(cids) < 2: continue
        gid = f"{term}-P{pid}-L{level}"
        groups.append((gid, term, pid, f"{programs[pid][0]}: {level}-level required", "mock_level"))
        gcourses += [(gid, c) for c in sorted(cids)]

    # ---- the timetable as the university ran it ----
    actual = []
    for s in secs:
        a = (s["slot"][0] if s["slot"] else None, s["room_id"], s["teacher"][0] if s["teacher"] else None)
        actual.append((s["section_id"], *a, any(a), "As run by the university" if any(a) else "The file gives no time, room or instructor"))

    staff = sum(1 for s in secs if not s["teacher"])
    notes += [f"**Instructor not named ('Staff TBD'):** {staff} sections have no instructor; the checker reports them as MISSING_FACULTY.",
              f"**Courses not in the scraped catalog:** {len({s['course_id'] for s in secs if not s['in_catalog']})} "
              f"(mostly graduate, 5000 and up); their credits come from the last digit of the course number.",
              "**Meets at a set time but no room named:** " + (", ".join(f"`{s['section_id']}`" for s in secs if s["delivery_mode"] == "IN_PERSON" and not s["room_id"]) or "none") + ".",
              f"**Lecture and lab pairs:** {linked} lab sections linked to a lecture section of their corequisite course (same section letter when there is one)."]
    data = dict(term=term, file=file_name, digest=digest,
                slots=slots, buildings=sorted(buildings.items()), rooms=rooms, faculty=faculty, quals=sorted(quals), avail=avail, sections=secs,
                pairs=sorted(pairs), groups=groups, gcourses=gcourses, actual=actual, source=source)
    return data, notes


# ---------- what an import would change ----------

def _schema_exists(cur):
    return bool(cur.execute("select 1 from information_schema.tables where table_schema = 'course_scheduling' and table_name = 'schedule_runs'").fetchone())


def _section_word(n): return "1 section" if n == 1 else f"{n} sections"


def preview(cur, data, notes):
    """What importing the file would do, compared with the latest original timetable of its term. Writes nothing."""
    t = data["term"]
    out = {"term": t, "file": data["file"], "sections": len(data["sections"]),
           "timed": sum(1 for s in data["sections"] if s["slot"]), "rooms": len(data["rooms"]), "instructors": len(data["faculty"]),
           "staff_tbd": sum(1 for s in data["sections"] if not s["teacher"]), "notes": notes,
           "loaded": False, "timetables": 0, "added": [], "removed": [], "changed": [], "same": 0, "new_rooms": [], "new_instructors": []}
    if not _schema_exists(cur):
        return out
    ensure_columns(cur)
    out["timetables"] = cur.execute(f"select count(*) from {CS}schedule_runs where term_id = %s", (t,)).fetchone()[0]
    base = cur.execute(f"select max(run_id) from {CS}schedule_runs where term_id = %s and solver_version = any(%s)", (t, [ACTUAL, ROLLOVER])).fetchone()[0]
    out["new_rooms"] = sorted({r[0] for r in data["rooms"]} - {r[0] for r in cur.execute(f"select room_id from {CS}rooms")})
    out["new_instructors"] = sorted({f[1] for f in data["faculty"]} - {r[0] for r in cur.execute(f"select name from {CS}faculty")})
    if base is None:
        return out
    out["loaded"] = True
    old = {r[0]: r[1:] for r in cur.execute(
        f"""select a.section_id, a.slot_id, a.room_id, a.faculty_id from {CS}schedule_assignments a join {CS}sections s using (section_id)
             where a.run_id = %s and s.is_active""", (base,))}
    new = {a[0]: a[1:4] for a in data["actual"]}
    out["added"] = sorted(set(new) - set(old))
    out["removed"] = sorted(set(old) - set(new))
    what = {0: "time", 1: "room", 2: "instructor"}
    for sid in sorted(set(new) & set(old)):
        diff = [what[i] for i in range(3) if (old[sid][i] or None) != (new[sid][i] or None)]
        if diff:
            out["changed"].append({"section_id": sid, "what": diff, "before": list(old[sid]), "after": list(new[sid])})
    out["same"] = len(set(new) & set(old)) - len(out["changed"])
    out["base_run"] = base
    return out


# ---------- importing ----------

def merge(cur, data, by: str, *, kind: str = ACTUAL, extra: dict | None = None):
    """Imports the file as a new original timetable of its term, beside what is there; checks it and stores its findings.
    Returns (run_id, summary). Needs course_scheduling to exist (the first term is loaded with real/load_real.py --rebuild)."""
    from .check import findings_with_fixes, save_findings   # here to keep this module light for the loader's dry run
    from .checker import Practices
    from .runs import summarize
    if not _schema_exists(cur):
        raise FileProblem("Course scheduling has no tables yet; the first term is loaded by the course scheduler team.")
    ensure_columns(cur)
    t = data["term"]
    ids = [s["section_id"] for s in data["sections"]]

    cur.executemany(f"insert into {CS}time_slots (slot_id, days, start_time, end_time, kind) values (%s, %s, %s, %s, %s) on conflict (slot_id) do update set is_active = true", data["slots"])
    cur.executemany(f"insert into {CS}buildings (building_id, name, campus) values (%s, %s, %s) on conflict do nothing", [(b, b, c) for b, c in data["buildings"]])
    # a room's capacity and type are only replaced while they are still guesses; a guessed capacity only grows (other terms use the room too).
    # A rollover changes no room that exists: its classes come from a timetable, not from Newman's file, so they say nothing new about rooms.
    if kind == ROLLOVER:
        cur.executemany(f"""insert into {CS}rooms (room_id, building_id, capacity, room_type, estimated) values (%s, %s, %s, %s, %s)
                            on conflict (room_id) do update set is_active = true""", data["rooms"])
    else:
        cur.executemany(f"""insert into {CS}rooms as r (room_id, building_id, capacity, room_type, estimated) values (%s, %s, %s, %s, %s)
                        on conflict (room_id) do update set is_active = true,
                          capacity  = case when 'capacity'  = any(r.estimated) then greatest(r.capacity, excluded.capacity) else r.capacity end,
                          room_type = case when 'room_type' = any(r.estimated) then excluded.room_type else r.room_type end""", data["rooms"])
    # likewise a rollover leaves instructors and their availability as they are, and only adds ones that are new
    fids = [f[0] for f in data["faculty"]]
    known = {r[0] for r in cur.execute(f"select faculty_id from {CS}faculty where faculty_id = any(%s)", (fids,))} if kind == ROLLOVER else set()
    cur.executemany(f"""insert into {CS}faculty as f (faculty_id, name, department_id, employment, max_credit_load, campus, estimated) values (%s, %s, %s, %s, %s, %s, %s)
                        on conflict (faculty_id) do update set is_active = true, name = excluded.name,
                          department_id   = coalesce(excluded.department_id, f.department_id),
                          employment      = case when 'employment' = any(f.estimated) then excluded.employment else f.employment end,
                          max_credit_load = case when 'max_credit_load' = any(f.estimated) then greatest(f.max_credit_load, excluded.max_credit_load) else f.max_credit_load end""",
                    [f for f in data["faculty"] if f[0] not in known])
    if known:
        cur.execute(f"update {CS}faculty set is_active = true where faculty_id = any(%s)", (list(known),))
    cur.executemany(f"insert into {CS}faculty_qualifications (faculty_id, subject, course_id) values (%s, %s, %s) on conflict do nothing", data["quals"])
    # made-up availability is made up again around this term's classes; availability someone gave (source 'given') is kept as it is
    fids = [f for f in fids if f not in known]
    cur.execute(f"delete from {CS}faculty_availability where source = 'mock' and faculty_id = any(%s)", (fids,))
    given = {r[0] for r in cur.execute(f"select distinct faculty_id from {CS}faculty_availability where faculty_id = any(%s)", (fids,))}
    cur.executemany(f"insert into {CS}faculty_availability (faculty_id, days, start_time, end_time, kind, source) values (%s, %s, %s, %s, %s, 'mock')",
                    [a for a in data["avail"] if a[0] not in given and a[0] not in known])

    cols = ["section_id", "course_id", "section_code", "seat_cap", "credits", "delivery_mode", "campus", "slot_kind", "required_room_type",
            "subterm", "first_date", "last_date", "enrolled", "estimated"]
    upd = ", ".join(f"{c} = excluded.{c}" for c in cols[1:])
    cur.executemany(f"""insert into {CS}sections (term_id, {', '.join(cols)}, fixed_faculty_id) values (%s, {', '.join(['%s'] * (len(cols) + 1))})
                        on conflict (section_id) do update set {upd}, fixed_faculty_id = excluded.fixed_faculty_id, linked_section_id = null, is_active = true""",
                    [(t, *[s[c] for c in cols], s["teacher"][0] if s["teacher"] else None) for s in data["sections"]])
    cur.executemany(f"update {CS}sections set linked_section_id = %s where section_id = %s",
                    [(s["linked_section_id"], s["section_id"]) for s in data["sections"] if s["linked_section_id"]])
    cur.execute(f"update {CS}sections set is_active = false where term_id = %s and is_active and not (section_id = any(%s))", (t, ids))
    removed = cur.rowcount

    cur.executemany(f"insert into {CS}corequisite_pairs (course_id, coreq_course_id) values (%s, %s) on conflict do nothing", data["pairs"])
    cur.execute(f"delete from {CS}student_groups where term_id = %s and source = 'mock_level'", (t,))
    cur.executemany(f"insert into {CS}student_groups (group_id, term_id, program_id, label, source) values (%s, %s, %s, %s, %s) on conflict do nothing", data["groups"])
    cur.executemany(f"insert into {CS}student_group_courses (group_id, course_id) values (%s, %s) on conflict do nothing", data["gcourses"])
    cur.execute(f"delete from {CS}source_sections where term_id = %s", (t,))
    cur.executemany(f"insert into {CS}source_sections values ({', '.join(['%s'] * 16)})", data["source"])

    placed = sum(1 for a in data["actual"] if a[4])
    original = kind == ACTUAL   # the university's own timetable counts as approved; a rollover is a draft to work on
    settings = {"source_file": data["file"], "imported": original, "removed_sections": removed, **(extra or {})}
    run_id = cur.execute(f"""insert into {CS}schedule_runs (term_id, input_hash, settings, solver_version, status, plan_status, placed_count, unplaced_count,
                                 created_by, approved_by, approved_at)
                             values (%s, %s, %s, %s, 'done', %s, %s, %s, %s, %s, case when %s then now() end) returning run_id""",
                         (t, data["digest"], Jsonb(settings), kind, "approved" if original else "draft",
                          placed, len(data["actual"]) - placed, by[:80], "the university (as run)" if original else None, original)).fetchone()[0]
    cur.executemany(f"insert into {CS}schedule_assignments (run_id, section_id, slot_id, room_id, faculty_id, placed, reason) values (%s, %s, %s, %s, %s, %s, %s)",
                    [(run_id, *a) for a in data["actual"]])

    # sections taught together, found again in the timetable as run (ones the registrar set are kept)
    cur.execute(f"""delete from {CS}combined_sections c using {CS}sections s
                     where s.section_id = c.section_id and s.term_id = %s and c.source = 'inferred'""", (t,))
    term_id, rows = load_run(cur, run_id)
    term = load_term(cur, term_id)
    combined = together.infer(term, rows)
    cur.executemany(f"insert into {CS}combined_sections (combine_id, section_id, kind, source) values (%s, %s, %s, 'inferred') on conflict (section_id) do nothing", combined)

    term = load_term(cur, term_id)
    found, fixes = findings_with_fixes(term, rows, Practices())
    save_findings(cur, run_id, found, fixes)
    return run_id, {**summarize(found), "removed_sections": removed, "together": len(combined)}
