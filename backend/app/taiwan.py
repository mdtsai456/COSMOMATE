"""The people using the app live in Taiwan, whatever clock the server keeps."""

from datetime import date, datetime, time, timedelta, timezone

TAIWAN_TIME = timezone(timedelta(hours=8))
# When a task is due that was given only a day.
DUE_TIME = time(18)


def now() -> datetime:
    return datetime.now(TAIWAN_TIME)


def today() -> date:
    return now().date()


def as_deadline(when: datetime) -> str:
    """How a deadline is kept: "2026-12-26 18:00", in Taiwan's time. Sorts by when it is due."""
    if when.tzinfo:
        when = when.astimezone(TAIWAN_TIME).replace(tzinfo=None)
    return when.isoformat(" ", "minutes")


def midnight_in_utc(when: datetime) -> str:
    """When the day began, as the database writes a timestamp: "2026-12-25 16:00:00"."""
    midnight = datetime.combine(when.astimezone(TAIWAN_TIME).date(), time(), TAIWAN_TIME)
    return midnight.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def read_deadline(text: str) -> str:
    """A deadline from an ISO 8601 day, or day and time. Raises ValueError for anything else."""
    try:
        when = datetime.combine(date.fromisoformat(text), DUE_TIME)
    except ValueError:
        when = datetime.fromisoformat(text)
    try:
        return as_deadline(when)
    except OverflowError as exc:
        raise ValueError("a deadline out of range") from exc
