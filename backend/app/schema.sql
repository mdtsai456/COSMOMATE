-- =========================================================
-- SQLite / DBeaver 專用版本
-- 特色：
-- 1. 不使用 CREATE TRIGGER，避免 DBeaver 對 BEGIN...END 的解析問題
-- 2. 可直接在 DBeaver 用 Alt+X 執行整份 Script
-- 3. 每個 Case 只對應一位 Expert，因此 expert_id 直接放在 cases
-- 4. 一次派發可包含多個 Task
-- 5. Task 完成狀態由 completed_at 自動推導 is_done
-- 6. 權限規則（只有 Parent/Expert 可派發、只能派自己 Case）
--    建議由後端 API 驗證
-- =========================================================

PRAGMA foreign_keys = ON;

-- =========================================================
-- 1. Users
-- Role: Student / Parent / Expert / Admin
-- =========================================================
CREATE TABLE IF NOT EXISTS users (
    user_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    username       TEXT NOT NULL UNIQUE,
    display_name   TEXT NOT NULL,
    role           TEXT NOT NULL
                   CHECK (role IN ('Student', 'Parent', 'Expert', 'Admin')),
    password_hash  TEXT,
    is_active      INTEGER NOT NULL DEFAULT 1
                   CHECK (is_active IN (0, 1)),
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- =========================================================
-- 2. Cases
--
-- 一個 Case：
--   1 Student
--   1 Parent
--   1 Expert
--
-- 一位 Expert 可以管理很多 Case
-- 但每個 Case 只有一位 Expert
-- =========================================================
CREATE TABLE IF NOT EXISTS cases (
    case_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    case_name      TEXT,

    student_id     INTEGER NOT NULL,
    parent_id      INTEGER NOT NULL,
    expert_id      INTEGER NOT NULL,

    -- 已完成、後來被刪除的任務數；學生靠它們得到的等級不會跟著消失。
    removed_done_count INTEGER NOT NULL DEFAULT 0,

    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (student_id)
        REFERENCES users(user_id)
        ON DELETE RESTRICT,

    FOREIGN KEY (parent_id)
        REFERENCES users(user_id)
        ON DELETE RESTRICT,

    FOREIGN KEY (expert_id)
        REFERENCES users(user_id)
        ON DELETE RESTRICT,

    UNIQUE (student_id, parent_id)
);

-- =========================================================
-- 3. Task Assignment
--
-- 一次「派發任務」建立一筆 assignment。
-- 一個 assignment 可以包含多筆 tasks。
--
-- assigned_by：
--   Parent 或 Expert 的 user_id
--
-- 注意：
-- SQLite 無法只靠 CHECK 跨 users 表驗證 role，
-- 因此「只能 Parent / Expert 派發」由後端 API 驗證。
-- =========================================================
CREATE TABLE IF NOT EXISTS task_assignments (
    assignment_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id        INTEGER NOT NULL,
    assigned_by    INTEGER NOT NULL,
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (case_id)
        REFERENCES cases(case_id)
        ON DELETE CASCADE,

    FOREIGN KEY (assigned_by)
        REFERENCES users(user_id)
        ON DELETE RESTRICT
);

-- =========================================================
-- 4. Tasks
--
-- 一個 assignment 可以有很多 task。
--
-- Task 欄位：
--   title
--   content
--   deadline
--   completed_at
--   is_done（自動產生，不可直接修改）
--
-- 狀態：
--   completed_at IS NULL     -> is_done = 0
--   completed_at IS NOT NULL -> is_done = 1
--
-- 完成任務時後端執行：
-- UPDATE tasks
-- SET completed_at = CURRENT_TIMESTAMP
-- WHERE task_id = ?
--   AND completed_at IS NULL;
--
-- 學生按錯時可以復原：completed_at 改回 NULL，
-- 並刪除這次完成所發出的通知。
-- =========================================================
CREATE TABLE IF NOT EXISTS tasks (
    task_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    assignment_id  INTEGER NOT NULL,

    title          TEXT NOT NULL,
    content        TEXT,
    -- 台灣時間，格式固定為 'YYYY-MM-DD HH:MM'，所以可以直接比較先後。
    deadline       TEXT,
    is_periodic    INTEGER NOT NULL DEFAULT 0
                   CHECK (is_periodic IN (0, 1)),

    completed_at   TEXT,

    is_done        INTEGER
                   GENERATED ALWAYS AS (
                       CASE
                           WHEN completed_at IS NULL THEN 0
                           ELSE 1
                       END
                   ) VIRTUAL,

    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (assignment_id)
        REFERENCES task_assignments(assignment_id)
        ON DELETE CASCADE
);

-- =========================================================
-- 5. Notifications（指派／完成／留言／即將截止）
-- 一次派發只發一則，掛在其中最先要做的 Task 上。
-- 一個 Task 的留言，每人最多一則，說的是最新的那一筆；讀了留言就算已讀。
-- 同一時間截止的 Task 只提醒學生一次，也掛在其中一個 Task 上。
-- =========================================================
CREATE TABLE IF NOT EXISTS notifications (
    notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL,
    type            TEXT NOT NULL
                    CHECK (type IN ('task_assigned', 'task_completed', 'task_commented', 'task_due')),
    task_id         INTEGER NOT NULL,
    case_id         INTEGER NOT NULL,
    actor_id        INTEGER NOT NULL,
    is_read         INTEGER NOT NULL DEFAULT 0
                    CHECK (is_read IN (0, 1)),
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE,

    FOREIGN KEY (task_id)
        REFERENCES tasks(task_id)
        ON DELETE CASCADE,

    FOREIGN KEY (case_id)
        REFERENCES cases(case_id)
        ON DELETE CASCADE,

    FOREIGN KEY (actor_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE
);

-- =========================================================
-- Indexes
-- =========================================================
CREATE INDEX IF NOT EXISTS idx_users_role
ON users(role);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
ON notifications(user_id, is_read);

-- 每次更新頁面都要最新的一百則；沒有這個索引，就要先排序這個人的全部通知。
CREATE INDEX IF NOT EXISTS idx_notifications_user_newest
ON notifications(user_id, notification_id);

-- 刪除 Task 時會連帶刪除它的通知；沒有這個索引，每刪一筆就要掃過整張表。
CREATE INDEX IF NOT EXISTS idx_notifications_task
ON notifications(task_id);

-- 每分鐘、以及每次變更之後，都要找出即將截止而還沒提醒過的 Task。
CREATE INDEX IF NOT EXISTS idx_tasks_open_deadline
ON tasks(deadline) WHERE completed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_due
ON notifications(case_id) WHERE type = 'task_due';

-- =========================================================
-- 6. Mood journals（學生每日心情札記）
-- 每個 Case 同一天只保留一筆，可更新。
-- =========================================================
CREATE TABLE IF NOT EXISTS mood_journals (
    journal_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id        INTEGER NOT NULL,
    student_id     INTEGER NOT NULL,
    entry_date     TEXT NOT NULL,
    mood           TEXT NOT NULL
                   CHECK (mood IN ('happy', 'calm', 'okay', 'sad', 'angry')),
    note           TEXT,
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (case_id)
        REFERENCES cases(case_id)
        ON DELETE CASCADE,

    FOREIGN KEY (student_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE,

    UNIQUE (case_id, entry_date)
);

-- =========================================================
-- 7. Task comments（任務留言）
-- 所有任務皆可留言。Expert／Parent 可留言與回覆；Student 僅可閱讀。
-- parent_comment_id 為 NULL 表示主留言，回覆只掛在主留言下。
-- =========================================================
CREATE TABLE IF NOT EXISTS task_comments (
    comment_id         INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id            INTEGER NOT NULL,
    parent_comment_id  INTEGER,
    author_id          INTEGER NOT NULL,
    content            TEXT NOT NULL,
    created_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (task_id)
        REFERENCES tasks(task_id)
        ON DELETE CASCADE,

    FOREIGN KEY (parent_comment_id)
        REFERENCES task_comments(comment_id)
        ON DELETE CASCADE,

    FOREIGN KEY (author_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_task_comments_task
ON task_comments(task_id);

CREATE INDEX IF NOT EXISTS idx_task_comments_parent
ON task_comments(parent_comment_id);

CREATE TABLE IF NOT EXISTS task_comment_reads (
    user_id              INTEGER NOT NULL,
    task_id              INTEGER NOT NULL,
    last_read_comment_id INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, task_id),

    FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE,

    FOREIGN KEY (task_id)
        REFERENCES tasks(task_id)
        ON DELETE CASCADE
);

-- 同上：刪除 Task 時連帶刪除的已讀紀錄。
CREATE INDEX IF NOT EXISTS idx_task_comment_reads_task
ON task_comment_reads(task_id);

CREATE INDEX IF NOT EXISTS idx_cases_parent
ON cases(parent_id);

CREATE INDEX IF NOT EXISTS idx_cases_expert
ON cases(expert_id);

CREATE INDEX IF NOT EXISTS idx_assignment_case
ON task_assignments(case_id);

CREATE INDEX IF NOT EXISTS idx_assignment_assigned_by
ON task_assignments(assigned_by);

-- 含完成與截止時間，統計 Case 近況時不必讀取任務本身。
CREATE INDEX IF NOT EXISTS idx_tasks_assignment_times
ON tasks(assignment_id, completed_at, deadline);

-- =========================================================
-- 8. Push（手機提醒）
-- 每個開啟提醒的瀏覽器一筆；endpoint 是瀏覽器廠商給的網址。
-- 簽章用的金鑰只有一把，第一次有人開啟提醒時由後端產生。
-- =========================================================
CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint       TEXT PRIMARY KEY,
    user_id        INTEGER NOT NULL,
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS push_key (
    only_one       INTEGER PRIMARY KEY CHECK (only_one = 1),
    private_key    TEXT NOT NULL
);

-- =========================================================
-- 9. View：Case 完整資訊
-- =========================================================
CREATE VIEW IF NOT EXISTS v_case_details AS
SELECT
    c.case_id,
    c.case_name,
    c.removed_done_count,

    c.student_id,
    s.display_name AS student_name,

    c.parent_id,
    p.display_name AS parent_name,

    c.expert_id,
    e.display_name AS expert_name,

    c.created_at
FROM cases c
JOIN users s
    ON s.user_id = c.student_id
JOIN users p
    ON p.user_id = c.parent_id
JOIN users e
    ON e.user_id = c.expert_id;
