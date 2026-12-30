//! Read-only SQLite adapter for OpenCode's session database.

use pet_core::opencode::{parse_row, LEGACY_SESSIONS_SQL, SESSIONS_V2_SQL};
use pet_core::Row;
use rusqlite::{types::ValueRef, Connection, OpenFlags};
use std::fs::File;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// File stamp that changes when SQLite writes to the WAL or main DB file.
pub fn stamp(db: &Path) -> Option<(u64, SystemTime)> {
    let wal = db.with_extension("db-wal");
    let meta = File::open(&wal).or_else(|_| File::open(db)).ok()?.metadata().ok()?;
    Some((meta.len(), meta.modified().ok()?))
}

/// Reads recent OpenCode sessions without modifying the database.
pub fn read_opencode_sessions(db_path: &Path) -> Option<Vec<Row>> {
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(db_path, flags).ok()?;
    let _ = conn.busy_timeout(std::time::Duration::from_millis(250));
    let now_ms = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_millis() as i64;

    if let Some(rows) = query_rows(&conn, SESSIONS_V2_SQL, now_ms) {
        if !rows.is_empty() {
            return Some(rows);
        }
    }
    query_rows(&conn, LEGACY_SESSIONS_SQL, now_ms)
}

fn query_rows(conn: &Connection, sql: &str, now_ms: i64) -> Option<Vec<Row>> {
    let mut stmt = conn.prepare(sql).ok()?;
    let cols = stmt.column_count();
    let iter = stmt
        .query_map([now_ms], |row| {
            let mut vals = Vec::with_capacity(cols);
            for i in 0..cols {
                vals.push(value_to_string(row.get_ref(i)?));
            }
            Ok(vals)
        })
        .ok()?;
    let mut out = Vec::new();
    for item in iter.flatten() {
        if let Some(parsed) = parse_row(&item) {
            out.push(parsed);
        }
    }
    Some(out)
}

fn value_to_string(val: ValueRef<'_>) -> String {
    match val {
        ValueRef::Null => String::new(),
        ValueRef::Integer(n) => n.to_string(),
        ValueRef::Real(f) => f.to_string(),
        ValueRef::Text(bytes) | ValueRef::Blob(bytes) => String::from_utf8_lossy(bytes).into_owned(),
    }
}
