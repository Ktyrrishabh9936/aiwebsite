"""When to call an unreached lead again, and why. Pure rules: no database, no provider.

The first call and its retries are necessary work: they run on their own, whatever the daily plan or the lead-plan
approvals say. What limits them is the owner's own calling set-up: calling hours, the maximum number of attempts,
do-not-call, and the plan's call allowance.

The break before the next try grows with each try and moves to another part of the day, because a lead who did not
pick up at 11 am twice is unlikely to pick up at 11 am the third time. When the lead has answered before, their usual
part of the day is preferred.
"""
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

# Parts of the local day a retry can land in: (name, start, end). Clamped to the workspace's calling hours.
BANDS = (("morning", time(9, 30), time(12, 0)), ("afternoon", time(12, 0), time(16, 0)), ("evening", time(16, 0), time(19, 0)))
# How long to wait after each unanswered try (1st, 2nd, ...); later tries reuse the last entry. Hours.
LADDER_HOURS = (0.5, 3, 20, 24, 48)
BUSY_MINUTES = 20        # busy: they are on another call, so try again soon, once
TECHNICAL_MINUTES = 10   # the line dropped or failed: try again quickly, once
HARD_CAP = 10            # never more calls than this to one lead, even for callbacks the lead asked for

LABELS = {"NO_ANSWER": "did not answer", "BUSY": "was busy", "SWITCHED_OFF": "had the phone switched off", "UNREACHABLE": "could not be reached",
          "TECHNICAL_ISSUE": "the call failed", "DROPPED_CALL": "the call dropped"}


def _zone(workflow):
    try:
        return ZoneInfo(workflow.get("timezone") or "Asia/Kolkata")
    except Exception:
        return ZoneInfo("Asia/Kolkata")


def _window(workflow):
    window = workflow.get("calling_window") or {}

    def parse(text, fallback):
        for candidate in (text, fallback):
            try:
                hours, minutes = str(candidate).split(":")
                return time(int(hours), int(minutes))
            except (ValueError, TypeError):
                continue
        return time(9, 30)
    return parse(window.get("start"), "09:30"), parse(window.get("end"), "19:00")


def band_of(local_time):
    return next((name for name, start, end in BANDS if start <= local_time < end), "evening" if local_time >= time(16, 0) else "morning")


def _in_window(moment, workflow):
    start, end = _window(workflow)
    local = moment.astimezone(_zone(workflow)).time()
    return start <= local <= end if start <= end else local >= start or local <= end


def _next_window_start(moment, workflow):
    if _in_window(moment, workflow):
        return moment
    zone, (start, _) = _zone(workflow), _window(workflow)
    local = moment.astimezone(zone)
    candidate = local.replace(hour=start.hour, minute=start.minute, second=0, microsecond=0)
    if local > candidate:
        candidate += timedelta(days=1)
    return candidate.astimezone(timezone.utc)


def _band_start(day_local, band, workflow):
    """The first moment of ``band`` on ``day_local``'s date that is inside the calling hours, or None."""
    zone, (win_start, win_end) = _zone(workflow), _window(workflow)
    _, start, end = next(item for item in BANDS if item[0] == band)
    begin, finish = max(start, win_start), min(end, win_end)
    if begin >= finish:
        return None
    return day_local.replace(hour=begin.hour, minute=begin.minute, second=0, microsecond=0).astimezone(timezone.utc)


def next_retry(outcome, attempts, now, workflow, tried_at=(), answered_at=()):
    """(when, reason) for the next automatic try after an unanswered call.

    ``attempts`` is how many calls were placed so far (this one included). ``tried_at`` are the times of earlier
    unanswered tries and ``answered_at`` the times the lead did pick up, both as aware datetimes.
    """
    outcome = str(getattr(outcome, "value", outcome) or "NO_ANSWER").upper()
    said = LABELS.get(outcome, "did not answer")
    zone = _zone(workflow)
    if outcome == "BUSY" and attempts <= 1:
        when = _next_window_start(now + timedelta(minutes=BUSY_MINUTES), workflow)
        return when, f"The lead {said}, so the next try is in about {BUSY_MINUTES} minutes."
    if outcome in {"TECHNICAL_ISSUE", "DROPPED_CALL"} and attempts <= 1:
        when = _next_window_start(now + timedelta(minutes=TECHNICAL_MINUTES), workflow)
        return when, f"{said.capitalize()}, so the next try is in about {TECHNICAL_MINUTES} minutes."
    gap = LADDER_HOURS[min(max(attempts, 1), len(LADDER_HOURS)) - 1]
    earliest = now + timedelta(hours=gap)
    if gap < 12:  # a short break: same day if the calling hours allow it
        when = _next_window_start(earliest, workflow)
        return when, f"The lead {said} ({_ordinal(attempts)} try). Trying again after a break of {_hours_text(gap)}."
    # A longer break: a day later, in a part of the day not tried yet (or when they answered before).
    tried = {band_of(moment.astimezone(zone).time()) for moment in [*tried_at, now]}
    liked = [band_of(moment.astimezone(zone).time()) for moment in answered_at]
    preferred = max(set(liked), key=liked.count) if liked else None
    order = ([preferred] if preferred else []) + [name for name, _, _ in BANDS if name not in tried] + [name for name, _, _ in BANDS]
    day = earliest.astimezone(zone)
    for offset in range(3):
        for band in order:
            when = _band_start(day + timedelta(days=offset), band, workflow)
            if when and when >= earliest - timedelta(hours=4):
                why = "when they answered before" if band == preferred else "a different time of day than the earlier tries" if band not in tried else "the next calling hours"
                return when, f"The lead {said} ({_ordinal(attempts)} try). Next try in the {band}, {why}."
    when = _next_window_start(earliest, workflow)
    return when, f"The lead {said} ({_ordinal(attempts)} try). Trying again in the next calling hours."


def _ordinal(number):
    return {1: "1st", 2: "2nd", 3: "3rd"}.get(number, f"{number}th")


def _hours_text(hours):
    return f"{int(hours * 60)} minutes" if hours < 1 else f"{hours:g} hour{'s' if hours != 1 else ''}"


def times_of(values):
    out = []
    for value in values or []:
        try:
            moment = value if isinstance(value, datetime) else datetime.fromisoformat(str(value).replace("Z", "+00:00"))
            out.append(moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc))
        except (ValueError, TypeError):
            continue
    return out
