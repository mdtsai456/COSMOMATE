"""Checks what a request carries. Each problem names where it is, as the API always did."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, Self

# The largest number SQLite can look for.
LARGEST_ID = 2**63 - 1
REQUIRED: Any = object()

type Check = Callable[[Any, list[Any]], Any]


class Invalid(Exception):
    """Becomes a 422 whose detail is a list."""

    def __init__(self, loc: list[Any], msg: str, kind: str = "value_error") -> None:
        super().__init__(msg)
        self.problems = [{"type": kind, "loc": loc, "msg": msg}]


def text(max_length: int | None = None, *, strip: bool = True, min_length: int = 1) -> Check:
    """Text people type is trimmed on the way in, and may not be blank."""

    def check(value: Any, loc: list[Any]) -> str:
        if not isinstance(value, str):
            raise Invalid(loc, "Input should be a valid string", "string_type")
        try:
            value.encode()
        except UnicodeEncodeError:
            raise Invalid(loc, "Input should be valid Unicode text", "string_unicode") from None
        value = value.strip() if strip else value
        if len(value) < min_length:
            raise Invalid(loc, "String should have at least 1 character", "string_too_short")
        if max_length is not None and len(value) > max_length:
            raise Invalid(loc, f"String should have at most {max_length} characters", "string_too_long")
        return value

    return check


def optional(check: Check) -> Check:
    return lambda value, loc: None if value is None else check(value, loc)


def optional_text(max_length: int) -> Check:
    """Optional text that is blank counts as left out."""
    check = text(max_length, min_length=0)
    return lambda value, loc: None if value is None else check(value, loc) or None


def number(low: int, high: int) -> Check:
    def check(value: Any, loc: list[Any]) -> int:
        try:
            whole = int(value) if isinstance(value, (int, float, str)) else None
            if whole is None or (isinstance(value, float) and whole != value):
                raise ValueError
        except (ValueError, OverflowError):
            raise Invalid(loc, "Input should be a valid integer", "int_parsing") from None
        if whole < low:
            raise Invalid(loc, f"Input should be greater than or equal to {low}", "greater_than_equal")
        if whole > high:
            raise Invalid(loc, f"Input should be less than or equal to {high}", "less_than_equal")
        return whole

    return check


parse_id = number(1, LARGEST_ID)


def one_of(*allowed: str) -> Check:
    def check(value: Any, loc: list[Any]) -> str:
        if not isinstance(value, str) or value not in allowed:
            raise Invalid(loc, f"Input should be {', '.join(map(repr, allowed))}", "literal_error")
        return value

    return check


def truth(value: Any, loc: list[Any]) -> bool:
    if not isinstance(value, bool):
        raise Invalid(loc, "Input should be a valid boolean", "bool_type")
    return value


def list_of(check: Check, low: int = 0, high: int | None = None) -> Check:
    def check_all(value: Any, loc: list[Any]) -> list[Any]:
        if not isinstance(value, list):
            raise Invalid(loc, "Input should be a valid list", "list_type")
        if len(value) < low or (high is not None and len(value) > high):
            raise Invalid(loc, f"List should have {low} to {high} items", "too_long")
        return [check(item, [*loc, at]) for at, item in enumerate(value)]

    return check_all


class Field:
    __slots__ = ("check", "default")

    def __init__(self, check: Check, default: Any = REQUIRED) -> None:
        self.check, self.default = check, default


class Model:
    """What a body holds: a class whose attributes are Fields. Everything unknown is left out."""

    _fields: dict[str, Field]

    def __init_subclass__(cls) -> None:
        cls._fields = {name: field for name, field in vars(cls).items() if isinstance(field, Field)}

    def __init__(self, **given: Any) -> None:
        self._take(given, [])

    @classmethod
    def parse(cls, given: Any, loc: list[Any]) -> Self:
        if not isinstance(given, dict):
            raise Invalid(loc, "Input should be a valid dictionary", "model_attributes_type")
        made = cls.__new__(cls)
        made._take(given, loc)
        return made

    def _take(self, given: dict[str, Any], loc: list[Any]) -> None:
        problems = []
        self.given = [name for name in self._fields if name in given]
        for name, field in self._fields.items():
            try:
                if name in given:
                    value = field.check(given[name], [*loc, name])
                elif field.default is REQUIRED:
                    raise Invalid([*loc, name], "Field required", "missing")
                else:
                    value = field.default
                setattr(self, name, value)
            except Invalid as invalid:
                problems += invalid.problems
        if problems:
            refusal = Invalid(loc, "")
            refusal.problems = problems
            raise refusal
        self.check_whole(loc)

    def check_whole(self, loc: list[Any]) -> None:
        """For what no field can tell by itself."""


def copy_with[M: Model](model: M, **changes: Any) -> M:
    """The same with other values, which are the server's own and not checked again."""
    made = object.__new__(type(model))
    made.__dict__.update(model.__dict__, **changes)
    return made
