"""The people using the app live in Taiwan, whatever clock the server keeps."""

from datetime import date, datetime, timedelta, timezone

TAIWAN_TIME = timezone(timedelta(hours=8))


def today() -> date:
    return datetime.now(TAIWAN_TIME).date()
