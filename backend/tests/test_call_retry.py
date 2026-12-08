"""The break before the next automatic call to an unreached lead."""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import ai_ops
from call_retry import HARD_CAP, LADDER_HOURS, band_of, next_retry

IST = ZoneInfo("Asia/Kolkata")
WORKFLOW = {"timezone": "Asia/Kolkata", "calling_window": {"start": "09:30", "end": "19:00"}}


def at(day, hour, minute=0):
    return datetime(2026, 11, day, hour, minute, tzinfo=IST).astimezone(timezone.utc)


def local(moment):
    return moment.astimezone(IST)


def test_the_break_grows_with_each_try_and_stays_inside_calling_hours():
    first, why = next_retry("NO_ANSWER", 1, at(17, 11), WORKFLOW)
    assert first == at(17, 11, 30) and "30 minutes" in why and "1st try" in why
    second, why = next_retry("NO_ANSWER", 2, at(17, 11, 30), WORKFLOW)
    assert second == at(17, 14, 30) and "3 hours" in why
    late, _ = next_retry("NO_ANSWER", 2, at(17, 17, 30), WORKFLOW)  # 8:30 pm is after hours: the next morning
    assert late == at(18, 9, 30)
    assert LADDER_HOURS[0] < LADDER_HOURS[1] < LADDER_HOURS[2]


def test_a_longer_break_moves_to_a_part_of_the_day_not_tried_yet():
    third, why = next_retry("NO_ANSWER", 3, at(17, 11), WORKFLOW, tried_at=[at(17, 10), at(17, 10, 30)])
    assert local(third).date() == at(18, 12).astimezone(IST).date() and band_of(local(third).time()) == "afternoon"
    assert "different time of day" in why


def test_a_lead_who_answered_before_is_tried_at_that_time_of_day():
    when, why = next_retry("NO_ANSWER", 3, at(17, 11), WORKFLOW, tried_at=[at(17, 10)], answered_at=[at(10, 17, 15), at(12, 18)])
    assert band_of(local(when).time()) == "evening" and "when they answered before" in why


def test_busy_and_a_failed_line_get_one_quick_retry():
    busy, why = next_retry("BUSY", 1, at(17, 11), WORKFLOW)
    assert busy == at(17, 11, 20) and "busy" in why
    failed, why = next_retry("TECHNICAL_ISSUE", 1, at(17, 11), WORKFLOW)
    assert failed == at(17, 11, 10) and "failed" in why
    again, _ = next_retry("BUSY", 2, at(17, 11, 20), WORKFLOW)  # busy twice: the normal ladder
    assert again == at(17, 14, 20)


def test_retries_respect_a_custom_calling_window_and_the_hard_cap_is_sane():
    narrow = {"timezone": "Asia/Kolkata", "calling_window": {"start": "10:00", "end": "13:00"}}
    when, _ = next_retry("NO_ANSWER", 4, at(17, 12), narrow, tried_at=[at(17, 10), at(17, 11)])
    assert time_inside(when, 10, 13)
    assert 5 <= HARD_CAP <= 12


def time_inside(moment, start_hour, end_hour):
    hour = local(moment).hour + local(moment).minute / 60
    return start_hour <= hour <= end_hour


def test_the_meeting_setting_defaults_to_a_phone_call_and_old_automatic_choices_are_migrated():
    assert ai_ops.meeting_mode_of({}) == "owner_call"
    assert ai_ops.meeting_mode_of({"meeting_mode": "auto"}) == "owner_call"  # the old default, never chosen by the owner
    assert ai_ops.meeting_mode_of({"meeting_mode": "auto", "meeting_mode_set": True}) == "auto"
    assert ai_ops.meeting_mode_of({"meeting_mode": "admin_first"}) == "app"
    assert ai_ops.meeting_mode_of({"meeting_mode": "nonsense"}) == "owner_call"


def test_necessary_work_is_listed_for_the_settings_page():
    names = " ".join(str(item) for item in ai_ops.NECESSARY_TEXT).lower()
    assert "meeting" in names and "missed" in names
