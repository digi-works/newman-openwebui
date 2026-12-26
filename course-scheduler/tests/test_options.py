"""Moving a class by hand: the options offered for one class on the small hand-made term. No database needed."""
from scheduler.model import Assignment
from scheduler.options import move_options
from test_checker import CLEAN, edit, make_term


def test_a_lecture_is_offered_times_of_the_same_pattern_and_rooms_of_its_type():
    out = move_options(make_term(), CLEAN, "HIS-1")
    assert out["movable"] and out["slot_id"] == "MWF-1000" and out["room_id"] == "L1" and out["seats"] == 25
    assert [t["slot_id"] for t in out["times"]] == ["MWF-0900", "MWF-1000"]          # MWF 50 minutes only; TR is not the same pattern
    assert {r["room_id"] for r in out["rooms"]} == {"L1", "L2", "BIG", "SMALL"}       # lecture rooms; the closed one and the lab are left out
    assert next(r for r in out["rooms"] if r["room_id"] == "SMALL")["fits"] is False


def test_busy_rooms_and_a_busy_instructor_are_shown_not_hidden():
    out = move_options(make_term(), CLEAN, "HIS-1")
    t9 = next(t for t in out["times"] if t["slot_id"] == "MWF-0900")
    assert t9["instructor_busy_with"] == ["HIS-2"]                                  # P2 teaches HIS-2 at 9:00
    assert next(r for r in out["rooms"] if r["room_id"] == "L1")["busy_at"] == ["MWF-0900"]   # BIO-LEC is in L1 at 9:00
    assert next(r for r in out["rooms"] if r["room_id"] == "BIG")["busy_at"] == []
    assert next(r for r in out["rooms"] if r["room_id"] == "L1")["busy_with"] == {"MWF-0900": ["BIO-LEC"]}   # names the class in the room


def test_never_a_time_the_instructor_cannot_teach():
    out = move_options(make_term(), edit("HIS-1", slot_id="TR-0930"), "HIS-1")      # P2 can't teach on TR
    assert all("TR" not in t["slot_id"] for t in out["times"])


def test_a_lab_gets_lab_times_and_lab_rooms():
    out = move_options(make_term(), CLEAN, "BIO-LAB")
    assert {t["slot_id"] for t in out["times"]} <= {"LAB-M-0800", "LAB-R-1300"}
    assert [r["room_id"] for r in out["rooms"]] == ["SL"]


def test_a_class_with_no_set_time_has_nothing_to_move():
    assert move_options(make_term(), CLEAN, "ONL")["movable"] is False


def test_sections_taught_together_move_as_one():
    term = make_term()
    term.together = {"HIS-1": "G1", "HIS-2": "G1"}
    rows = edit("HIS-2", slot_id="MWF-1000", room_id="L1")                         # met together: same time, same instructor
    out = move_options(term, rows, "HIS-1")
    assert out["members"] == ["HIS-1", "HIS-2"] and out["seats"] == 50
    assert all(r["capacity"] >= 50 for r in out["rooms"] if r["fits"])
