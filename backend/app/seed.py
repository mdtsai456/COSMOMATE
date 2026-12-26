"""Demo accounts and cases, created only where they are missing."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta

from app import taiwan
from app.auth import hash_password
from app.tasks import expand_recurring_dates

SEED_PASSWORD = "password123"

DEMO_USERS = [
    ("admin001", "管理者", "Admin"),
    ("expert001", "專家 A", "Expert"),
    ("expert002", "專家 B", "Expert"),
    ("parent001", "家長 A", "Parent"),
    ("parent002", "家長 B", "Parent"),
    ("parent003", "家長 C", "Parent"),
    ("student001", "學生 A", "Student"),
    ("student002", "學生 B", "Student"),
    ("student003", "學生 C", "Student"),
]

DEMO_CASES = [
    ("Case-S001", "student001", "parent001", "expert001"),
    ("Case-S002", "student002", "parent002", "expert001"),
    ("Case-S003", "student003", "parent003", "expert002"),
]

# 30 天心情（舊→新）：前半偏穩定正向，近 14 天走弱後略回升，讓 EWMA 顯示下降。
S001_MOOD_DAYS: list[tuple[str, str] | None] = [
    ("happy", "今天練習很順利，睡得比較好。"),
    ("calm", "下午有點累，晚上還算平靜。"),
    ("happy", "和家人一起吃飯，心情不錯。"),
    ("okay", "功課普通，沒有特別起伏。"),
    ("calm", "呼吸練習有幫上忙。"),
    ("happy", "被稱讚有進步，很開心。"),
    ("calm", "作息有跟上，感覺穩定。"),
    ("happy", "完成任務後有成就感。"),
    ("okay", "白天還好，晚上有點煩。"),
    None,  # 缺記一筆，模擬漏填
    ("calm", "散步後比較放鬆。"),
    ("happy", "今天狀態很好。"),
    ("okay", "平平常常的一天。"),
    ("calm", "睡前記得做放鬆。"),
    ("happy", "週末過得愉快。"),
    ("calm", "新的一週開始，還算穩。"),
    ("okay", "有點提不起勁，但有完成作業。"),
    ("calm", "專家說可以放慢步調。"),
    ("okay", "心情普通，不太想說話。"),
    ("sad", "和同學鬧不愉快，很難過。"),
    ("okay", "有比較好一點，但還是悶。"),
    ("sad", "晚上睡不著，一直想事情。"),
    ("angry", "被念了好幾次，很生氣。"),
    ("sad", "生氣過後變得低落。"),
    ("okay", "勉強完成任務，沒有力氣多寫。"),
    ("sad", "不太想出門，只想待在房裡。"),
    None,
    ("angry", "又因為螢幕時間被唸。"),
    ("sad", "知道自己該做，可是做不到。"),
    ("okay", "今天有回穩一點，至少有寫札記。"),
]


def _insert_assignment(
    conn: sqlite3.Connection,
    case_id: int,
    assigned_by: int,
    created_at: str,
    items: list[tuple[str, str | None, str | None, int, str | None, str]],
) -> list[int]:
    cur = conn.execute(
        """
        INSERT INTO task_assignments (case_id, assigned_by, created_at)
        VALUES (?, ?, ?)
        """,
        (case_id, assigned_by, created_at),
    )
    assignment_id = int(cur.lastrowid)
    task_ids: list[int] = []
    for title, content, deadline, is_periodic, completed_at, task_created in items:
        inserted = conn.execute(
            """
            INSERT INTO tasks (
                assignment_id, title, content, deadline, is_periodic,
                completed_at, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                assignment_id,
                title,
                content,
                deadline,
                is_periodic,
                completed_at,
                task_created,
                completed_at or task_created,
            ),
        )
        task_ids.append(int(inserted.lastrowid))
    return task_ids


