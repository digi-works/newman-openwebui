"""Planning the next term: one timetable carried into a new term (a "rollover"), then a draft made from it by the solver.

Newman doesn't build a timetable from nothing each term: they roll the same term last year over and change what has to change. Here,
the chosen timetable (an original, or any draft) is written as the new term's section list, one row per section in the same shape as the
university's file, and goes through the same path as an import (scheduler.term_file): rooms, instructors, labs, student groups and
sections taught together are all worked out the same way. What carries over:

  every section still offered, with the time, room and instructor it has in the chosen timetable (a draft's changes come along);
  enrolment as it was (until an expected-enrolment file exists); part of term; dates moved by whole weeks to the new term's start,
  so a class keeps its weekday.

The result is a starting timetable of the new term (solver_version 'rollover', a draft, never approved by itself). The solver then makes a
first draft from it with the chosen settings, and the checker stores what is left to fix, as for any draft. Nothing of the old term changes.

Suggestions to review are listed, not acted on: sections with few students (consider cancelling) and sections that fill their room (consider
a bigger room or a second section; only rooms whose size is known, not guessed). A section is never removed or added automatically.
"""
import hashlib, json, re
from dataclasses import dataclass
from datetime import date, time, timedelta

from .model import load_run, load_term
from .runs import save_solver_draft
from .solver import Settings, solve
from .term_file import ROLLOVER, FileProblem, build_rows, merge, preview

CS = "course_scheduling."
SEASON = {"FA": ("Fall", 10), "SP": ("Spring", 20), "SU": ("Summer", 30)}


@dataclass(frozen=True)
class Plan:
    """What the person chose in the portal's Plan next term dialog."""
    keep: bool = True               # keep times and rooms where they work; off = start fresh (instructors and meeting patterns stay)
    student_clashes: bool = True    # keep required courses of one student group apart
    preferences: bool = True        # use instructors' preferred times
    low_enrolment: int = 5          # list sections with fewer students than this
    time_limit: float = 60.0

    def settings(self) -> Settings:
        base = Settings()
        return Settings(fresh=not self.keep, time_limit=self.time_limit,
                        student_clash=base.student_clash if self.student_clashes else 0, preference=base.preference if self.preferences else 0)


def term_name(term: str) -> str:
    return f"{SEASON.get(term[4:], (term[4:],))[0]} {term[:4]}"


def week_shift(old_start: date, new_start: date) -> timedelta:
    """Whole weeks from one term's start to another's, so a class keeps its weekday."""
    return timedelta(days=round((new_start - old_start).days / 7) * 7)


def _hhmm(t: time) -> str:
    return t.strftime("%I:%M %p")


def _split_course(course_id: str) -> tuple:
    m = re.match(r"^([A-Z]+)(.+)$", course_id)
    return (m.group(1), m.group(2)) if m else (course_id, "")


def rows_from_run(cur, run_id: int, target: str, shift: timedelta) -> list:
    """The chosen timetable written as the new term's section list (the university's file columns), one row per section still offered."""
    year, (_, code) = int(target[:4]), SEASON[target[4:]]
    out = []
    for (sid, course_id, section_code, enrolled, subterm, first, last, title, division, loc, src_bld, src_room, src_days, src_begins, src_ends,
         t_days, t_start, t_end, room_id, room_bld, fid, fname) in cur.execute(
            f"""select s.section_id, s.course_id, s.section_code, s.enrolled, s.subterm, s.first_date, s.last_date,
                       coalesce(src.course_title, s.course_id), src.division, src.location, src.building, src.room, src.days, src.begin_times, src.end_times,
                       t.days, t.start_time, t.end_time, a.room_id, r.building_id, a.faculty_id, f.name
                  from {CS}sections s
                  join {CS}schedule_runs run on run.run_id = %s and run.term_id = s.term_id
                  -- every class still offered in that term: a draft has no row for a class with no time, room or instructor
                  left join {CS}schedule_assignments a on a.section_id = s.section_id and a.run_id = run.run_id
                  left join {CS}source_sections src on src.section_id = s.section_id
                  left join {CS}time_slots t on t.slot_id = a.slot_id
                  left join {CS}rooms r on r.room_id = a.room_id
                  left join {CS}faculty f on f.faculty_id = a.faculty_id
                 where s.is_active order by s.section_id""", (run_id,)):
        subject, number = _split_course(course_id)
        # when: the timetable's time; a class that meets at different times on different days keeps all of them while it is still at the first
        if t_days:
            days, begins, ends = t_days, _hhmm(t_start), _hhmm(t_end)
            if src_days and ";" in src_days:
                d = [x.strip() for x in src_days.split(";")]
                b = [x.strip() for x in (src_begins or "").split(";")]
                e = [x.strip() for x in (src_ends or "").split(";")]
                if len(d) == len(b) == len(e) and (d[0], b[0], e[0]) == (t_days, f"{t_start:%H:%M}", f"{t_end:%H:%M}"):
                    days = "; ".join(d)
                    begins = "; ".join(_hhmm(time.fromisoformat(x)) for x in b)
                    ends = "; ".join(_hhmm(time.fromisoformat(x)) for x in e)
        else:
            days = begins = ends = None
        # where: the timetable's room; with none, what the file said (online, TBA, nothing)
        if room_id:
            bld = room_bld or room_id.split("-")[0]
            building, room = bld, room_id[len(bld) + 1:] if room_id.startswith(bld + "-") else bld
        else:
            building, room = (src_bld, src_room) if src_bld in ("ONLIN", "TBA") or not t_days else ("TBA", "TBA")
        row = {
            "YR_CDE": year, "TRM_CDE": code, "CRS_CDE": f"{subject} {number} {section_code}", "CRS_TITLE": title,
            "LAST_NAME": "Staff" if not fid else (fname or fid).split(" ")[-1], "FIRST_NAME": "TBD" if not fid else " ".join((fname or fid).split(" ")[:-1]),
            "ALL_DAYS": days, "ALL_BEGIN_TIMES": begins, "ALL_END_TIMES": ends,
            "LOCATION": loc, "BUILDING": building, "ROOM": room, "CRS_ENROLLMENT": enrolled or 0, "SUBTERM_CDE": subterm,
            "FIRST_BEGIN_DTE": (first + shift) if first else None, "LAST_END_DTE": (last + shift) if last else None,
            "INSTITUT_DIV_CDE": division,
            "_TEACHER": (fid, fname or fid) if fid else None,
        }
        out.append(row)
    return out


