import os
import sqlite3
import subprocess
import sys
from contextlib import closing
from datetime import datetime
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock

import pytest
from botocore.exceptions import ClientError

from app.backup_schedule import latest_run
from app.db import get_connection, init_db
from app.sqlite_backup import backup_and_verify, checksum
from app.taiwan import TAIWAN_TIME


def test_backup_day_changes_at_three_am():
    assert latest_run(datetime(2026, 11, 24, 2, 59, tzinfo=TAIWAN_TIME)).day == 23
    assert latest_run(datetime(2026, 11, 24, 3, 0, tzinfo=TAIWAN_TIME)).day == 24


def test_daily_object_survives_restart_and_is_checked_on_download(tmp_path, monkeypatch):
    database = tmp_path / "app.db"
    monkeypatch.setenv("DATABASE_PATH", str(database))
    init_db()
    with closing(get_connection()) as db:
        db.execute("INSERT INTO users(username, display_name, role) VALUES ('u', 'U', 'Student')")
        db.commit()
    original = checksum(database)
    stored = {}
    s3 = Mock()
    s3.head_object.side_effect = ClientError(
        {"Error": {"Code": "404"}, "ResponseMetadata": {"HTTPStatusCode": 404}}, "HeadObject"
    )

    def put(*, Body, Metadata, IfNoneMatch, **kwargs):
        assert IfNoneMatch == "*"
        stored.update(data=Body.read(), metadata=Metadata)

    s3.put_object.side_effect = put
    s3.get_object.side_effect = lambda **kwargs: {
        "Body": BytesIO(stored["data"]), "Metadata": stored["metadata"]
    }
    backup_and_verify(s3, "bucket", "sqlite/day.db", database)
    s3.head_object.side_effect = None
    backup_and_verify(s3, "bucket", "sqlite/day.db", database)
    s3.put_object.assert_called_once()
    stored["data"] += b"damaged"
    with pytest.raises(ValueError, match="SHA-256"):
        backup_and_verify(s3, "bucket", "sqlite/day.db", database)
    assert checksum(database) == original


def test_a_backup_told_to_stop_leaves_no_copy(tmp_path: Path) -> None:
    database, copies = tmp_path / "app.db", tmp_path / "copies"
    copies.mkdir()
    sqlite3.connect(database).close()
    script = """
import runpy, sys, time
from unittest.mock import Mock
import boto3
from botocore.exceptions import ClientError
s3 = Mock()
s3.head_object.side_effect = ClientError({"ResponseMetadata": {"HTTPStatusCode": 404}}, "HeadObject")
s3.put_object.side_effect = lambda **_: (print("sending", flush=True), time.sleep(30))
boto3.client = lambda *_, **__: s3
sys.argv = ["sqlite_backup", "2026-12-25"]
runpy.run_module("app.sqlite_backup", run_name="__main__")
"""
    names = ("ENDPOINT", "REGION", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "BUCKET")
    env = {**os.environ, **{f"SQLITE_BACKUP_{name}": "x" for name in names}}
    env |= {"DATABASE_PATH": str(database), "TMPDIR": str(copies)}
    command = [sys.executable, "-c", script]
    with subprocess.Popen(command, env=env, stdout=subprocess.PIPE, text=True) as backup:
        assert backup.stdout.readline() == "sending\n"
        assert list(copies.glob("*/snapshot.db"))
        backup.terminate()
    assert backup.returncode == 1
    assert list(copies.iterdir()) == []
