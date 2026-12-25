from __future__ import annotations

from typing import Annotated, Any, Literal, Self

from pydantic import AfterValidator, BaseModel, Field, StringConstraints, model_validator

from app import taiwan

Role = Literal["Student", "Parent", "Expert", "Admin"]

# Text people type is trimmed on the way in. Required text may not be blank,
# and optional text that is blank counts as left out.
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Title = Annotated[Text, Field(max_length=200)]


def optional_text(max_length: int) -> Any:
    text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=max_length)]
    return Annotated[text | None, AfterValidator(lambda given: given or None)]


Deadline = Annotated[
    optional_text(40), AfterValidator(lambda given: given and taiwan.read_deadline(given))
]

# The largest number SQLite can look for.
Id = Annotated[int, Field(ge=1, le=2**63 - 1)]


class LoginRequest(BaseModel):
    username: str = Field(max_length=100)
    password: str = Field(max_length=200)


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: int
    role: Role


class UserOut(BaseModel):
    user_id: int
    username: str
    display_name: str
    role: Role


class AdminUserOut(BaseModel):
    user_id: int
    username: str
    display_name: str
    role: Role
    email: str | None
    is_active: int
    created_at: str


class CaseOut(BaseModel):
    case_id: int
    case_name: str | None
    student_id: int
    student_name: str
    parent_id: int
    parent_name: str
    expert_id: int
    expert_name: str
    revision: int
    removed_done_count: int
    created_at: str
    updated_at: str


class CaseCreateRequest(BaseModel):
    student_id: Id
    parent_id: Id
    case_name: optional_text(100) = None


class TaskItemIn(BaseModel):
    title: Title
    content: optional_text(2000) = None
    deadline: Deadline = None


class RecurringPlanIn(BaseModel):
    daily_duration: Text = Field(max_length=40)
    times_per_week: int = Field(ge=1, le=7)
    weeks: int = Field(ge=1, le=12)


class AssignmentCreateRequest(BaseModel):
    tasks: list[TaskItemIn] = Field(min_length=1, max_length=100)
    recurring: RecurringPlanIn | None = None

    @model_validator(mode="after")
    def plan_repeats_one_task(self) -> Self:
        if self.recurring and len(self.tasks) > 1:
            raise ValueError("a recurring plan repeats exactly one task")
        return self


class TaskOut(BaseModel):
    task_id: int
    assignment_id: int
    title: str
    content: str | None
    deadline: str | None
    is_done: int
    completed_at: str | None
    assigned_by: int
    assigned_by_name: str
    assigned_by_role: Role
    assigned_at: str
    created_at: str
    updated_at: str
    comment_count: int = 0
    unread_comment_count: int = 0
    is_periodic: int = 0


class AssignmentCreateResponse(BaseModel):
    assignment_id: int
    case_id: int
    tasks: list[TaskOut]


class TaskUpdateRequest(BaseModel):
    # May be left out, but never null: every task has a title.
    title: Title = ""
    content: optional_text(2000) = None
    deadline: Deadline = None


class CommentCreateRequest(BaseModel):
    content: Text = Field(max_length=2000)
    parent_comment_id: Id | None = None


class CommentOut(BaseModel):
    comment_id: int
    task_id: int
    parent_comment_id: int | None
    author_id: int
    author_name: str
    author_role: Role
    content: str
    created_at: str
    replies: list["CommentOut"] = Field(default_factory=list)


NotificationType = Literal["task_assigned", "task_completed"]


class NotificationOut(BaseModel):
    notification_id: int
    type: NotificationType
    task_id: int
    case_id: int
    actor_id: int
    actor_name: str
    actor_role: Role
    task_title: str
    # How many tasks the notification is about: all that are left of an assignment.
    task_count: int
    is_read: int
    created_at: str


class UnreadCountOut(BaseModel):
    count: int


class NotificationsReadRequest(BaseModel):
    ids: list[int] | None = None


MoodKind = Literal["happy", "calm", "okay", "sad", "angry"]


class MoodJournalOut(BaseModel):
    journal_id: int
    case_id: int
    student_id: int
    entry_date: str
    mood: MoodKind
    note: str | None
    created_at: str
    updated_at: str


class MoodUpsertRequest(BaseModel):
    mood: MoodKind
    note: optional_text(80) = None
    entry_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
