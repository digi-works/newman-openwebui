"""Moving one class by hand (screen 7): the times and rooms that make sense for it, and what is already busy. Pure, no database.

Sensible means what the solver itself would consider: the same meeting pattern (days per week and minutes), a slot of the right kind,
never a time its instructor can't teach, and rooms of the type the class needs. Busy is reported, not hidden, so a person can still
choose it and see the clash when the change is checked. Sections taught together move as one class; a partner college or hospital
sets its own time, so those classes can't be moved here.
"""
from .checker import SLOT_FITS, WHOLE_SITES
from .model import Assignment, Term
from .solver import _pattern


def _label(slot) -> str:
    return f"{slot.days} {slot.start:%H:%M}-{slot.end:%H:%M}"


def move_options(term: Term, rows: list, section_id: str) -> dict:
    by = {a.section_id: a for a in rows}
    s = term.sections.get(section_id)
    if s is None:
        raise KeyError(section_id)
    a = by.get(section_id) or Assignment(section_id)
    if not s.slot_kind:
        return {"movable": False, "why": "This class has no set time (online on its own time, or arranged), so there is nothing to move."}

    g = term.together.get(section_id)
    members = sorted(x for x, cg in term.together.items() if cg == g and x in by and by[x].slot_id == a.slot_id and by[x].faculty_id == a.faculty_id) if g else [section_id]
    members = members or [section_id]
    secs = [term.sections[m] for m in members]
    if any(x.required_room_type in WHOLE_SITES for x in secs) and a.slot_id:
        return {"movable": False, "why": "A partner college or hospital sets this class's time, so it can't be moved here."}

    campus = [x for x in secs if x.required_room_type and x.required_room_type not in WHOLE_SITES]
    room_type = campus[0].required_room_type if campus else None
    seats = sum(x.seat_cap for x in campus)
    fid = a.faculty_id
    base = term.slots.get(a.slot_id) if a.slot_id else None
    fits = SLOT_FITS.get(s.slot_kind, {s.slot_kind})
    mine = set(members)

    def clashes(slot, other_id):
        o = by[other_id]
        os_ = term.slots.get(o.slot_id) if o.slot_id else None
        return os_ is not None and slot.overlaps(os_) and any(term.sections[m].same_weeks(term.sections[other_id]) for m in members if other_id in term.sections)

    times = []
    for x in sorted(term.slots.values(), key=lambda v: (v.days, v.start)):
        if base and (_pattern(x) != _pattern(base) or x.kind not in fits | {base.kind}):
            continue
        if not base and x.kind not in fits:
            continue
        if fid and any(w.overlaps(x) for w in term.unavailable.get(fid, [])):
            continue
        busy = sorted(o for o, r in by.items() if o not in mine and fid and r.faculty_id == fid and o in term.sections and clashes(x, o))
        times.append({"slot_id": x.slot_id, "label": _label(x), "current": x.slot_id == a.slot_id, "instructor_busy_with": busy})

    rooms = []
    if room_type:
        cands = [r for r in term.rooms.values() if r.is_active and r.room_type == room_type]
        for r in sorted(cands, key=lambda r: (r.capacity < seats, r.capacity, r.room_id)):
            # which classes are in the room at each time, so a person can see what they would clash with
            busy_with = {t["slot_id"]: ids for t in times
                         if (ids := sorted(o for o, x in by.items() if o not in mine and x.room_id == r.room_id and o in term.sections
                                           and clashes(term.slots[t["slot_id"]], o)))}
            rooms.append({"room_id": r.room_id, "capacity": r.capacity, "capacity_guessed": "capacity" in r.estimated,
                          "fits": r.capacity >= seats, "current": r.room_id == a.room_id, "busy_at": sorted(busy_with), "busy_with": busy_with})

    return {"movable": True, "section_id": section_id, "members": members, "slot_id": a.slot_id, "room_id": a.room_id, "faculty_id": fid,
            "room_type": room_type, "seats": seats, "times": times, "rooms": rooms,
            # what to send back to try or apply a move: every member moves to the new time; campus members also to the new room
            "campus_members": [x.section_id for x in campus],
            "member_rows": [{"section_id": m, "room_id": by[m].room_id if m in by else None, "faculty_id": by[m].faculty_id if m in by else None} for m in members]}