def suggestions(cur, run_id: int, low: int) -> dict:
    """Sections to look at in the new term: classes at a set time with few students (consider cancelling; arranged lessons and internships are
    small by design, so they are left out), or filling a room whose size is known (consider more room)."""
    few = [{"section_id": sid, "enrolled": n} for sid, n in cur.execute(
        f"""select s.section_id, coalesce(s.enrolled, 0) from {CS}sections s join {CS}schedule_runs run on run.run_id = %s and run.term_id = s.term_id
             where s.is_active and s.slot_kind is not null and coalesce(s.enrolled, 0) < %s order by s.enrolled, s.section_id""", (run_id, low))]
    full = [{"section_id": sid, "enrolled": n, "room_id": rid, "capacity": cap} for sid, n, rid, cap in cur.execute(
        f"""select s.section_id, s.enrolled, r.room_id, r.capacity from {CS}schedule_assignments a
              join {CS}sections s on s.section_id = a.section_id and s.is_active
              join {CS}rooms r on r.room_id = a.room_id and not ('capacity' = any(r.estimated))
             where a.run_id = %s and s.enrolled >= r.capacity order by s.section_id""", (run_id,))]
    return {"low_enrolment": few, "full": full}


def _terms(cur):
    return {t: (name, start) for t, name, start in cur.execute("select term_id, term_name, start_date from course_planning.academic_terms")}


def rollover(cur, from_run: int, target: str, plan: Plan = Plan(), by: str = "portal", dry_run: bool = True) -> dict:
    """Carries timetable from_run into term target. dry_run (the default) says what would happen and writes nothing.
    Otherwise saves the starting timetable of the new term and a first draft made from it by the solver. Raises FileProblem in plain words."""
    found = cur.execute(f"select term_id from {CS}schedule_runs where run_id = %s", (from_run,)).fetchone()
    if not found:
        raise FileProblem("There is no such timetable.")
    source = found[0]
    if not re.fullmatch(r"\d{4}(FA|SP|SU)", target or ""):
        raise FileProblem("Choose the term to plan.")
    if target == source:
        raise FileProblem(f"That timetable is already {term_name(source)}. Choose another term.")
    terms = _terms(cur)
    if target not in terms or source not in terms or not terms[target][1] or not terms[source][1]:
        raise FileProblem(f"{term_name(target)} has no start date in the academic calendar yet.")
    if terms[target][1] <= terms[source][1]:
        raise FileProblem(f"{term_name(target)} comes before {term_name(source)}. Plan a later term.")
    existing = cur.execute(f"select count(*) from {CS}schedule_runs where term_id = %s", (target,)).fetchone()[0]
    if existing:
        raise FileProblem(f"{term_name(target)} already has {existing} timetable{'s' if existing != 1 else ''}. "
                          "Import its file there, or plan a term that has none yet.")

    shift = week_shift(terms[source][1], terms[target][1])
    rows = rows_from_run(cur, from_run, target, shift)
    if not rows:
        raise FileProblem("That timetable has no classes still offered.")
    label = f"rollover of timetable {from_run} ({term_name(source)})"
    digest = hashlib.sha256(json.dumps([{k: str(v) for k, v in r.items()} for r in rows], sort_keys=True).encode()).hexdigest()
    data, notes = build_rows(cur, rows, label, digest)
    tips = suggestions(cur, from_run, plan.low_enrolment)
    out = {"term": target, "term_name": term_name(target), "from_run": from_run, "from_term": source, "shift_days": shift.days,
           "sections": len(data["sections"]), "timed": sum(1 for s in data["sections"] if s["slot"]),
           "rooms": len(data["rooms"]), "instructors": len(data["faculty"]), "staff_tbd": sum(1 for s in data["sections"] if not s["teacher"]),
           "first_day": str(min((s["first_date"] for s in data["sections"] if s["first_date"]), default="")) or None, **tips}
    if dry_run:
        preview(cur, data, notes)   # the same checks an import makes; nothing is written
        return out

    extra = {"rolled_from_run": from_run, "from_term": source, "shift_days": shift.days, "plan": plan.__dict__,
             "low_enrolment": [t["section_id"] for t in tips["low_enrolment"]], "full": [t["section_id"] for t in tips["full"]]}
    start_id, start_summary = merge(cur, data, by, kind=ROLLOVER, extra=extra)
    term_id, base = load_run(cur, start_id)
    term = load_term(cur, term_id)
    res = solve(term, base, plan.settings())
    out.update(start_run=start_id, start_summary=start_summary)
    if res.status not in ("optimal", "feasible"):
        out.update(draft_run=None, solver=res.status)
        return out
    draft_id, summary = save_solver_draft(cur, term, base, res, start_id, by)
    out.update(draft_run=draft_id, solver=res.status, summary=summary, moved_time=len(res.moved_time), moved_room=len(res.moved_room),
               unplaced=len(res.unplaced))
    return out
