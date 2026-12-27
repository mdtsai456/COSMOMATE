"""What the endpoints accept. app/openapi.json tells the same to people."""

from __future__ import annotations

import re
from typing import Any

from app import taiwan
from app.fields import (
    Field, Invalid, Model, list_of, number, one_of, optional, optional_text, parse_id, text, truth,
)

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


def weekdays(value: Any, loc: list[Any]) -> list[int]:
    """Monday is 1 and Sunday 7, as in ISO 8601."""
    return sorted(set(list_of(number(1, 7), 1, 7)(value, loc)))


def new_username(value: Any, loc: list[Any]) -> str:
    name = text(40)(value, loc)
    if not re.fullmatch(r"[A-Za-z0-9._-]+", name):
        raise Invalid(loc, "Value error, letters, digits, dots, hyphens and underscores only")
    return name


password = text(200, strip=False)


class LoginRequest(Model):
    username = Field(text(100, strip=False, min_length=0))
    password = Field(text(200, strip=False, min_length=0))


class PasswordChangeRequest(Model):
    current = Field(password)
    new = Field(password)


class UserCreateRequest(Model):
    username = Field(new_username)
    display_name = Field(text(60))
    # An Admin is made on the server itself, by app.accounts.
    role = Field(one_of("Student", "Parent", "Expert"))
    password = Field(password)


class UserUpdateRequest(Model):
    display_name = Field(text(60), None)
    password = Field(password, None)
    is_active = Field(truth, None)


class PushRequest(Model):
    endpoint = Field(text(2000))


class CaseCreateRequest(Model):
    student_id = Field(parse_id)
    parent_id = Field(parse_id)
    case_name = Field(optional_text(100), None)


class CaseUpdateRequest(Model):
    expert_id = Field(parse_id)


class TaskItemIn(Model):
    title = Field(text(200))
    content = Field(optional_text(2000), None)
    deadline = Field(deadline, None)


class RecurringPlanIn(Model):
    daily_duration = Field(text(40))
    weekdays = Field(weekdays)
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
    # Longer than when it is assigned: a plan adds a line to it.
    content = Field(optional_text(2100), None)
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
