import sqlite3
from contextlib import contextmanager
from pathlib import Path

DATABASE = Path(__file__).with_name("taskcraft.sqlite3")


@contextmanager
def connect(*, write=False):
    connection = sqlite3.connect(DATABASE)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        with connection:
            if write:
                connection.execute("BEGIN IMMEDIATE")
            yield connection
    finally:
        connection.close()


def initialize_database():
    with connect() as db:
        # Older local databases require projects to have exactly one team. Rebuild
        # that table so a project may be created before teams are attached.
        columns = db.execute("PRAGMA table_info(projects)").fetchall()
        team_id_column = next((column for column in columns if column["name"] == "team_id"), None)
        if team_id_column is not None and team_id_column["notnull"]:
            db.execute("PRAGMA foreign_keys = OFF")
            db.executescript("""
                BEGIN;
                ALTER TABLE work_items RENAME TO work_items_legacy;
                ALTER TABLE projects RENAME TO projects_legacy;
                CREATE TABLE projects (
                    id INTEGER PRIMARY KEY,
                    team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
                    name TEXT NOT NULL,
                    organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
                    allow_work_item_creation TEXT NOT NULL DEFAULT 'team_members'
                        CHECK (allow_work_item_creation IN ('team_members', 'team_leads')),
                    -- BEGIN OPTIONAL: route preference is stored but currently not configured or enforced.
                    change_request_route TEXT NOT NULL DEFAULT 'project_manager'
                        CHECK (change_request_route IN ('project_manager', 'team_lead')),
                    -- END OPTIONAL BACKEND BLOCK
                    estimator_project TEXT NOT NULL DEFAULT ''
                );
                INSERT INTO projects (id, team_id, name)
                    SELECT id, team_id, name FROM projects_legacy;
                CREATE TABLE work_items (
                    id INTEGER PRIMARY KEY,
                    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                    title TEXT NOT NULL,
                    description TEXT NOT NULL,
                    suggested_points REAL,
                    accepted_points REAL,
                    status TEXT NOT NULL DEFAULT 'backlog'
                        CHECK (status IN ('backlog','in_progress','done'))
                );
                INSERT INTO work_items (id, project_id, title, description)
                    SELECT id, project_id, title, description FROM work_items_legacy;
                DROP TABLE work_items_legacy;
                DROP TABLE projects_legacy;
                COMMIT;
            """)
            db.execute("PRAGMA foreign_keys = ON")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL DEFAULT '',
                username TEXT,
                google_sub TEXT,
                email_verified INTEGER NOT NULL DEFAULT 1 CHECK (email_verified IN (0,1))
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS organizations (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                owner_id INTEGER NOT NULL REFERENCES users(id)
            );
            CREATE TABLE IF NOT EXISTS teams (
                id INTEGER PRIMARY KEY,
                organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
                name TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS team_members (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
                role TEXT NOT NULL CHECK (role IN ('team_lead', 'member')),
                PRIMARY KEY (user_id, team_id)
            );
            CREATE TABLE IF NOT EXISTS invitations (
                code TEXT PRIMARY KEY,
                email TEXT NOT NULL,
                team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
                invited_by INTEGER NOT NULL REFERENCES users(id),
                accepted INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                expires_at TEXT NOT NULL,
                accepted_at TEXT
            );
            CREATE TABLE IF NOT EXISTS email_verification_tokens (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                expires_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY,
                team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
                name TEXT NOT NULL,
                organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
                allow_work_item_creation TEXT NOT NULL DEFAULT 'team_members'
                    CHECK (allow_work_item_creation IN ('team_members', 'team_leads')),
                -- BEGIN OPTIONAL: route preference is stored but currently not configured or enforced.
                change_request_route TEXT NOT NULL DEFAULT 'project_manager'
                    CHECK (change_request_route IN ('project_manager', 'team_lead')),
                -- END OPTIONAL BACKEND BLOCK
                estimator_project TEXT NOT NULL DEFAULT ''
            );
            CREATE TABLE IF NOT EXISTS project_teams (
                project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
                PRIMARY KEY (project_id, team_id)
            );
            CREATE TABLE IF NOT EXISTS project_members (
                project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                role TEXT NOT NULL CHECK (role IN ('project_manager', 'member')),
                PRIMARY KEY (project_id, user_id)
            );
            CREATE TABLE IF NOT EXISTS work_items (
                id INTEGER PRIMARY KEY,
                project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                suggested_points REAL,
                accepted_points REAL,
                status TEXT NOT NULL DEFAULT 'backlog'
                    CHECK (status IN ('backlog','in_progress','done'))
            );
            CREATE TABLE IF NOT EXISTS work_item_history (
                id INTEGER PRIMARY KEY,
                work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
                actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                event_type TEXT NOT NULL,
                details TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS change_requests (
                id INTEGER PRIMARY KEY,
                project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
                requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                rationale TEXT NOT NULL,
                proposed_description TEXT NOT NULL,
                status TEXT NOT NULL CHECK (status IN (
                    'awaiting_team_lead', 'awaiting_project_manager', 'accepted', 'declined'
                )),
                reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                review_note TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS change_request_impacts (
                request_id INTEGER NOT NULL REFERENCES change_requests(id) ON DELETE CASCADE,
                work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
                reason TEXT NOT NULL DEFAULT '',
                resolved_at TEXT,
                resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
                resolution_note TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (request_id, work_item_id)
            );
            CREATE TABLE IF NOT EXISTS notifications (
                id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                kind TEXT NOT NULL,
                title TEXT NOT NULL,
                body TEXT NOT NULL,
                project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
                work_item_id INTEGER REFERENCES work_items(id) ON DELETE CASCADE,
                change_request_id INTEGER REFERENCES change_requests(id) ON DELETE CASCADE,
                read_at TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS sprints (
                id INTEGER PRIMARY KEY,
                project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                goal TEXT NOT NULL DEFAULT '',
                start_date TEXT NOT NULL,
                end_date TEXT NOT NULL,
                target_points REAL NOT NULL DEFAULT 0 CHECK (target_points >= 0),
                planned_points REAL,
                status TEXT NOT NULL DEFAULT 'planned'
                    CHECK (status IN ('planned','active','completed')),
                created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                started_at TEXT,
                completed_at TEXT,
                CHECK (end_date > start_date)
            );
            CREATE TABLE IF NOT EXISTS sprint_work_items (
                sprint_id INTEGER NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
                work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
                committed_points REAL NOT NULL,
                completed_points REAL,
                added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                removed_at TEXT,
                completed_at TEXT,
                PRIMARY KEY (sprint_id, work_item_id)
            );
        """)
        existing_user_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(users)").fetchall()
        }
        if "username" not in existing_user_columns:
            db.execute("ALTER TABLE users ADD COLUMN username TEXT")
        if "google_sub" not in existing_user_columns:
            db.execute("ALTER TABLE users ADD COLUMN google_sub TEXT")
        if "email_verified" not in existing_user_columns:
            # Existing local accounts predate verification and remain trusted.
            db.execute("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1")
        if "photo_version" not in existing_user_columns:
            db.execute("ALTER TABLE users ADD COLUMN photo_version TEXT")
        db.execute('''CREATE TABLE IF NOT EXISTS user_photos (
            user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            image BLOB NOT NULL
        )''')
        db.execute("""CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique
                    ON users(username COLLATE NOCASE) WHERE username IS NOT NULL AND username <> ''""")
        db.execute("""CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_unique
                    ON users(google_sub) WHERE google_sub IS NOT NULL""")
        invitation_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(invitations)").fetchall()
        }
        if "created_at" not in invitation_columns:
            db.execute("ALTER TABLE invitations ADD COLUMN created_at TEXT")
        if "expires_at" not in invitation_columns:
            db.execute("ALTER TABLE invitations ADD COLUMN expires_at TEXT")
        if "accepted_at" not in invitation_columns:
            db.execute("ALTER TABLE invitations ADD COLUMN accepted_at TEXT")
        db.execute("""UPDATE invitations SET created_at=COALESCE(created_at,CURRENT_TIMESTAMP),
                    expires_at=COALESCE(expires_at,datetime('now','+14 days'))
                    WHERE created_at IS NULL OR expires_at IS NULL""")
        existing_impact_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(change_request_impacts)").fetchall()
        }
        if "resolved_at" not in existing_impact_columns:
            db.execute("ALTER TABLE change_request_impacts ADD COLUMN resolved_at TEXT")
        if "resolved_by" not in existing_impact_columns:
            db.execute("ALTER TABLE change_request_impacts ADD COLUMN resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL")
        if "resolution_note" not in existing_impact_columns:
            db.execute("ALTER TABLE change_request_impacts ADD COLUMN resolution_note TEXT NOT NULL DEFAULT ''")
        # Additive migration for databases created after the nullable team_id migration.
        existing_work_item_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(work_items)").fetchall()
        }
        if "suggested_points" not in existing_work_item_columns:
            db.execute("ALTER TABLE work_items ADD COLUMN suggested_points REAL")
        if "accepted_points" not in existing_work_item_columns:
            db.execute("ALTER TABLE work_items ADD COLUMN accepted_points REAL")
        if "status" not in existing_work_item_columns:
            db.execute("ALTER TABLE work_items ADD COLUMN status TEXT NOT NULL DEFAULT 'backlog'")
        existing_project_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(projects)").fetchall()
        }
        if "estimator_project" not in existing_project_columns:
            db.execute("ALTER TABLE projects ADD COLUMN estimator_project TEXT NOT NULL DEFAULT ''")
        db.execute("INSERT OR IGNORE INTO project_teams (project_id, team_id) "
                   "SELECT id, team_id FROM projects WHERE team_id IS NOT NULL")
        db.execute("""INSERT OR IGNORE INTO project_members (project_id,user_id,role)
                    SELECT p.id,tm.user_id,'project_manager' FROM projects p
                    JOIN team_members tm ON tm.team_id=p.team_id WHERE tm.role='team_lead'""")
        db.execute("""UPDATE projects SET organization_id = (
                        SELECT organization_id FROM teams WHERE teams.id = projects.team_id
                    ) WHERE organization_id IS NULL AND team_id IS NOT NULL""")
        # Existing project creators cannot be inferred. Preserve team access and
        # allow existing team leads to manage those projects until reassigned.
        from .planning_migrations import migrate_planning
        migrate_planning(db)
