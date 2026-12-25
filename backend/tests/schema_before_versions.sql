
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    user_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    username       TEXT NOT NULL UNIQUE,
    display_name   TEXT NOT NULL,
    role           TEXT NOT NULL
                   CHECK (role IN ('Student', 'Parent', 'Expert', 'Admin')),
    email          TEXT UNIQUE,
    password_hash  TEXT,
    is_active      INTEGER NOT NULL DEFAULT 1
                   CHECK (is_active IN (0, 1)),
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS student_parent_links (
    link_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id     INTEGER NOT NULL,
    parent_id      INTEGER NOT NULL,
    relationship   TEXT,
    is_active      INTEGER NOT NULL DEFAULT 1
                   CHECK (is_active IN (0, 1)),
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (student_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE,

    FOREIGN KEY (parent_id)
        REFERENCES users(user_id)
        ON DELETE CASCADE,

    UNIQUE (student_id, parent_id)
);

CREATE TABLE IF NOT EXISTS cases (
    case_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    case_name      TEXT,

    student_id     INTEGER NOT NULL,
    parent_id      INTEGER NOT NULL,
    expert_id      INTEGER NOT NULL,

    status         TEXT NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'closed')),

    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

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

CREATE TABLE IF NOT EXISTS tasks (
    task_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    assignment_id  INTEGER NOT NULL,

    title          TEXT NOT NULL,
    content        TEXT,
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

CREATE TABLE IF NOT EXISTS notifications (
    notification_id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL,
    type            TEXT NOT NULL
                    CHECK (type IN ('task_assigned', 'task_completed')),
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

CREATE INDEX IF NOT EXISTS idx_users_role
ON users(role);

CREATE INDEX IF NOT EXISTS idx_notifications_user
ON notifications(user_id);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
ON notifications(user_id, is_read);

CREATE INDEX IF NOT EXISTS idx_notifications_task
ON notifications(task_id);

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

CREATE INDEX IF NOT EXISTS idx_mood_journals_case_date
ON mood_journals(case_id, entry_date);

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

CREATE INDEX IF NOT EXISTS idx_task_comment_reads_task
ON task_comment_reads(task_id);

CREATE INDEX IF NOT EXISTS idx_student_parent_student
ON student_parent_links(student_id);

CREATE INDEX IF NOT EXISTS idx_student_parent_parent
ON student_parent_links(parent_id);

CREATE INDEX IF NOT EXISTS idx_cases_student
ON cases(student_id);

CREATE INDEX IF NOT EXISTS idx_cases_parent
ON cases(parent_id);

CREATE INDEX IF NOT EXISTS idx_cases_expert
ON cases(expert_id);

CREATE INDEX IF NOT EXISTS idx_assignment_case
ON task_assignments(case_id);

CREATE INDEX IF NOT EXISTS idx_assignment_assigned_by
ON task_assignments(assigned_by);

CREATE INDEX IF NOT EXISTS idx_tasks_assignment
ON tasks(assignment_id);

CREATE INDEX IF NOT EXISTS idx_tasks_deadline
ON tasks(deadline);

CREATE INDEX IF NOT EXISTS idx_tasks_completed_at
ON tasks(completed_at);

CREATE VIEW IF NOT EXISTS v_case_details AS
SELECT
    c.case_id,
    c.case_name,
    c.status,

    c.student_id,
    s.display_name AS student_name,

    c.parent_id,
    p.display_name AS parent_name,

    c.expert_id,
    e.display_name AS expert_name,

    c.created_at,
    c.updated_at
FROM cases c
JOIN users s
    ON s.user_id = c.student_id
JOIN users p
    ON p.user_id = c.parent_id
JOIN users e
    ON e.user_id = c.expert_id;

CREATE VIEW IF NOT EXISTS v_task_details AS
SELECT
    t.task_id,
    ta.assignment_id,
    ta.case_id,

    c.case_name,

    c.student_id,
    s.display_name AS student_name,

    c.parent_id,
    p.display_name AS parent_name,

    c.expert_id,
    e.display_name AS expert_name,

    t.title,
    t.content,
    t.deadline,

    t.is_done,
    t.completed_at,

    ta.assigned_by,
    a.display_name AS assigned_by_name,
    a.role AS assigned_by_role,

    ta.created_at AS assigned_at,
    t.created_at,
    t.updated_at
FROM tasks t
JOIN task_assignments ta
    ON ta.assignment_id = t.assignment_id
JOIN cases c
    ON c.case_id = ta.case_id
JOIN users s
    ON s.user_id = c.student_id
JOIN users p
    ON p.user_id = c.parent_id
JOIN users e
    ON e.user_id = c.expert_id
JOIN users a
    ON a.user_id = ta.assigned_by;