def _seed_timeline(
    conn: sqlite3.Connection, case_id: int, student_id: int, parent_id: int, expert_id: int
) -> None:
    """Fill the first demo case with 30 days of moods, tasks and comments."""
    today = taiwan.today()
    start = today - timedelta(days=len(S001_MOOD_DAYS) - 1)

    for offset, entry in enumerate(S001_MOOD_DAYS):
        if entry is None:
            continue
        mood, note = entry
        entry_date = (start + timedelta(days=offset)).isoformat()
        stamped = f"{entry_date} 21:10:00"
        conn.execute(
            """
            INSERT INTO mood_journals (
                case_id, student_id, entry_date, mood, note, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (case_id, student_id, entry_date, mood, note, stamped, stamped),
        )

    expert_items: list[tuple[str, str | None, str | None, int, str | None, str]] = []
    parent_items: list[tuple[str, str | None, str | None, int, str | None, str]] = []

    # Pairs of one expert task and one parent task.
    daily_catalog = [
        ("寫下三件小事", "把今天發生的三件小事寫下來，不一定要正面。"),
        ("準時上床", "22:30 前上床，手機放到客廳。"),
        ("短散步 15 分鐘", "出門走一圈，回來在札記寫一句話。"),
        ("整理書包", "睡前把明天要用的東西放進書包。"),
        ("情緒辨識練習", "選一個情緒詞，寫下為什麼會有這種感覺。"),
        ("一起吃晚餐", "晚餐時不滑手機，講一件今天的事。"),
    ]

    def stamp(day: date, hour: str) -> str:
        return f"{day.isoformat()} {hour}"

    for offset in range(len(S001_MOOD_DAYS)):
        day = start + timedelta(days=offset)
        days_ago = (today - day).days
        pair = (offset % 3) * 2
        expert_spec = daily_catalog[pair]
        parent_spec = daily_catalog[pair + 1]
        if days_ago >= 14:
            expert_done, parent_done = True, True
        elif days_ago >= 7:
            expert_done, parent_done = True, offset % 3 != 0
        elif days_ago >= 3:
            expert_done, parent_done = offset % 2 == 0, offset % 2 == 1
        else:
            expert_done, parent_done = False, False
        if days_ago == 0:
            expert_done, parent_done = True, False
        for spec, done, bucket in (
            (expert_spec, expert_done, expert_items),
            (parent_spec, parent_done, parent_items),
        ):
            title, content = spec
            bucket.append(
                (
                    title,
                    content,
                    stamp(day, "18:00"),
                    0,
                    stamp(day, "09:40:00") if done else None,  # UTC, 17:40 in Taiwan
                    stamp(day, "09:00:00"),
                )
            )

    plan_start = today - timedelta(days=27)
    every_other_day = [(plan_start + timedelta(days=n)).isoweekday() for n in (0, 2, 4)]
    breath_dates = expand_recurring_dates(plan_start, every_other_day, 4)
    total_breath = len(breath_dates)
    for index, day in enumerate(breath_dates, start=1):
        days_ago = (today - day).days
        done = days_ago >= 2
        expert_items.append(
            (
                "正念呼吸",
                f"每次 10分鐘（第 {index}/{total_breath} 次）",
                stamp(day, "18:00"),
                1,
                stamp(day, "09:25:00") if done else None,  # UTC, 17:25 in Taiwan
                stamp(day, "08:30:00"),
            )
        )

    expert_items.insert(
        0,
        (
            "穩定作息練習",
            "連續一週把起床、吃飯、睡覺時間寫下來。",
            stamp(start, "18:00"),
            0,
            stamp(start, "09:15:00"),  # UTC, 17:15 in Taiwan
            stamp(start, "08:00:00"),
        ),
    )

    expert_ids = _insert_assignment(
        conn, case_id, expert_id, stamp(start, "08:00:00"), expert_items
    )
    _insert_assignment(conn, case_id, parent_id, stamp(start, "08:20:00"), parent_items)

    comment_task_id = expert_ids[-3]
    cur = conn.execute(
        """
        INSERT INTO task_comments (task_id, parent_comment_id, author_id, content, created_at)
        VALUES (?, NULL, ?, ?, ?)
        """,
        (
            comment_task_id,
            expert_id,
            "這次有把情緒寫具體，很好。下次可以再補上當時發生什麼事。",
            stamp(today - timedelta(days=2), "12:05:00"),  # UTC, 20:05 in Taiwan
        ),
    )
    parent_comment_id = int(cur.lastrowid)
    conn.execute(
        """
        INSERT INTO task_comments (task_id, parent_comment_id, author_id, content, created_at)
        VALUES (?, ?, ?, ?, ?)
        """,
        (
            comment_task_id,
            parent_comment_id,
            parent_id,
            "我們晚上有一起看他寫的內容，他比較願意講了。",
            stamp(today - timedelta(days=1), "13:40:00"),  # UTC, 21:40 in Taiwan
        ),
    )


def seed_accounts(conn: sqlite3.Connection) -> list[int]:
    """Create the missing demo users and cases. Returns the ids of the cases created."""
    known = {row["username"] for row in conn.execute("SELECT username FROM users")}
    # Hashing is slow on purpose, so a restart that has nobody to add does without.
    missing = [user for user in DEMO_USERS if user[0] not in known]
    password_hash = hash_password(SEED_PASSWORD) if missing else ""
    conn.executemany(
        """
        INSERT INTO users (username, display_name, role, email, password_hash)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (username) DO NOTHING
        """,
        [
            (username, name, role, f"{username}@example.com", password_hash)
            for username, name, role in missing
        ],
    )
    user_ids = {
        row["username"]: row["user_id"]
        for row in conn.execute("SELECT username, user_id FROM users")
    }

    created = []
    for case_name, student, parent, expert in DEMO_CASES:
        pair = (user_ids[student], user_ids[parent])
        case = conn.execute(
            """
            INSERT INTO cases (case_name, student_id, parent_id, expert_id)
            VALUES (?, ?, ?, ?)
            ON CONFLICT (student_id, parent_id) DO NOTHING
            RETURNING case_id
            """,
            (case_name, *pair, user_ids[expert]),
        ).fetchone()
        if case is not None:
            created.append(case["case_id"])
    return created


def seed_demo_data(conn: sqlite3.Connection) -> None:
    """The demo accounts, plus a filled-in timeline when Case-S001 is new."""
    for case_id in seed_accounts(conn):
        case = conn.execute("SELECT * FROM cases WHERE case_id = ?", (case_id,)).fetchone()
        if case["case_name"] == "Case-S001":
            _seed_timeline(
                conn, case_id, case["student_id"], case["parent_id"], case["expert_id"]
            )
    conn.commit()
