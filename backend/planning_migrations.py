def migrate_planning(db):
    """Add planning fields without rebuilding existing tables or losing history."""
    def add(table, name, definition):
        columns = {row['name'] for row in db.execute(f'PRAGMA table_info({table})')}
        if name in columns:
            return False
        db.execute(f'ALTER TABLE {table} ADD COLUMN {name} {definition}')
        return True

    if add('work_items', 'progress_state', "TEXT NOT NULL DEFAULT 'backlog'"):
        db.execute('UPDATE work_items SET progress_state=status')
    if add('work_items', 'estimate_confirmed', 'INTEGER NOT NULL DEFAULT 0'):
        db.execute('UPDATE work_items SET estimate_confirmed=1 WHERE accepted_points IS NOT NULL')
    add('work_items', 'confirmed_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL')
    add('work_items', 'confirmed_at', 'TEXT')
    add('work_items', 'blocked_reason', "TEXT NOT NULL DEFAULT ''")
    add('work_items', 'finished_at', 'TEXT')
    add('work_items', 'reporting_team_id', 'INTEGER REFERENCES teams(id) ON DELETE SET NULL')
    if add('sprints', 'lifecycle_status', "TEXT NOT NULL DEFAULT 'planned'"):
        db.execute('UPDATE sprints SET lifecycle_status=status')
    add('sprints', 'scrum_master_id', 'INTEGER REFERENCES users(id) ON DELETE SET NULL')
    add('sprints', 'cancelled_at', 'TEXT')
    new_snapshot = add('sprint_work_items', 'started_points', 'REAL')
    new_reporting = add('sprint_work_items', 'reporting_team_id', 'INTEGER REFERENCES teams(id) ON DELETE SET NULL')
    add('sprint_work_items', 'finished_status', 'TEXT')
    db.executescript('''
        CREATE TABLE IF NOT EXISTS work_item_teams (
            work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
            team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            PRIMARY KEY (work_item_id,team_id)
        );
        CREATE TABLE IF NOT EXISTS work_item_developers (
            work_item_id INTEGER NOT NULL REFERENCES work_items(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            PRIMARY KEY (work_item_id,user_id)
        );
        CREATE TABLE IF NOT EXISTS sprint_teams (
            sprint_id INTEGER NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
            team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
            PRIMARY KEY (sprint_id,team_id)
        );
        CREATE TABLE IF NOT EXISTS sprint_scope_events (
            id INTEGER PRIMARY KEY,
            sprint_id INTEGER NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
            work_item_id INTEGER REFERENCES work_items(id) ON DELETE SET NULL,
            actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            event_type TEXT NOT NULL,
            before_points REAL NOT NULL DEFAULT 0,
            after_points REAL NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
    ''')
    db.execute('INSERT OR IGNORE INTO sprint_teams SELECT id,team_id FROM sprints')
    # Backfill historical snapshots once; subsequent starts set these explicitly.
    if new_snapshot:
        db.execute('''UPDATE sprint_work_items SET started_points=committed_points
                  WHERE started_points IS NULL AND sprint_id IN
                  (SELECT id FROM sprints WHERE started_at IS NOT NULL)''')
    if new_reporting:
        db.execute('''UPDATE sprint_work_items SET reporting_team_id=(SELECT team_id FROM sprints WHERE id=sprint_id)
                  WHERE reporting_team_id IS NULL AND sprint_id IN
                  (SELECT id FROM sprints WHERE started_at IS NOT NULL)''')
    db.execute('''UPDATE sprint_work_items SET finished_status=CASE WHEN completed_points IS NOT NULL THEN 'done' ELSE 'backlog' END
                  WHERE finished_status IS NULL AND sprint_id IN
                  (SELECT id FROM sprints WHERE lifecycle_status IN ('completed','cancelled'))''')
