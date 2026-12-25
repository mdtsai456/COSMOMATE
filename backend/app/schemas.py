"""What the endpoints accept. app/openapi.json tells the same to people."""

from __future__ import annotations

import re
from typing import Any

from app import taiwan
from app.fields import Field, Invalid, Model, list_of, number, one_of, optional, optional_text, parse_id, text

ROLES = ("Student", "Parent", "Expert", "Admin")
MOODS = ("happy", "calm", "okay", "sad", "angry")


def deadline(value: Any, loc: list[Any]) -> str | None:
    given = optional_text(40)(value, loc)
    try:
        return given and taiwan.read_deadline(given)
    except ValueError as exc:
        raise Invalid(loc, f"Value error, {exc}") from None


def day(value: Any, loc: list[Any]) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value, re.ASCII):
        raise Invalid(loc, "String should match pattern 'YYYY-MM-DD'", "string_pattern_mismatch")
    return value


class LoginRequest(Model):
    username = Field(text(100, strip=False, min_length=0))
    password = Field(text(200, strip=False, min_length=0))


class CaseCreateRequest(Model):
    student_id = Field(parse_id)
    parent_id = Field(parse_id)
    case_name = Field(optional_text(100), None)


class TaskItemIn(Model):
    title = Field(text(200))
    content = Field(optional_text(2000), None)
    deadline = Field(deadline, None)


class RecurringPlanIn(Model):
    daily_duration = Field(text(40))
    times_per_week = Field(number(1, 7))
    weeks = Field(number(1, 12))


class AssignmentCreateRequest(Model):
    tasks = Field(list_of(TaskItemIn.parse, 1, 100))
    recurring = Field(optional(RecurringPlanIn.parse), None)

    def check_whole(self, loc: list[Any]) -> None:
        if self.recurring and len(self.tasks) > 1:
            raise Invalid(loc, "Value error, a recurring plan repeats exactly one task")


class TaskUpdateRequest(Model):
    # May be left out, but never null: every task has a title.
    title = Field(text(200), "")
    content = Field(optional_text(2000), None)
    deadline = Field(deadline, None)


class CommentCreateRequest(Model):
    content = Field(text(2000))
    parent_comment_id = Field(optional(parse_id), None)


class NotificationsReadRequest(Model):
    ids = Field(optional(list_of(number(-(2**63), 2**63 - 1))), None)


class MoodUpsertRequest(Model):
    mood = Field(one_of(*MOODS))
    note = Field(optional_text(80), None)
    entry_date = Field(day)
