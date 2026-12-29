use chrono::{Duration, Local, NaiveDate};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::collections::HashMap;
use tauri::State;

#[path = "backup.rs"]
pub mod backup;
#[path = "library.rs"]
pub mod library;

pub struct Database {
    conn: Mutex<Connection>,
    audio_dirs: Vec<PathBuf>,
}

impl Database {
    pub fn open(app_data_dir: PathBuf, resource_dir: Option<PathBuf>) -> rusqlite::Result<Self> {
        fs::create_dir_all(&app_data_dir).map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?;
        let mut conn = Connection::open(app_data_dir.join("pintype.sqlite3"))?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA foreign_keys=ON;
             CREATE TABLE IF NOT EXISTS attempts (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               item_text TEXT NOT NULL,
               expected TEXT NOT NULL,
               typed TEXT NOT NULL,
               correct INTEGER NOT NULL,
               mode TEXT NOT NULL,
               elapsed_ms INTEGER NOT NULL DEFAULT 0,
               tags_json TEXT NOT NULL DEFAULT '[]',
               created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
             );
             CREATE INDEX IF NOT EXISTS idx_attempts_created ON attempts(created_at DESC);
             CREATE TABLE IF NOT EXISTS mistakes (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               item_text TEXT NOT NULL,
               expected TEXT NOT NULL,
               typed TEXT NOT NULL,
               category TEXT NOT NULL,
               count INTEGER NOT NULL DEFAULT 1,
               last_seen TEXT NOT NULL,
               UNIQUE(item_text, expected, typed, category)
             );
             CREATE INDEX IF NOT EXISTS idx_mistakes_count ON mistakes(count DESC, last_seen DESC);
             CREATE TABLE IF NOT EXISTS custom_words (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               word TEXT NOT NULL UNIQUE,
               pinyin TEXT NOT NULL,
               note TEXT NOT NULL DEFAULT '',
               created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
             );
             CREATE TABLE IF NOT EXISTS articles (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               title TEXT NOT NULL,
               content TEXT NOT NULL,
               tokens_json TEXT NOT NULL,
               created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
             );
             CREATE TABLE IF NOT EXISTS assessments (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS game_events (event_id TEXT PRIMARY KEY);
             CREATE TABLE IF NOT EXISTS game_runs (id TEXT PRIMARY KEY, payload TEXT NOT NULL, created_at TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS article_progress (
               article_key TEXT PRIMARY KEY,
               next_index INTEGER NOT NULL,
               total INTEGER NOT NULL
             );"
        )?;
        // A title edit invalidates other editors, but not an active practice session.
        let migration = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        for (table, column) in [("articles", "revision"), ("articles", "edit_version"),
                                ("article_progress", "progress_version")] {
            let exists: bool = migration.query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info(?1) WHERE name=?2)",
                params![table, column], |row| row.get(0)
            )?;
            if !exists {
                migration.execute(&format!("ALTER TABLE {table} ADD COLUMN {column} INTEGER NOT NULL DEFAULT 0"), [])?;
            }
        }
        migration.commit()?;
        // Do not recreate the single-mode index once both modes have checkpoints.
        let has_modes: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('typing_runs') WHERE name='plain')",
            [], |row| row.get(0)
        )?;
        if !has_modes {
            let migration = conn.unchecked_transaction()?;
            migration.execute_batch(include_str!("../migrations/006_typing_runs.sql"))?;
            migration.execute_batch(include_str!("../migrations/008_typing_modes.sql"))?;
            migration.commit()?;
        }
        conn.execute_batch(include_str!("../migrations/007_survival.sql"))?;
        conn.execute_batch(include_str!("../migrations/009_endless.sql"))?;
        conn.execute_batch(include_str!("../migrations/010_library.sql"))?;
        let has_review_state: bool = conn.query_row(
            "SELECT COUNT(*) > 0 FROM pragma_table_info('mistakes') WHERE name='correct_streak'", [], |row| row.get(0)
        )?;
        if !has_review_state {
            conn.execute("ALTER TABLE mistakes ADD COLUMN correct_streak INTEGER NOT NULL DEFAULT 0", [])?;
        }
        let has_context: bool = conn.query_row(
            "SELECT COUNT(*) > 0 FROM pragma_table_info('mistakes') WHERE name='context'", [], |row| row.get(0)
        )?;
        if !has_context {
            conn.execute("ALTER TABLE mistakes ADD COLUMN context TEXT NOT NULL DEFAULT ''", [])?;
        }
        let has_schedule: bool = conn.query_row("SELECT COUNT(*) > 0 FROM pragma_table_info('mistakes') WHERE name='review_due'", [], |row| row.get(0))?;
        if !has_schedule {
            conn.execute_batch("BEGIN;
              ALTER TABLE mistakes ADD COLUMN review_due TEXT NOT NULL DEFAULT '';
              ALTER TABLE mistakes ADD COLUMN review_last TEXT NOT NULL DEFAULT '';
              ALTER TABLE mistakes ADD COLUMN review_checks INTEGER NOT NULL DEFAULT 0;
              ALTER TABLE mistakes ADD COLUMN review_correct INTEGER NOT NULL DEFAULT 0;
              UPDATE mistakes SET correct_streak=0, review_due=date('now','localtime');
              COMMIT;")?;
        }
        let mut audio_dirs = vec![app_data_dir.join("resources").join("audio")];
        if let Some(resources) = resource_dir {
            audio_dirs.push(resources.join("audio"));
        }
        Ok(Self { conn: Mutex::new(conn), audio_dirs })
    }
}

#[derive(Debug, Deserialize)]
pub struct AttemptInput {
    pub item_text: String,
    pub expected: String,
    pub typed: String,
    pub correct: bool,
    pub mode: String,
    pub elapsed_ms: i64,
    pub tags: Vec<String>,
    pub progress: Option<ArticleProgress>,
    pub context: Option<String>,
    pub event_id: Option<String>,
    pub paper: Option<serde_json::Value>,
    pub survival: Option<serde_json::Value>,
    pub endless: Option<serde_json::Value>,
    pub flow: Option<serde_json::Value>,
}

#[derive(Debug, Serialize, Clone)]
pub struct Attempt {
    id: i64,
    item_text: String,
    expected: String,
    typed: String,
    correct: bool,
    mode: String,
    elapsed_ms: i64,
    tags: Vec<String>,
    created_at: String,
}

#[derive(Debug, Serialize)]
pub struct Mistake {
    id: i64,
    item_text: String,
    expected: String,
    typed: String,
    category: String,
    count: i64,
    last_seen: String,
    correct_streak: i64,
    review_due: String,
    review_last: String,
    review_checks: i64,
    review_correct: i64,
    context: String,
}

#[derive(Debug, Serialize)]
pub struct CustomWord {
    id: i64,
    word: String,
    pinyin: String,
    note: String,
    created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ArticleToken {
    text: String,
    pinyin: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    sentence: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    start: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    end: Option<usize>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ArticleProgress {
    article_key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    article_revision: Option<i64>,
    #[serde(default)]
    progress_version: i64,
    next_index: i64,
    total: i64,
}

#[derive(Debug, Serialize)]
pub struct SpeedDay {
    day: String, plain: bool, runs: i64, chars: i64, elapsed: i64, missed: i64,
}

#[derive(Debug, Serialize)]
pub struct DailyCount { day: String, count: i64, correct_count: i64, game_right: i64, kinds: i64 }

#[derive(Debug, Serialize)]
pub struct Article {
    id: i64,
    revision: i64,
    edit_version: i64,
    title: String,
    content: String,
    tokens: Vec<ArticleToken>,
    created_at: String,
}

#[derive(Debug, Serialize)]
pub struct Snapshot {
    favorites: Vec<library::Favorite>,
    favorite_articles: Vec<i64>,
    flights: Vec<serde_json::Value>,
    attempts: Vec<Attempt>,
    papers: Vec<serde_json::Value>,
    flows: Vec<serde_json::Value>,
    speed_days: Vec<SpeedDay>,
    recent: Vec<Attempt>,
    mistakes: Vec<Mistake>,
    words: Vec<CustomWord>,
    articles: Vec<Article>,
    today_count: i64,
    streak_days: i64,
    total_count: i64,
    correct_count: i64,
    mode_counts: HashMap<String, i64>,
    daily_counts: Vec<DailyCount>,
    progress: Vec<ArticleProgress>,
}

fn lock(db: &Database) -> Result<std::sync::MutexGuard<'_, Connection>, String> {
    // Recover the guard if a previous command panicked; transactions roll back on unwind.
    Ok(db.conn.lock().unwrap_or_else(|poison| poison.into_inner()))
}

#[tauri::command]
pub fn get_snapshot(db: State<'_, Database>) -> Result<Snapshot, String> {
    let conn = lock(&db)?;
    read_snapshot(&conn)
}

// A syntactically valid JSON value can still be unreadable by the UI.
fn checked_record(table: &str, row: serde_json::Value, raw: String) -> Result<serde_json::Value,String> {
    let value = serde_json::from_str(&raw).map_err(|e| format!("{table} 存档解析失败，{e}"))?;
    if !row.as_array().is_some_and(|fields| backup::valid_payload(table, fields, &value)) {
        return Err(format!("{table} 存档结构或进度异常，原始记录已保留。"));
    }
    Ok(value)
}

fn read_snapshot(conn:&Connection) -> Result<Snapshot,String> {
    let mut fav_stmt=conn.prepare("SELECT text,pinyin,context FROM favorites ORDER BY id DESC").map_err(err)?;
    let favorites=fav_stmt.query_map([],|r|Ok(library::Favorite{text:r.get(0)?,pinyin:r.get(1)?,context:r.get(2)?}))
        .map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
    let mut marks=conn.prepare("SELECT article_id FROM favorite_articles").map_err(err)?;
    let favorite_articles=marks.query_map([],|r|r.get(0)).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
    let since = (Local::now().date_naive() - Duration::days(13)).to_string();
    let mut attempts_stmt = conn.prepare("SELECT id,item_text,expected,typed,correct,mode,elapsed_ms,tags_json,created_at FROM attempts WHERE CASE WHEN length(created_at)=10 THEN created_at ELSE COALESCE(date(created_at,'localtime'),substr(created_at,1,10)) END>=?1 OR id IN (SELECT id FROM attempts ORDER BY id DESC LIMIT 500) ORDER BY id DESC").map_err(err)?;
    let mut attempts = attempts_stmt.query_map([&since], |row| {
        let tags_json: String = row.get(7)?;
        Ok(Attempt { id: row.get(0)?, item_text: row.get(1)?, expected: row.get(2)?, typed: row.get(3)?, correct: row.get::<_, i64>(4)? != 0, mode: row.get(5)?, elapsed_ms: row.get(6)?, tags: serde_json::from_str(&tags_json).unwrap_or_default(), created_at: row.get(8)? })
    }).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;

    let mut mistakes_stmt = conn.prepare("SELECT id,item_text,expected,typed,category,count,last_seen,correct_streak,context,review_due,review_last,review_checks,review_correct FROM mistakes ORDER BY count DESC,last_seen DESC").map_err(err)?;
    let mistakes = mistakes_stmt.query_map([], |row| Ok(Mistake { id: row.get(0)?, item_text: row.get(1)?, expected: row.get(2)?, typed: row.get(3)?, category: row.get(4)?, count: row.get(5)?, last_seen: row.get(6)?, correct_streak: row.get(7)?, context: row.get(8)?, review_due: row.get(9)?, review_last: row.get(10)?, review_checks: row.get(11)?, review_correct: row.get(12)? })).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;

    let mut words_stmt = conn.prepare("SELECT id,word,pinyin,note,created_at FROM custom_words ORDER BY id DESC").map_err(err)?;
    let words = words_stmt.query_map([], |row| Ok(CustomWord { id: row.get(0)?, word: row.get(1)?, pinyin: row.get(2)?, note: row.get(3)?, created_at: row.get(4)? })).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;

    let mut articles_stmt = conn.prepare("SELECT id,title,content,tokens_json,created_at,revision,edit_version FROM articles ORDER BY id DESC").map_err(err)?;
    let articles = articles_stmt.query_map([], |row| {
        let tokens_json: String = row.get(3)?;
        Ok(Article { revision: row.get(5)?, edit_version: row.get(6)?, id: row.get(0)?, title: row.get(1)?, content: row.get(2)?, tokens: serde_json::from_str(&tokens_json).unwrap_or_default(), created_at: row.get(4)? })
    }).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;

    let total_count: i64 = conn.query_row("SELECT COUNT(*) FROM attempts WHERE mode NOT LIKE 'retry:%'", [], |row| row.get(0)).map_err(err)?;
    let today = Local::now().format("%Y-%m-%d").to_string();
    let today_count: i64 = conn.query_row("SELECT COUNT(*) FROM attempts WHERE mode NOT LIKE 'retry:%' AND CASE WHEN length(created_at)=10 THEN created_at ELSE COALESCE(date(created_at,'localtime'),substr(created_at,1,10)) END=?1", params![today], |row| row.get(0)).map_err(err)?;
    let mut dates_stmt = conn.prepare("SELECT DISTINCT CASE WHEN length(created_at)=10 THEN created_at ELSE COALESCE(date(created_at,'localtime'),substr(created_at,1,10)) END FROM attempts WHERE mode NOT LIKE 'retry:%' ORDER BY 1 DESC").map_err(err)?;
    let dates = dates_stmt.query_map([], |row| row.get::<_, String>(0)).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
    let streak_days = calculate_streak(dates, today);
    let correct_count: i64 = conn.query_row("SELECT COUNT(*) FROM attempts WHERE correct=1 AND mode NOT LIKE 'retry:%'", [], |row| row.get(0)).map_err(err)?;
    let mut modes_stmt = conn.prepare("SELECT mode,COUNT(*) FROM attempts GROUP BY mode").map_err(err)?;
    let mode_counts = modes_stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))).map_err(err)?.collect::<rusqlite::Result<HashMap<_, _>>>().map_err(err)?;
    let mut daily_stmt = conn.prepare("SELECT CASE WHEN length(created_at)=10 THEN created_at ELSE COALESCE(date(created_at,'localtime'),substr(created_at,1,10)) END,COUNT(*),SUM(correct),
        SUM(CASE WHEN mode IN ('rain','sprint','boss','survival','endless') THEN correct ELSE 0 END),
        COUNT(DISTINCT CASE WHEN correct=1 THEN replace(mode,'plain:','') END)
        FROM attempts WHERE mode NOT LIKE 'retry:%' GROUP BY 1 ORDER BY 1 DESC").map_err(err)?;
    let daily_counts = daily_stmt.query_map([], |row| Ok(DailyCount { day: row.get(0)?, count: row.get(1)?, correct_count: row.get(2)?, game_right: row.get(3)?, kinds: row.get(4)? })).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
    let mut progress_stmt = conn.prepare("SELECT article_key,next_index,total,progress_version FROM article_progress").map_err(err)?;
    let progress = progress_stmt.query_map([], |row| Ok(ArticleProgress { article_revision:None, progress_version: row.get(3)?, article_key: row.get(0)?, next_index: row.get(1)?, total: row.get(2)? })).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
    let local_day = |s: &str| {
        chrono::DateTime::parse_from_rfc3339(s).ok()
            .map(|dt| dt.with_timezone(&Local).date_naive())
            .or_else(|| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
            .map(|date| date.to_string())
    };
    let recent = attempts.iter().filter(|a| local_day(&a.created_at).is_some_and(|d| d.as_str() >= since.as_str()) && !a.mode.starts_with("retry:")).cloned().collect();
    attempts.truncate(500);
    let mut reports = conn.prepare("SELECT id, payload, CASE WHEN length(updated_at)=10 THEN updated_at ELSE COALESCE(date(updated_at,'localtime'),substr(updated_at,1,10)) END FROM assessments ORDER BY updated_at DESC, rowid DESC").map_err(err)?;
    let papers = reports.query_map([], |r| Ok((r.get::<_,String>(0)?, r.get::<_,String>(1)?, r.get::<_,String>(2)?))).map_err(err)?
        .map(|row| {
            let (id, payload, day) = row.map_err(err)?;
            let mut paper = checked_record("assessments", serde_json::json!([id]), payload)?;
            if paper["completedDay"].is_null() && paper["items"].is_array() &&
                paper["items"].as_array().map(Vec::len) == paper["results"].as_array().map(Vec::len) {
                paper["completedDay"] = day.into();
            }
            Ok(paper)
        })
        .collect::<Result<Vec<_>,String>>()?;
    let mut runs = conn.prepare(
        "SELECT id,article_id,finished,plain,payload FROM typing_runs WHERE finished=0 OR id IN
          (SELECT id FROM typing_runs WHERE finished=1 AND plain=0 ORDER BY updated_at DESC LIMIT 20)
          OR id IN (SELECT id FROM typing_runs WHERE finished=1 AND plain=1 ORDER BY updated_at DESC LIMIT 20)
          ORDER BY updated_at DESC"
    ).map_err(err)?;
    let flows = runs.query_map([], |r| {
        let fields = serde_json::json!([r.get::<_,String>(0)?, r.get::<_,i64>(1)?, r.get::<_,i64>(2)?,
            null, null, r.get::<_,i64>(3)?]);
        Ok((fields, r.get::<_,String>(4)?))
    }).map_err(err)?
        .map(|row| {
            let (fields, raw) = row.map_err(err)?;
            checked_record("typing_runs", fields, raw)
        })
        .collect::<Result<Vec<_>, String>>()?;
    // The recent history list is capped. Trend totals include every qualifying
    // completion in the current and previous 30-day windows.
    let mut speed_stmt = conn.prepare(
        "WITH finished_runs AS (
            SELECT date(updated_at,'localtime') AS day, plain,
                   json_extract(payload,'$.total') AS chars,
                   json_extract(payload,'$.elapsed') AS elapsed,
                   json_extract(payload,'$.missed') AS missed
            FROM typing_runs WHERE finished=1)
         SELECT day,plain,COUNT(*),SUM(chars),SUM(elapsed),SUM(missed)
         FROM finished_runs WHERE day>=?1 AND elapsed>=1000 AND chars>0
         GROUP BY day,plain ORDER BY day DESC"
    ).map_err(err)?;
    let speed_since = (Local::now().date_naive() - Duration::days(59)).to_string();
    let speed_days = speed_stmt.query_map([speed_since], |r| Ok(SpeedDay {
        day:r.get(0)?, plain:r.get(1)?, runs:r.get(2)?, chars:r.get(3)?,
        elapsed:r.get(4)?, missed:r.get(5)?,
    })).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
    let mut flights_stmt = conn.prepare(
        "SELECT id,active,turn,payload FROM endless_runs ORDER BY active DESC, updated_at DESC"
    ).map_err(err)?;
    let flights = flights_stmt.query_map([], |r| {
        let fields = serde_json::json!([r.get::<_,String>(0)?, r.get::<_,i64>(1)?, r.get::<_,i64>(2)?]);
        Ok((fields, r.get::<_,String>(3)?))
    }).map_err(err)?
        .map(|row| {
            let (fields, raw) = row.map_err(err)?;
            checked_record("endless_runs", fields, raw)
        })
        .collect::<Result<Vec<serde_json::Value>,String>>()?;
    Ok(Snapshot { favorites,favorite_articles, flights, attempts, recent, papers, flows, speed_days, mistakes, words, articles, today_count, streak_days, total_count, correct_count, mode_counts, daily_counts, progress })
}

fn calculate_streak(dates: Vec<String>, today: String) -> i64 {
    let Ok(today_date) = NaiveDate::parse_from_str(&today, "%Y-%m-%d") else { return 0; };
    let mut expected = today_date;
    if !dates.iter().any(|d| d == &today) { expected -= Duration::days(1); }
    let mut streak = 0;
    for date in dates {
        let Ok(parsed) = NaiveDate::parse_from_str(&date, "%Y-%m-%d") else { continue; };
        if parsed == expected { streak += 1; expected -= Duration::days(1); }
        else if parsed < expected { break; }
    }
    streak
}

#[tauri::command]
pub fn save_attempt(input: AttemptInput, db: State<'_, Database>) -> Result<(), String> {
    record_attempt(input, &db)
}

const FLOW_CHANGED: &str = "连打进度已变化，请重新读取。";

fn article_matches(conn:&Connection, article:i64, version:i64) -> Result<bool,String> {
    conn.query_row("SELECT EXISTS(SELECT 1 FROM articles WHERE id=?1 AND revision=?2)",
        params![article,version], |r|r.get(0)).map_err(err)
}

// 1.0.0 queued no article revision. Match the answered glyph, not just the
// cursor: a same-length replacement may also have migrated as revision zero.
fn check_legacy_answer(conn: &Connection, article: i64, cursor: i64, total: i64, input: &AttemptInput) -> Result<(),String> {
    let raw: String = conn.query_row("SELECT tokens_json FROM articles WHERE id=?1", [article], |row| row.get(0)).map_err(err)?;
    let tokens: Vec<ArticleToken> = serde_json::from_str(&raw).map_err(|_| FLOW_CHANGED)?;
    let position = cursor - i64::from(input.correct);
    let mut count = 0;
    let mut matched = false;
    for token in tokens {
        let mut sounds = token.pinyin.split_whitespace();
        for ch in token.text.chars() {
            let sound = sounds.next().ok_or(FLOW_CHANGED)?;
            if count == position {
                matched = input.item_text == ch.to_string() && input.expected == sound;
            }
            count += 1;
        }
        if sounds.next().is_some() { return Err(FLOW_CHANGED.into()); }
    }
    if count != total || !matched { return Err(FLOW_CHANGED.into()); }
    Ok(())
}

fn check_article(conn:&Connection, article:i64, flow:&serde_json::Value) -> Result<(),String> {
    if article <= 0 { return Ok(()); }
    // Pre-upgrade answers belong to revision zero. Deleted articles cannot
    // create new typing runs even when their first answer was still pending.
    let version = flow["articleRevision"].as_i64().unwrap_or(0);
    if !article_matches(conn,article,version)? {return Err(FLOW_CHANGED.into());}
    // A pre-upgrade queue could recreate a run with the old article length.
    // Only replace that exact unfinished run, within the new write transaction.
    if let Some(old)=flow["replaces"].as_str().filter(|_|flow["rev"].as_i64().unwrap_or(0)<=1) {
        let total:i64=conn.query_row(
            "SELECT sum(1+length(trim(json_extract(t.value,'$.pinyin')))-length(replace(trim(json_extract(t.value,'$.pinyin')),' ',''))) FROM articles a,json_each(a.tokens_json) t WHERE a.id=?1",
            [article],|r|r.get(0)).map_err(err)?;
        if flow["total"]!=total {return Err(FLOW_CHANGED.into());}
        conn.execute("DELETE FROM typing_runs WHERE id=?1 AND article_id=?2 AND plain=?3 AND finished=0
            AND (json_extract(payload,'$.total')<>?4 OR coalesce(json_extract(payload,'$.articleRevision'),0)<>?5)",
            params![old,article,flow["plain"].as_bool().unwrap_or(false),total,version]).map_err(err)?;
    }
    Ok(())
}

// Project only the two unfinished pre-1.0.2 built-in routes into the new
// syllable coordinates. Never change a completed run or a user article.
fn projected_cursor(article:i64, old_total:i64, cursor:i64, total:i64) -> Option<i64> {
    if total==old_total { return Some(cursor); }
    let at = match (article,old_total,total) {
        (-29,80,79)=>56,
        (-51,75,74)=>38,
        _=>return None,
    };
    (0..old_total).contains(&cursor).then_some(cursor-i64::from(cursor>at))
}

// Pausing may happen before the first completed syllable. Persist the clock
// independently, never overwriting a newer answer or adding to daily totals.
fn checkpoint_flow_time(conn: &Connection, flow: &serde_json::Value) -> Result<(), String> {
    let id = flow["id"].as_str().ok_or("缺少连打编号")?;
    let article = flow["articleId"].as_i64().ok_or("缺少连打文章编号")?;
    check_article(conn, article, flow)?;
    let elapsed = flow["elapsed"].as_i64().filter(|v| *v >= 0).ok_or("连打时间异常")?;
    let cursor = flow["cursor"].as_i64().ok_or("缺少连打位置")?;
    let total = flow["total"].as_i64().ok_or("缺少连打总字数")?;
    let updated = flow["updated"].as_str().ok_or("缺少连打时间")?;
    let plain = flow["plain"].as_bool().unwrap_or(false);
    if !(0..total).contains(&cursor) { return Err("连打位置异常".into()); }
    let mut saved_cursor=cursor;
    if matches!((article,total),(-29,79)|(-51,74)) {
        use rusqlite::OptionalExtension;
        let previous: Option<(i64,i64)> = conn.query_row(
            "SELECT json_extract(payload,'$.total'),json_extract(payload,'$.cursor') FROM typing_runs WHERE id=?1",
            [id], |r| Ok((r.get(0)?,r.get(1)?))).optional().map_err(err)?;
        if let Some((old_total,old_cursor))=previous {
            if projected_cursor(article,old_total,old_cursor,total)!=Some(cursor) {
                return Err(FLOW_CHANGED.into());
            }
            saved_cursor=old_cursor;
        }
    }
    let changed = conn.execute(
        "UPDATE typing_runs SET payload=json_set(payload,'$.elapsed',max(json_extract(payload,'$.elapsed'),?1))
         WHERE id=?2 AND finished=0 AND article_id=?3 AND plain=?4
           AND json_extract(payload,'$.cursor')=?5 AND json_extract(payload,'$.updated')=?6",
        params![elapsed,id,article,plain,saved_cursor,updated]).map_err(err)?;
    if changed == 1 { return Ok(()); }
    if cursor == 0 && flow["correcting"].is_null() {
        let inserted = conn.execute("INSERT OR IGNORE INTO typing_runs(id,article_id,finished,payload,updated_at,plain)
            VALUES(?1,?2,0,?3,?4,?5)", params![id,article,flow.to_string(),Local::now().to_rfc3339(),plain]).map_err(err)?;
        if inserted == 1 { return Ok(()); }
    }
    Err("连打进度已变化，请重新加载。".into())
}

#[tauri::command]
pub fn save_flow_time(flow: serde_json::Value, db: State<'_, Database>) -> Result<(), String> {
    let mut conn = lock(&db)?;
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    checkpoint_flow_time(&tx, &flow)?;
    tx.commit().map_err(err)
}

fn record_attempt(input: AttemptInput, db: &Database) -> Result<(), String> {
    let mut conn = lock(db)?;
    let transaction = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    if let Some(event_id) = &input.event_id {
        let inserted = transaction.execute("INSERT OR IGNORE INTO game_events(event_id) VALUES(?1)", [event_id]).map_err(err)?;
        if inserted == 0 { return transaction.commit().map_err(err); }
    }
    if let Some(progress)=&input.progress {
        let key=&progress.article_key;
        let id=key.strip_prefix("plain:").unwrap_or(key).parse::<i64>().map_err(|_|"文章编号无效")?;
        if id>0 && !article_matches(&transaction,id,progress.article_revision.unwrap_or(0))? {
            return Err("文章内容已变化，请重新选择文章。".into());
        }
        // Compare the version even on retries and restarts. The same question
        // index can occur in two different rounds of the same article.
        let version:i64 = transaction.query_row(
            "SELECT coalesce((SELECT progress_version FROM article_progress WHERE article_key=?1),0)",
            [key], |row| row.get(0)
        ).map_err(err)?;
        if version != progress.progress_version {
            return Err("文章进度已变化，请从最新进度继续。".into());
        }
    }
    let tags_json = serde_json::to_string(&input.tags).map_err(|error| format!("序列化拼音错误分类失败：{error}"))?;
    let created_at = Local::now().to_rfc3339();
    transaction.execute("INSERT INTO attempts(item_text,expected,typed,correct,mode,elapsed_ms,tags_json,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)", params![input.item_text, input.expected, input.typed, input.correct as i64, input.mode, input.elapsed_ms.max(0), tags_json, created_at]).map_err(err)?;
    if let Some(flight) = &input.endless {
        // A retry of the same event already returned above. A different event
        // must advance the revision, even when it produced the same payload.
        persist_flight(&transaction, flight, false)?;
    }
    if let Some(trip) = &input.survival {
        write_survival(&transaction, trip)?;
    }
    if let Some(flow) = &input.flow {
        let id = flow["id"].as_str().ok_or("缺少连打编号")?;
        let article_id = flow["articleId"].as_i64().ok_or("缺少连打文章编号")?;
        check_article(&transaction,article_id,flow)?;
        let cursor = flow["cursor"].as_i64().ok_or("缺少连打位置")?;
        let plain = flow["plain"].as_bool().unwrap_or(false);
        let total = flow["total"].as_i64().ok_or("缺少连打总字数")?;
        if total <= 0 || !(0..=total).contains(&cursor) { return Err("连打位置异常".into()); }
        if article_id > 0 && flow["articleRevision"].as_i64().is_none() {
            check_legacy_answer(&transaction, article_id, cursor, total, &input)?;
        }
        // Check the version under the same write transaction as the attempt.
        // A v1.0.0 queue has no revision and may contain older out-of-order events.
        use rusqlite::OptionalExtension;
        let previous:Option<String>=transaction.query_row(
            "SELECT payload FROM typing_runs WHERE id=?1",[id],|r|r.get(0)
        ).optional().map_err(err)?;
        let previous:serde_json::Value=match previous {
            Some(raw)=>serde_json::from_str(&raw).map_err(|e|e.to_string())?,
            None=>serde_json::Value::Null,
        };
        let old_cursor=if previous.is_null() { 0 } else {
            projected_cursor(article_id,previous["total"].as_i64().ok_or(FLOW_CHANGED)?,
                previous["cursor"].as_i64().ok_or(FLOW_CHANGED)?,total).ok_or(FLOW_CHANGED)?
        };
        let old_rev=previous["rev"].as_i64().unwrap_or(0);
        let other:bool=transaction.query_row(
            "SELECT EXISTS(SELECT 1 FROM typing_runs WHERE article_id=?1 AND finished=0 AND id<>?2 AND plain=?3)",
            params![article_id,id,plain],|r|r.get(0)).map_err(err)?;
        // A revision alone cannot distinguish two windows that have each
        // produced a different answer at the same position.
        if let Some(event) = flow.get("answerId") {
            if event.as_str()!=input.event_id.as_deref() || flow["parentId"]!=previous["answerId"] {
                return Err(FLOW_CHANGED.into());
            }
        }
        let stale=other || old_cursor>cursor || old_cursor==total || (!previous.is_null() &&
            (previous["articleId"]!=article_id ||
             previous["plain"].as_bool().unwrap_or(false)!=plain));
        // Pausing changes the saved clock without creating a new answer.
        // Reject answers based on a superseded clock, including pre-upgrade runs.
        let clock=previous["elapsed"].as_i64().unwrap_or(0);
        let invalid_version=match flow.get("rev") {
            Some(rev)=>rev.as_i64()!=Some(old_rev+1),
            // Legacy entries have no parent ID. The previous cursor, retry
            // state and elapsed delta still identify incompatible answers.
            None=>old_rev!=0 || previous["updated"].as_str()>flow["updated"].as_str()
                || cursor!=old_cursor+i64::from(input.correct)
                || input.mode.starts_with("retry:")!=(!previous["correcting"].is_null())
                || clock.checked_add(input.elapsed_ms)!=flow["elapsed"].as_i64(),
        };
        if stale || invalid_version || cursor>old_cursor+1 ||
            flow["elapsed"].as_i64().is_none_or(|elapsed|elapsed<clock) ||
            flow.get("baseElapsed").is_some_and(|base|base.as_i64()!=Some(clock)) {
            // Roll back the event ID and attempt too. The UI archives conflicts.
            return Err(FLOW_CHANGED.into());
        }
        transaction.execute(
            "INSERT INTO typing_runs(id,article_id,finished,payload,updated_at,plain) VALUES(?1,?2,?3,?4,?5,?6)
             ON CONFLICT(id) DO UPDATE SET finished=excluded.finished, payload=excluded.payload,
              updated_at=excluded.updated_at",
            params![id,article_id,cursor==total,flow.to_string(),created_at,plain],
        ).map_err(err)?;
    }
    if let Some(paper) = &input.paper {
        let id = paper.get("id").and_then(|v| v.as_str()).ok_or("缺少测评编号")?;
        let count=paper["results"].as_array().ok_or("测评答题记录无效")?.len();
        let saved:i64=transaction.query_row(
            "SELECT COALESCE((SELECT json_array_length(payload,'$.results') FROM assessments WHERE id=?1),0)",
            [id],|r|r.get(0)).map_err(err)?;
        if count!=saved as usize+1 {return Err("测评进度已变化，请重新读取。".into());}
        transaction.execute("INSERT INTO assessments(id,payload,updated_at) VALUES(?1,?2,?3)
          ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at",
          params![id,paper.to_string(),created_at]).map_err(err)?;
    }
    let today = Local::now().date_naive();
    let today_key = today.to_string();
    let (count, stage, due, last, checks, retained): (i64,i64,String,String,i64,i64) = transaction.query_row(
      "SELECT COUNT(*),COALESCE(MIN(correct_streak),0),COALESCE(MIN(review_due),''),COALESCE(MAX(review_last),''),COALESCE(MAX(review_checks),0),COALESCE(MAX(review_correct),0) FROM mistakes WHERE item_text=?1 AND expected=?2",
      params![input.item_text,input.expected], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?))).map_err(err)?;
    let stage = stage.clamp(0, 5);
    let eligible = count > 0 && input.mode == "review" && due <= today_key && last < today_key;
    let next_stage = if !input.correct { 0 } else if eligible { (stage + 1).min(5) } else { stage };
    let next_due = if !input.correct { (today + Duration::days(1)).to_string() }
      else if eligible { (today + Duration::days([1,3,7,14,30][(next_stage - 1) as usize])).to_string() } else { due };
    let next_last = if eligible || !input.correct { today_key } else { last };
    if !input.correct {
        transaction.execute("UPDATE mistakes SET correct_streak=0 WHERE item_text=?1 AND expected=?2", params![input.item_text, input.expected]).map_err(err)?;
        let categories = if input.tags.is_empty() { vec!["拼音格式".to_string()] } else { input.tags.clone() };
        for category in categories {
            transaction.execute(
                "INSERT INTO mistakes(item_text,expected,typed,category,count,last_seen,context) VALUES(?1,?2,?3,?4,1,?5,?6)
                 ON CONFLICT(item_text,expected,typed,category) DO UPDATE SET count=count+1,last_seen=excluded.last_seen,correct_streak=0,context=CASE WHEN excluded.context<>'' THEN excluded.context ELSE mistakes.context END",
                params![input.item_text, input.expected, input.typed, category, created_at, input.context.as_deref().unwrap_or("")],
            ).map_err(err)?;
        }
    }
    transaction.execute("UPDATE mistakes SET correct_streak=?3,review_due=?4,review_last=?5,review_checks=?6,review_correct=?7 WHERE item_text=?1 AND expected=?2",
      params![input.item_text,input.expected,next_stage,next_due,next_last,checks + i64::from(eligible),retained + i64::from(eligible && input.correct)]).map_err(err)?;
    if let Some(progress) = input.progress.filter(|_| !input.mode.starts_with("retry:")) {
        transaction.execute("INSERT INTO article_progress(article_key,next_index,total,progress_version) VALUES(?1,?2,?3,1)
            ON CONFLICT(article_key) DO UPDATE SET next_index=excluded.next_index,total=excluded.total,progress_version=progress_version+1", params![progress.article_key, progress.next_index.clamp(0, progress.total.max(0)), progress.total.max(0)]).map_err(err)?;
    }
    transaction.commit().map_err(err)
}

#[tauri::command]
pub fn save_custom_word(word: String, pinyin: String, note: String, db: State<'_, Database>) -> Result<CustomWord, String> {
    let word = word.trim(); let pinyin = pinyin.trim(); let note = note.trim();
    if word.is_empty() || pinyin.is_empty() { return Err("汉字和拼音都不能为空".into()); }
    let conn = lock(&db)?;
    conn.execute("INSERT INTO custom_words(word,pinyin,note) VALUES(?1,?2,?3) ON CONFLICT(word) DO UPDATE SET pinyin=excluded.pinyin,note=excluded.note", params![word,pinyin,note]).map_err(err)?;
    conn.query_row("SELECT id,word,pinyin,note,created_at FROM custom_words WHERE word=?1", params![word], |row| Ok(CustomWord { id: row.get(0)?, word: row.get(1)?, pinyin: row.get(2)?, note: row.get(3)?, created_at: row.get(4)? })).map_err(err)
}

#[tauri::command]
pub fn delete_custom_word(id: i64, db: State<'_, Database>) -> Result<(), String> {
    lock(&db)?.execute("DELETE FROM custom_words WHERE id=?1", params![id]).map(|_| ()).map_err(err)
}

#[derive(Debug, Deserialize)]
pub struct ArticleInput {
    id: Option<i64>,
    edit_version: Option<i64>,
    title: String,
    content: String,
    tokens: Vec<ArticleToken>,
}

#[tauri::command]
pub fn save_article(input: ArticleInput, db: State<'_, Database>) -> Result<Article, String> {
    write_article(input, &db)
}

fn write_article(input: ArticleInput, db: &Database) -> Result<Article, String> {
    let title = input.title.trim(); let content = input.content.trim();
    if title.is_empty() || content.is_empty() || input.tokens.is_empty() { return Err("文章内容或自动生成的拼音为空".into()); }
    let tokens_json = serde_json::to_string(&input.tokens).map_err(|error| format!("序列化文章练习条目失败：{error}"))?;
    let mut conn = lock(&db)?;
    let transaction = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    let id = if let Some(id) = input.id.filter(|id| *id > 0) {
        use rusqlite::OptionalExtension;
        let previous: String = transaction.query_row(
            "SELECT tokens_json FROM articles WHERE id=?1 AND edit_version=?2",
            params![id, input.edit_version], |row| row.get(0)
        ).optional().map_err(err)?.ok_or("文章已修改或删除，请另存草稿或重新打开文章。")?;
        transaction.execute("UPDATE articles SET title=?1,content=?2,tokens_json=?3,edit_version=edit_version+1 WHERE id=?4", params![title,content,tokens_json,id]).map_err(err)?;
        let content_changed = match serde_json::from_str::<Vec<ArticleToken>>(&previous) {
            Ok(prev) => {
                let left: Vec<(&str,&str)> = prev.iter().map(|t| (t.text.as_str(), t.pinyin.as_str())).collect();
                let right: Vec<(&str,&str)> = input.tokens.iter().map(|t| (t.text.as_str(), t.pinyin.as_str())).collect();
                left != right
            }
            Err(_) => previous != tokens_json,
        };
        if content_changed {
            transaction.execute("UPDATE articles SET revision=revision+1 WHERE id=?1",[id]).map_err(err)?;
            transaction.execute("DELETE FROM typing_runs WHERE article_id=?1 AND finished=0", [id]).map_err(err)?;
            transaction.execute("DELETE FROM article_progress WHERE article_key IN (?1, 'plain:' || ?1)", [id.to_string()]).map_err(err)?;
        }
        id
    } else {
        transaction.execute("INSERT INTO articles(title,content,tokens_json) VALUES(?1,?2,?3)", params![title,content,tokens_json]).map_err(err)?;
        transaction.last_insert_rowid()
    };
    let (created_at,revision,edit_version) = transaction.query_row("SELECT created_at,revision,edit_version FROM articles WHERE id=?1",
        [id], |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?))).map_err(err)?;
    transaction.commit().map_err(err)?;
    Ok(Article { id, revision, edit_version, title: title.to_string(), content: content.to_string(), tokens: input.tokens, created_at })
}

#[tauri::command]
pub fn delete_article(id: i64, edit_version: i64, db: State<'_, Database>) -> Result<(), String> {
    remove_article(id, edit_version, &db)
}

fn remove_article(id: i64, edit_version: i64, db: &Database) -> Result<(), String> {
    let mut conn = lock(db)?;
    let transaction = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    let deleted = transaction.execute(
        "DELETE FROM articles WHERE id=?1 AND edit_version=?2", params![id, edit_version]
    ).map_err(err)?;
    if deleted != 1 {
        return Err("文章已修改或删除，本次未删除任何记录。请核对最新文章。".into());
    }
    transaction.execute("DELETE FROM typing_runs WHERE article_id=?1", [id]).map_err(err)?;
    transaction.execute("DELETE FROM favorite_articles WHERE article_id=?1",[id]).map_err(err)?;
    transaction.execute("DELETE FROM article_progress WHERE article_key IN (?1, 'plain:' || ?1)", [id.to_string()]).map_err(err)?;
    transaction.commit().map_err(err)
}

#[tauri::command]
pub fn pronunciation_asset_path(term_id: String, db: State<'_, Database>) -> Result<Option<String>, String> {
    if term_id.is_empty() || !term_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("发音资源标识无效".into());
    }
    for dir in &db.audio_dirs {
        for ext in ["wav", "mp3", "ogg"] {
            let path = dir.join(format!("{term_id}.{ext}"));
            if path.is_file() { return Ok(Some(path.to_string_lossy().to_string())); }
        }
    }
    Ok(None)
}

// Every move has a revision, including pauses and route choices. Reject stale saves.
fn write_flight(conn: &Connection, flight: &serde_json::Value) -> Result<(),String> {
    persist_flight(conn, flight, true)
}

fn persist_flight(conn: &Connection, flight: &serde_json::Value, checkpoint: bool) -> Result<(),String> {
    let id=flight["id"].as_str().ok_or("缺少航程编号")?;
    let active=flight["active"].as_bool().ok_or("缺少航程状态")?;
    let rev=flight["rev"].as_i64().ok_or("缺少存档序号")?;
    let payload=if active {flight} else {&flight["result"]};
    if payload["id"].as_str()!=Some(id) { return Err("航程记录不完整".into()); }
    let json=payload.to_string();
    let changed=conn.execute(
        "INSERT INTO endless_runs(id,active,turn,payload,updated_at)
         SELECT ?1,?2,?3,?4,?5 WHERE ?3=0 OR EXISTS(SELECT 1 FROM endless_runs WHERE id=?1)
         ON CONFLICT(id) DO UPDATE SET active=excluded.active, turn=excluded.turn,
         payload=excluded.payload, updated_at=excluded.updated_at
         WHERE endless_runs.active=1 AND endless_runs.turn+1=excluded.turn",
        params![id,active,rev,json,Local::now().to_rfc3339()]
    ).map_err(err)?;
    if changed==0 {
        let saved = checkpoint && conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM endless_runs WHERE id=?1 AND turn=?2 AND payload=?3)",
            params![id,rev,json],|r|r.get(0)).map_err(err)?;
        if !saved { return Err("进度已变化，请重新打开游戏读取存档。".into()); }
    }
    Ok(())
}

#[tauri::command]
pub fn save_endless(flight: serde_json::Value, db: State<'_,Database>) -> Result<(),String> {
    let conn=lock(&db)?;
    write_flight(&conn,&flight)
}

#[cfg(test)]
mod learning_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn flow_order_and_game_conflicts_are_transactional() {
        let root=std::env::temp_dir().join(format!("pintype-order-{}",Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let submit=|key:&str,mode:&str,state:serde_json::Value| {
            let mut entry=json!({"item_text":"深","expected":"shen1","typed":"shen1",
                "correct":true,"mode":mode,"elapsed_ms":10,"tags":[],"event_id":key});
            entry[mode]=state;
            record_attempt(serde_json::from_value(entry).unwrap(),&db)
        };
        let flow=|id:&str,n:i64,rev:i64|json!({"id":id,"rev":rev,"articleId":-1,"cursor":n,"total":2,"elapsed":100});
        assert!(submit("jump","flow",flow("a",2,2)).is_err());
        submit("a1","flow",flow("a",0,1)).unwrap();
        submit("a2","flow",flow("a",0,2)).unwrap();
        submit("a3","flow",flow("a",1,3)).unwrap();
        submit("a4","flow",flow("a",2,4)).unwrap();
        submit("a4","flow",flow("a",2,4)).unwrap();
        assert!(submit("late","flow",flow("a",1,5)).is_err());
        submit("b1","flow",flow("b",1,1)).unwrap();
        let mut legacy=flow("a",1,0);
        legacy.as_object_mut().unwrap().remove("rev");
        assert_eq!(submit("legacy","flow",legacy.clone()).unwrap_err(),FLOW_CHANGED);
        legacy["id"]=json!("other");
        assert_eq!(submit("other","flow",legacy).unwrap_err(),FLOW_CHANGED);
        let completed:i64=lock(&db).unwrap().query_row(
            "SELECT COUNT(*) FROM typing_runs WHERE (id='a' AND finished=1) OR (id='b' AND finished=0)",
            [],|r|r.get(0)).unwrap();
        assert_eq!(completed,2);
        let paper=json!({"id":"p","results":[true]});
        submit("p1","paper",paper.clone()).unwrap();
        submit("p1","paper",paper).unwrap();
        assert!(submit("p2","paper",json!({"id":"p","results":[false]})).is_err());
        write_flight(&lock(&db).unwrap(),&json!({"id":"f","rev":0,"active":true})).unwrap();
        let same = json!({"id":"f","rev":1,"active":true,"right":1});
        submit("f1","endless",same.clone()).unwrap();
        submit("f1","endless",same.clone()).unwrap();
        assert!(submit("f3","endless",same).is_err());
        assert!(submit("f2","endless",json!({"id":"f","rev":1,"active":true,"right":0})).is_err());
        let counts:(i64,i64)=lock(&db).unwrap().query_row(
            "SELECT COUNT(*),(SELECT COUNT(*) FROM game_events) FROM attempts",
            [],|r|Ok((r.get(0)?,r.get(1)?))).unwrap();
        assert_eq!(counts,(7,7));
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn legacy_retry_must_follow_a_miss_at_the_same_position() {
        let root=std::env::temp_dir().join(format!("pintype-legacy-{}",Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let submit=|event:&str,mode:&str,correct:bool,elapsed:i64|{
            let mut flow=json!({"id":"old","articleId":-2,"elapsed":elapsed,"cursor":i64::from(correct),
                "total":2,"updated":"2026-01-01T00:00:01Z"});
            if !correct {flow["correcting"]=json!({"text":"深","pinyin":"shen1","typed":"sen1","tags":[]});}
            record_attempt(serde_json::from_value(json!({"event_id":event,"item_text":"深","expected":"shen1",
                "typed":if correct {"shen1"}else{"sen1"},"correct":correct,"mode":mode,"elapsed_ms":100,
                "tags":[],"flow":flow})).unwrap(),&db)
        };
        submit("wrong","flow",false,100).unwrap();
        assert_eq!(submit("duplicate","flow",true,200).unwrap_err(),FLOW_CHANGED);
        submit("retry","retry:flow",true,200).unwrap();
        submit("retry","retry:flow",true,200).unwrap();
        assert_eq!(submit("late","flow",true,300).unwrap_err(),FLOW_CHANGED);
        let counts:(i64,i64)=lock(&db).unwrap().query_row(
            "SELECT COUNT(*),SUM(mode NOT LIKE 'retry:%') FROM attempts",[],|r|Ok((r.get(0)?,r.get(1)?))).unwrap();
        assert_eq!(counts,(2,1));
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn paused_clock_rejects_stale_answers_and_allows_fresh_resume() {
        let root=std::env::temp_dir().join(format!("pintype-clock-{}",Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let submit=|event:&str,flow:&serde_json::Value|record_attempt(serde_json::from_value(json!({
            "item_text":"深","expected":"shen1","typed":"shen1","correct":true,"mode":"flow",
            "elapsed_ms":1000,"tags":[],"event_id":event,"flow":flow
        })).unwrap(),&db);
        let mut flow=json!({"id":"timer","articleId":-2,"title":"练习","cursor":1,"total":2,"rev":1,
            "answerId":"a","updated":"2026-01-01T00:00:01Z","elapsed":1000,"missed":0,"errors":[],"best":1,"streak":1});
        submit("a",&flow).unwrap();
        flow["elapsed"]=json!(10000);
        checkpoint_flow_time(&lock(&db).unwrap(),&flow).unwrap();
        flow["cursor"]=json!(2);
        flow["rev"]=json!(2);
        flow["parentId"]=json!("a");
        flow["answerId"]=json!("b");
        flow["elapsed"]=json!(2000);
        assert_eq!(submit("b",&flow).unwrap_err(),FLOW_CHANGED);
        flow["elapsed"]=json!(11000);
        flow["baseElapsed"]=json!(1000);
        assert_eq!(submit("b",&flow).unwrap_err(),FLOW_CHANGED);
        let snapshot=read_snapshot(&lock(&db).unwrap()).unwrap();
        assert_eq!(snapshot.total_count,1);
        assert_eq!(snapshot.flows[0]["elapsed"],10000);
        flow["baseElapsed"]=json!(10000);
        submit("b",&flow).unwrap();
        let done=read_snapshot(&lock(&db).unwrap()).unwrap();
        assert_eq!(done.total_count,2);
        assert_eq!(done.speed_days[0].elapsed,11000);
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn stale_article_windows_cannot_overwrite_content_or_move_progress_back() {
        let root=std::env::temp_dir().join(format!("pintype-editor-{}",Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let save=|id:Option<i64>,version:i64,title:&str,text:&str,py:&str|write_article(serde_json::from_value(json!({
            "id":id,"edit_version":version,"title":title,"content":text,"tokens":[{"text":text,"pinyin":py}]
        })).unwrap(),&db);
        let id=save(None,0,"原文","我","wo3").unwrap().id;
        let edited=write_article(serde_json::from_value(json!({
            "id":id,"edit_version":0,"title":"新正文","content":"大小",
            "tokens":[{"text":"大","pinyin":"da4"},{"text":"小","pinyin":"xiao3"}]
        })).unwrap(),&db).unwrap();
        assert_eq!((edited.revision,edited.edit_version),(1,1));
        let step=|version:i64,index:i64,mode:&str| {
            let (word,py)=if index==1 {("大","da4")} else {("小","xiao3")};
            record_attempt(serde_json::from_value(json!({
                "mode":mode,"item_text":word,"expected":py,"typed":py,"correct":true,"tags":[],"elapsed_ms":20,
                "progress":{"article_key":id.to_string(),"article_revision":1,
                    "progress_version":version,"next_index":index,"total":2}
            })).unwrap(),&db)
        };
        step(0,1,"article").unwrap();
        assert!(save(Some(id),0,"只改标题","我","wo3").unwrap_err().contains("文章已修改或删除"));
        step(1,1,"retry:article").unwrap();
        step(1,2,"article").unwrap();
        assert!(step(0,1,"article").unwrap_err().contains("文章进度已变化"));
        let snapshot=read_snapshot(&lock(&db).unwrap()).unwrap();
        assert_eq!(snapshot.articles[0].content,"大小");
        assert_eq!(snapshot.progress[0].next_index,2);
        assert_eq!(snapshot.total_count,2);
        step(2,1,"article").unwrap(); // replay using the latest version
        assert!(step(1,2,"article").is_err());
        assert_eq!(read_snapshot(&lock(&db).unwrap()).unwrap().progress[0].progress_version,3);
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn delete_requires_the_confirmed_article_version() {
        let root=std::env::temp_dir().join(format!("pintype-delete-{}",Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let save=|id:Option<i64>,title:&str|write_article(serde_json::from_value(json!({
            "id":id,"edit_version":0,"title":title,"content":"深圳","tokens":[{"text":"深圳","pinyin":"shen1 zhen4"}]
        })).unwrap(),&db).unwrap();
        let old=save(None,"城市");
        let new=save(Some(old.id),"广东");
        assert_eq!(old.revision,new.revision); // even a rename must invalidate a deletion
        {
            let conn=lock(&db).unwrap();
            conn.execute("INSERT INTO favorite_articles VALUES(?1)",[old.id]).unwrap();
            conn.execute("INSERT INTO typing_runs VALUES('run',?1,0,'{}','2026-01-01',0)",[old.id]).unwrap();
            conn.execute("INSERT INTO article_progress VALUES(?1,1,1,1),('plain:' || ?1,1,1,1)",[old.id.to_string()]).unwrap();
        }
        let counts=||lock(&db).unwrap().query_row(
            "SELECT (SELECT count(*) FROM articles),(SELECT count(*) FROM favorite_articles),
                    (SELECT count(*) FROM typing_runs),(SELECT count(*) FROM article_progress)",
            [],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,i64>(1)?,r.get::<_,i64>(2)?,r.get::<_,i64>(3)?))
        ).unwrap();
        assert!(remove_article(old.id,old.edit_version,&db).unwrap_err().contains("文章已修改或删除"));
        assert_eq!(counts(),(1,1,1,2));
        remove_article(new.id,new.edit_version,&db).unwrap();
        assert_eq!(counts(),(0,0,0,0));
        assert!(remove_article(new.id,new.edit_version,&db).is_err());
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn legacy_flow_checks_the_original_character_tone_and_length() {
        let root=std::env::temp_dir().join(format!("pintype-upgrade-{}",Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let id=write_article(serde_json::from_value(json!({
            "title":"同一编号","content":"北京","tokens":[{"text":"北京","pinyin":"bei3 jing1"}]
        })).unwrap(),&db).unwrap().id;
        let submit=|ch:&str,py:&str,total:i64,cursor:i64|record_attempt(serde_json::from_value(json!({
            "item_text":ch,"expected":py,"typed":py,"correct":true,"mode":"flow","elapsed_ms":100,
            "tags":[],"event_id":format!("old-{cursor}"),"flow":{"id":"old","articleId":id,"plain":false,"title":"同一编号",
            "errors":[],"missed":0,"best":cursor,"streak":cursor,"cursor":cursor,"total":total,"elapsed":100*cursor,"updated":"2026-01-01T00:00:00Z"}
        })).unwrap(),&db);
        assert_eq!(submit("深","shen1",2,1).unwrap_err(),FLOW_CHANGED);
        assert_eq!(submit("北","bei4",2,1).unwrap_err(),FLOW_CHANGED);
        assert_eq!(submit("北","bei3",3,1).unwrap_err(),FLOW_CHANGED);
        let before=read_snapshot(&lock(&db).unwrap()).unwrap();
        assert_eq!(before.total_count,0);
        assert!(before.flows.is_empty());
        submit("北","bei3",2,1).unwrap();
        submit("京","jing1",2,2).unwrap();
        assert_eq!(read_snapshot(&lock(&db).unwrap()).unwrap().total_count,2);
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn article_progress_checks_both_modes_and_retries() {
        let root=std::env::temp_dir().join(format!("pintype-progress-{}",Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let save=|id:Option<i64>,edit_version:i64,title:&str,text:&str,py:&str|write_article(serde_json::from_value(json!({
            "id":id,"edit_version":edit_version,"title":title,"content":text,"tokens":[{"text":text,"pinyin":py}]
        })).unwrap(),&db).unwrap();
        let id=save(None,0,"初版","我","wo3").id;
        let submit=|mode:&str,revision:i64,correct:bool|record_attempt(serde_json::from_value(json!({
            "mode":mode,"item_text":"我","expected":"wo3","typed":if correct {"wo3"}else{"wo2"},
            "correct":correct,"tags":[],"elapsed_ms":100,
            "progress":{"article_key":if mode.contains("plain:"){format!("plain:{id}")}else{id.to_string()},
                "article_revision":revision,"next_index":1,"total":1}
        })).unwrap(),&db);
        save(Some(id),0,"改标题","我","wo3");
        submit("article",0,true).unwrap();
        save(Some(id),1,"新正文","你","ni3");
        for mode in ["article","plain:article","retry:article","retry:plain:article"] {
            assert!(submit(mode,0,false).unwrap_err().contains("文章内容已变化"));
        }
        let snapshot=read_snapshot(&lock(&db).unwrap()).unwrap();
        assert!(snapshot.progress.is_empty() && snapshot.mistakes.is_empty());
        assert_eq!(snapshot.total_count,1);
        lock(&db).unwrap().execute("DELETE FROM articles WHERE id=?1",[id]).unwrap();
        assert!(submit("article",1,false).is_err());
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn article_edits_and_competing_branches_cannot_change_scores() {
        let root=std::env::temp_dir().join(format!("pintype-revision-{}",Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let save=|id:Option<i64>,edit_version:i64,title:&str,word:&str,py:&str|write_article(serde_json::from_value(json!({
            "id":id,"edit_version":edit_version,"title":title,"content":word,"tokens":[{"text":word,"pinyin":py}]
        })).unwrap(),&db).unwrap();
        let first=save(None,0,"原题","深圳","shen1 zhen4");
        let id=first.id;
        let mut paused=json!({"id":"run","articleId":id,"elapsed":100,"cursor":0,"rev":0,"total":2,"updated":"2026-01-01"});
        checkpoint_flow_time(&lock(&db).unwrap(),&paused).unwrap();
        assert_eq!(save(Some(id),0,"改标题","深圳","shen1 zhen4").revision,0);
        checkpoint_flow_time(&lock(&db).unwrap(),&paused).unwrap();
        let edit=save(Some(id),1,"改正文","北京","bei3 jing1");
        assert_eq!(edit.revision,1);
        assert_eq!(checkpoint_flow_time(&lock(&db).unwrap(),&paused).unwrap_err(),FLOW_CHANGED);
        let submit=|event:&str,parent:Option<&str>,rev:i64,version:i64|record_attempt(serde_json::from_value(json!({
            "item_text":"北","expected":"bei3","typed":"bei3","correct":true,"mode":"flow","elapsed_ms":100,
            "tags":[],"event_id":event,"flow":{"id":"run","articleId":id,"articleRevision":version,
            "cursor":rev,"total":2,"elapsed":100*rev,"rev":rev,"answerId":event,"parentId":parent}
        })).unwrap(),&db);
        assert_eq!(submit("old",None,1,0).unwrap_err(),FLOW_CHANGED);
        paused["articleRevision"]=json!(1);
        paused["id"]=json!("legacy");
        paused["total"]=json!(3);
        checkpoint_flow_time(&lock(&db).unwrap(),&paused).unwrap();
        paused["id"]=json!("run");
        paused["total"]=json!(2);
        paused["replaces"]=json!("legacy");
        checkpoint_flow_time(&lock(&db).unwrap(),&paused).unwrap();
        submit("a",None,1,1).unwrap();
        assert_eq!(submit("b",None,1,1).unwrap_err(),FLOW_CHANGED);
        assert_eq!(submit("b2",Some("b"),2,1).unwrap_err(),FLOW_CHANGED);
        submit("a2",Some("a"),2,1).unwrap();
        lock(&db).unwrap().execute("DELETE FROM articles WHERE id=?1",[id]).unwrap();
        assert_eq!(checkpoint_flow_time(&lock(&db).unwrap(),&paused).unwrap_err(),FLOW_CHANGED);
        assert_eq!(submit("deleted",None,1,1).unwrap_err(),FLOW_CHANGED);
        let counts:(i64,i64)=lock(&db).unwrap().query_row(
            "SELECT COUNT(*),(SELECT COUNT(*) FROM game_events) FROM attempts",
            [],|r|Ok((r.get(0)?,r.get(1)?))).unwrap();
        assert_eq!(counts,(2,2));
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rhotic_progress_mapping_is_limited_to_unfinished_bundled_articles() {
        for (id,old,at) in [(-29,80,56),(-51,75,38)] {
            assert_eq!(projected_cursor(id,old,at,old-1),Some(at));
            assert_eq!(projected_cursor(id,old,at+1,old-1),Some(at));
            assert_eq!(projected_cursor(id,old,at+2,old-1),Some(at+1));
            assert_eq!(projected_cursor(id,old,old,old-1),None);
            assert_eq!(projected_cursor(id,old-1,at,old),None);
            assert_eq!(projected_cursor(7,old,at,old-1),None);
        }
    }

    #[test]
    fn paused_legacy_erhua_run_resumes_atomically() {
        let root=std::env::temp_dir().join(format!("pintype-erhua-{}-{}",std::process::id(),Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let old=json!({"id":"legacy","articleId":-29,"cursor":57,"total":80,"updated":"old",
            "elapsed":4000,"answerId":"before","rev":57});
        lock(&db).unwrap().execute(
            "INSERT INTO typing_runs(id,article_id,finished,payload,updated_at,plain) VALUES('legacy',-29,0,?1,'old',0)",
            [old.to_string()]).unwrap();
        let pause=json!({"id":"legacy","articleId":-29,"cursor":56,"total":79,"updated":"old","elapsed":4500});
        checkpoint_flow_time(&lock(&db).unwrap(),&pause).unwrap();
        let answer=json!({"event_id":"merged","item_text":"会儿","expected":"huir4","typed":"huir4",
            "correct":true,"mode":"flow","elapsed_ms":500,"tags":[],"flow":{
                "id":"legacy","articleId":-29,"cursor":57,"total":79,"updated":"after",
                "baseElapsed":4500,"elapsed":5000,"parentId":"before","answerId":"merged","rev":58}});
        for _ in 0..2 {
            record_attempt(serde_json::from_value(answer.clone()).unwrap(),&db).unwrap();
        }
        let saved:(i64,i64,i64)=lock(&db).unwrap().query_row(
            "SELECT json_extract(payload,'$.cursor'),json_extract(payload,'$.total'),(SELECT count(*) FROM attempts)
             FROM typing_runs WHERE id='legacy'",[],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).unwrap();
        assert_eq!(saved,(57,79,1));
        assert!(checkpoint_flow_time(&lock(&db).unwrap(),&pause).is_err());
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn paused_flow_preserves_time_without_extra_answers() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../migrations/006_typing_runs.sql")).unwrap();
        conn.execute_batch(include_str!("../migrations/008_typing_modes.sql")).unwrap();
        let mut flow = json!({"id":"a","articleId":-2,"elapsed":12000,"cursor":0,"total":3,"updated":"2026-01-01T01:02:03Z"});
        checkpoint_flow_time(&conn,&flow).unwrap();
        flow["elapsed"] = json!(24000);
        checkpoint_flow_time(&conn,&flow).unwrap();
        flow["elapsed"] = json!(1000);
        checkpoint_flow_time(&conn,&flow).unwrap();
        let elapsed:i64 = conn.query_row("SELECT json_extract(payload,'$.elapsed') FROM typing_runs",[],|r|r.get(0)).unwrap();
        assert_eq!(elapsed,24000);
        flow["cursor"] = json!(1);
        assert!(checkpoint_flow_time(&conn,&flow).is_err());
        conn.execute("UPDATE typing_runs SET finished=1",[]).unwrap();
        flow["cursor"] = json!(0);
        assert!(checkpoint_flow_time(&conn,&flow).is_err());
    }

    #[test]
    fn first_answers_progress_and_review_survive_restart() {
        let root = std::env::temp_dir().join(format!("pintype-answers-{}-{}", std::process::id(), Local::now().timestamp_micros()));
        let db = Database::open(root.clone(), None).unwrap();
        let wrong = json!({
            "item_text":"深", "expected":"shen1", "typed":"sen2", "correct":false,
            "mode":"article", "elapsed_ms":400, "tags":["声母 s / sh","声调"], "event_id":"q1",
            "progress":{"article_key":"-1","next_index":1,"total":1}
        });
        for _ in 0..2 {
            record_attempt(serde_json::from_value(wrong.clone()).unwrap(), &db).unwrap();
        }
        let right = |mode:&str| serde_json::from_value::<AttemptInput>(json!({
            "item_text":"深", "expected":"shen1", "typed":"shen1", "correct":true,
            "mode":mode, "elapsed_ms":350, "tags":[]
        })).unwrap();
        record_attempt(right("retry:review"), &db).unwrap();
        let first = read_snapshot(&lock(&db).unwrap()).unwrap();
        assert_eq!((first.total_count, first.correct_count, first.progress[0].next_index), (1,0,1));
        assert_eq!(first.mistakes.len(),2);
        assert!(first.mistakes.iter().all(|m| m.review_checks==0 && m.correct_streak==0));
        lock(&db).unwrap().execute("UPDATE mistakes SET review_due='2001-01-01',review_last='2000-12-31'",[]).unwrap();
        record_attempt(right("review"), &db).unwrap();
        record_attempt(right("review"), &db).unwrap();
        drop(db);
        let db = Database::open(root.clone(), None).unwrap();
        let s = read_snapshot(&lock(&db).unwrap()).unwrap();
        assert_eq!((s.total_count,s.correct_count,s.progress[0].next_index),(3,2,1));
        assert!(s.mistakes.iter().all(|m| m.review_checks==1 && m.review_correct==1 && m.correct_streak==1));
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn invalid_json_shapes_fail_before_render_without_deleting_records() {
        let root = std::env::temp_dir().join(format!("pintype-shape-{}",Local::now().timestamp_micros()));
        let db = Database::open(root.clone(), None).unwrap();
        {
            let conn = lock(&db).unwrap();
            for (table, values) in [
                ("endless_runs", "'f',1,0,'null','2026-01-01'"),
                ("assessments", "'p','{}','2026-01-01'"),
                ("typing_runs", "'r',-1,0,'[]','2026-01-01',0"),
            ] {
                conn.execute(&format!("INSERT INTO {table} VALUES({values})"), []).unwrap();
                assert!(read_snapshot(&conn).err().unwrap().contains(table));
                assert_eq!(conn.execute(&format!("DELETE FROM {table}"), []).unwrap(), 1);
            }
        }
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recent_history_and_unfinished_papers_are_not_truncated() {
        let root = std::env::temp_dir().join(format!("pintype-recent-{}-{}", std::process::id(), Local::now().timestamp_micros()));
        let db = Database::open(root.clone(), None).unwrap();
        let conn = lock(&db).unwrap();
        conn.execute_batch(r#"
            INSERT INTO attempts(item_text,expected,typed,correct,mode,created_at)
                VALUES('行','hang2','hang2',1,'listening',strftime('%Y-%m-%dT%H:%M:%fZ','now'));
            WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<501)
                INSERT INTO attempts(item_text,expected,typed,correct,mode,created_at)
                SELECT '深','shen1','shen1',1,'words',strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM n;
        "#).unwrap();
        let questions = vec![json!({"text":"深","pinyin":"shen1","skill":"声调"});40];
        for i in 0..22 {
            let id = i.to_string();
            let results = vec![true; if i==0 {0} else {40}];
            let paper = json!({"id":id,"day":"2025-01-01","items":questions,"results":results});
            conn.execute("INSERT INTO assessments VALUES(?1,?2,'2025-02-02')", [id, paper.to_string()]).unwrap();
        }
        let s = read_snapshot(&conn).unwrap();
        assert_eq!((s.attempts.len(),s.recent.len(),s.papers.len()),(500,502,22));
        assert!(s.recent.iter().any(|a| a.mode=="listening"));
        assert_eq!(s.papers[0]["completedDay"],"2025-02-02");
        assert!(s.papers.last().unwrap()["completedDay"].is_null());
        for stamp in [Local::now().date_naive().to_string(),Local::now().to_rfc3339()] {
            conn.execute("INSERT INTO attempts(item_text,expected,typed,correct,mode,created_at)
                VALUES('深','shen1','shen1',1,'words',?1)",[stamp]).unwrap();
        }
        let newer=read_snapshot(&conn).unwrap();
        assert_eq!((newer.recent.len(),newer.today_count),(504,504));
        drop(conn);
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }
}

#[cfg(test)]
mod flight_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn resume_and_finish() {
        let conn=Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../migrations/009_endless.sql")).unwrap();
        let first=json!({"id":"one","active":true,"rev":0});
        write_flight(&conn,&first).unwrap();
        write_flight(&conn,&first).unwrap();
        let other=json!({"id":"two","active":true,"rev":0});
        assert!(write_flight(&conn,&other).is_err());
        let end=json!({"id":"one","active":false,"rev":1,"result":{"id":"one","score":100}});
        write_flight(&conn,&end).unwrap();
        assert!(write_flight(&conn,&first).is_err());
        write_flight(&conn,&other).unwrap();
    }
}

// A correct/incorrect answer and its new position commit together in save_attempt.
// Non-answer checkpoints (start, resupply and pause) never count as practice.
fn write_survival(conn: &Connection, trip: &serde_json::Value) -> Result<(), String> {
    let id = trip["id"].as_str().ok_or("缺少车次编号")?;
    let active = trip["active"].as_bool().ok_or("缺少行程状态")?;
    let payload = if active { trip } else { &trip["summary"] };
    let rev = trip["rev"].as_i64().filter(|v| *v >= 0).ok_or("缺少行程版本")?;
    if payload["id"].as_str() != Some(id) || payload["rev"].as_i64() != Some(rev) {
        return Err("行程记录与版本不匹配".into());
    }
    let now = Local::now().to_rfc3339();
    // Compare and write in one statement, even across separate desktop instances.
    // Old active trips have no rev; their first edit must supply rev=1.
    let changed = if rev == 0 && active {
        conn.execute("INSERT OR IGNORE INTO survival_runs(id,active,payload,updated_at) VALUES(?1,1,?2,?3)",
            params![id, payload.to_string(), now])
    } else if rev > 0 {
        conn.execute("UPDATE survival_runs SET active=?2,payload=?3,updated_at=?4
            WHERE id=?1 AND active=1 AND COALESCE(json_extract(payload,'$.rev'),0)=?5",
            params![id, active, payload.to_string(), now, rev - 1])
    } else {
        return Err("不能直接创建已结束的行程".into());
    }.map_err(err)?;
    if changed == 1 { return Ok(()); }
    // A previous checkpoint may have committed before its acknowledgement failed.
    use rusqlite::OptionalExtension;
    let previous: Option<String> = conn.query_row(
        "SELECT payload FROM survival_runs WHERE id=?1 AND active=?2", params![id, active], |row| row.get(0)
    ).optional().map_err(err)?;
    if let Some(raw) = previous {
        if serde_json::from_str::<serde_json::Value>(&raw).as_ref().ok() == Some(payload) { return Ok(()); }
    }
    Err("行程已发生变化，请重新读取存档。".into())
}

#[cfg(test)]
mod survival_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn legacy_checkpoint_retry_conflict_and_finish() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../migrations/007_survival.sql")).unwrap();
        conn.execute("INSERT INTO survival_runs VALUES('old',1,?1,'')",
            [json!({"id":"old","active":true,"turns":3}).to_string()]).unwrap();
        let pause = json!({"id":"old","active":true,"rev":1,"turns":3,"draft":"ni"});
        let first = json!({"id":"new","active":true,"rev":0});
        assert!(write_survival(&conn,&first).is_err());
        write_survival(&conn,&pause).unwrap();
        write_survival(&conn,&pause).unwrap();
        let mut stale = pause.clone();
        stale["draft"] = json!("ma");
        assert!(write_survival(&conn,&stale).is_err());
        stale["rev"] = json!(3);
        assert!(write_survival(&conn,&stale).is_err());
        let end = json!({"id":"old","active":false,"rev":2,"summary":{"id":"old","rev":2,"score":100}});
        write_survival(&conn,&end).unwrap();
        write_survival(&conn,&end).unwrap();
        assert!(write_survival(&conn,&pause).is_err());
        assert!(write_survival(&conn,&stale).is_err());
        write_survival(&conn,&first).unwrap();
        write_survival(&conn,&first).unwrap();
    }

    #[test]
    fn competing_answer_rolls_back_event_and_attempt() {
        let root = std::env::temp_dir().join(format!("pintype-trip-{}-{}",std::process::id(),Local::now().timestamp_micros()));
        let db = Database::open(root.clone(), None).unwrap();
        write_survival(&lock(&db).unwrap(), &json!({"id":"a","active":true,"rev":0})).unwrap();
        let answer = |event:&str| serde_json::from_value::<AttemptInput>(json!({
            "event_id":event,"item_text":"深","expected":"shen1","typed":"shen1","correct":true,
            "mode":"survival","elapsed_ms":100,"tags":[],
            "survival":{"id":"a","active":true,"rev":1,"answerId":event}
        })).unwrap();
        record_attempt(answer("first"),&db).unwrap();
        record_attempt(answer("first"),&db).unwrap();
        assert!(record_attempt(answer("other"),&db).is_err());
        let conn = lock(&db).unwrap();
        let counts:(i64,i64) = conn.query_row("SELECT (SELECT count(*) FROM attempts), (SELECT count(*) FROM game_events)",
            [],|r|Ok((r.get(0)?,r.get(1)?))).unwrap();
        assert_eq!(counts,(1,1));
        drop(conn);
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }
}

#[tauri::command]
pub fn save_survival(trip: serde_json::Value, db: State<'_, Database>) -> Result<(), String> {
    let conn = lock(&db)?;
    write_survival(&conn, &trip)
}

#[tauri::command]
pub fn load_survival(db: State<'_, Database>) -> Result<Vec<serde_json::Value>, String> {
    let conn = lock(&db)?;
    let mut stmt = conn.prepare(
        "SELECT payload FROM survival_runs ORDER BY updated_at DESC"
    ).map_err(err)?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(err)?;
    rows.map(|row| {
        let data = row.map_err(err)?;
        serde_json::from_str(&data).map_err(|e| e.to_string())
    }).collect()
}

fn err(error: rusqlite::Error) -> String { format!("SQLite：{error}") }

#[tauri::command]
pub fn save_game_run(input: serde_json::Value, db: State<'_, Database>) -> Result<(), String> {
    let id = input.get("id").and_then(|v| v.as_str()).filter(|id| !id.is_empty()).ok_or("缺少对局编号")?;
    let payload = serde_json::to_string(&input).map_err(|error| error.to_string())?;
    lock(&db)?.execute("INSERT OR IGNORE INTO game_runs(id,payload,created_at) VALUES(?1,?2,?3)", params![id,payload,Local::now().to_rfc3339()]).map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn get_game_runs(db: State<'_, Database>) -> Result<Vec<serde_json::Value>, String> {
    let conn = lock(&db)?;
    let mut stmt = conn.prepare("SELECT payload FROM game_runs ORDER BY created_at DESC").map_err(err)?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(err)?;
    rows.map(|row| {
        let json = row.map_err(err)?;
        serde_json::from_str(&json).map_err(|error| error.to_string())
    }).collect()
}

const AUDIO_FORMATS: [&str; 3] = ["wav", "mp3", "ogg"];

fn valid_audio_key(key: &str) -> bool {
    !key.is_empty() && key.len() <= 220 &&
        key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

// Read only the header and the first packet or frame, even when scanning
// restored files with large ID3 tags. The WebView checks actual decodability.
fn recording_extension(mut input: impl std::io::Read + std::io::Seek) -> Option<&'static str> {
    use std::io::SeekFrom;
    let mut header = [0u8; 12];
    input.read_exact(&mut header).ok()?;
    if (&header[..4] == b"RIFF" || &header[..4] == b"RF64") && &header[8..] == b"WAVE" {
        return Some("wav");
    }
    if header.starts_with(b"OggS") && header[4] == 0 {
        input.seek(SeekFrom::Start(26)).ok()?;
        let mut segments = [0];
        input.read_exact(&mut segments).ok()?;
        if segments[0] == 0 { return None; }
        input.seek(SeekFrom::Current(i64::from(segments[0]))).ok()?;
        let mut packet = [0; 8];
        input.read_exact(&mut packet).ok()?;
        return (packet == *b"OpusHead" || packet.starts_with(b"\x01vorbis")).then_some("ogg");
    }
    if header.starts_with(b"ID3") {
        if !(2..=4).contains(&header[3]) || header[6..10].iter().any(|b| *b > 127) {
            return None;
        }
        let size = header[6..10].iter().fold(0u64, |n, b| n * 128 + u64::from(*b));
        let footer = if header[3] == 4 && header[5] & 16 != 0 { 10 } else { 0 };
        input.seek(SeekFrom::Start(10 + size + footer)).ok()?;
        input.read_exact(&mut header[..4]).ok()?;
    }
    // MPEG sync, Layer III, non-reserved version, bit rate and sample rate.
    let flags = header[1];
    let rate = header[2];
    (header[0] == 0xff && flags & 0xe6 == 0xe2 && flags & 0x18 != 8
        && rate & 0xf0 != 0xf0 && rate & 12 != 12).then_some("mp3")
}

#[derive(Serialize)]
pub struct AudioEntry {
    extension: String,
    personal: bool,
    format_ok: bool,
}

fn inventory(dirs: &[PathBuf]) -> Result<HashMap<String, AudioEntry>, String> {
    let mut result: HashMap<String, AudioEntry> = HashMap::new();
    for (index, dir) in dirs.iter().enumerate() {
        let files = match fs::read_dir(dir) {
            Ok(files) => files,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e.to_string()),
        };
        for file in files {
            let path = file.map_err(|e| e.to_string())?.path();
            let Some(key) = path.file_stem().and_then(|s| s.to_str()) else { continue };
            let extension = path.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase();
            if !valid_audio_key(key) || !path.is_file() || !AUDIO_FORMATS.contains(&extension.as_str()) { continue; }
            let key = key.to_ascii_lowercase();
            if let Some(entry) = result.get(&key) {
                if entry.personal != (index == 0) || AUDIO_FORMATS.iter().position(|e| *e == entry.extension)
                    <= AUDIO_FORMATS.iter().position(|e| *e == extension) {
                    continue;
                }
            }
            let format_ok = fs::File::open(&path).ok().and_then(recording_extension)
                == Some(extension.as_str());
            result.insert(key, AudioEntry { extension, personal: index == 0, format_ok });
        }
    }
    Ok(result)
}

// Scanning also reads each selected file header; keep disk I/O off the UI thread.
#[tauri::command(async)]
pub fn list_pronunciations(db: State<'_, Database>) -> Result<HashMap<String, AudioEntry>, String> {
    inventory(&db.audio_dirs)
}

fn clear_personal_audio(dir: &std::path::Path, key: &str, keep: Option<&str>) -> Result<(), String> {
    if !valid_audio_key(key) { return Err("发音资源标识无效".into()); }
    for ext in AUDIO_FORMATS {
        if keep == Some(ext) { continue; }
        match fs::remove_file(dir.join(format!("{key}.{ext}"))) {
            Ok(()) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(())
}

// Coordinate recording changes, backup snapshots and restore across processes.
// A filesystem change is not rolled back by SQLite; use its writer slot as a mutex.
fn with_media_lock<T>(db: &Database, work: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
    let mut conn = lock(db)?;
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    let result = work(&tx)?;
    tx.commit().map_err(err)?;
    Ok(result)
}

#[tauri::command]
pub fn remove_pronunciation(term_id: String, db: State<'_, Database>) -> Result<(), String> {
    with_media_lock(&db, |_| clear_personal_audio(&db.audio_dirs[0], &term_id, None))
}

fn store_audio(dir: &std::path::Path, key: &str, extension: &str, bytes: &[u8]) -> Result<(), String> {
    if !valid_audio_key(key) { return Err("发音资源标识无效".into()); }
    if !AUDIO_FORMATS.contains(&extension) || bytes.is_empty() || bytes.len() > 5 * 1024 * 1024 {
        return Err("请选择不超过 5 MB 的 WAV、MP3 或 OGG 录音".into());
    }
    if recording_extension(std::io::Cursor::new(bytes)) != Some(extension) {
        return Err("录音格式无法识别或与扩展名不符，原录音已保留。".into());
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let temp = dir.join(format!("{key}.{}.tmp", std::process::id()));
    if let Err(e) = fs::write(&temp, bytes).and_then(|_| fs::rename(&temp, dir.join(format!("{key}.{extension}")))) {
        let _ = fs::remove_file(temp);
        return Err(e.to_string());
    }
    clear_personal_audio(dir, key, Some(extension))
}

#[tauri::command(async)]
pub fn save_pronunciation(term_id: String, extension: String, bytes_base64: String, db: State<'_, Database>) -> Result<(), String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let bytes = STANDARD.decode(bytes_base64).map_err(|_| "录音数据编码无效".to_string())?;
    if bytes.len() > 5 * 1024 * 1024 { return Err("请选择不超过 5 MB 的 WAV、MP3 或 OGG 录音".into()); }
    with_media_lock(&db, |_| store_audio(&db.audio_dirs[0], &term_id, &extension, &bytes))
}

#[cfg(test)]
mod audio_tests {
    use super::*;
    const WAV: &[u8] = include_bytes!("../../scripts/fixtures/silence.wav");
    const MP3: &[u8] = include_bytes!("../../scripts/fixtures/silence.mp3");
    const OGG: &[u8] = include_bytes!("../../scripts/fixtures/silence.ogg");

    #[test]
    fn mismatched_recordings_never_replace_an_existing_file() {
        let dir = std::env::temp_dir().join(format!("pintype-formats-{}-{}", std::process::id(), Local::now().timestamp_micros()));
        let key = "test";
        store_audio(&dir, key, "wav", WAV).unwrap();
        for (ext, data) in [("wav", OGG), ("wav", MP3), ("ogg", WAV), ("ogg", MP3),
                            ("mp3", WAV), ("mp3", OGG), ("mp3", &MP3[..14]), ("wav", b"bad".as_slice())] {
            assert!(store_audio(&dir, key, ext, data).is_err());
            assert_eq!(fs::read(dir.join("test.wav")).unwrap(), WAV);
            assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        }
        for data in [MP3, &MP3[14..]] {
            store_audio(&dir, key, "mp3", data).unwrap();
            assert!(inventory(std::slice::from_ref(&dir)).unwrap()[key].format_ok);
        }
        // Previously restored files stay visible and untouched even if mislabeled.
        fs::write(dir.join("test.wav"), OGG).unwrap();
        let list = inventory(std::slice::from_ref(&dir)).unwrap();
        assert_eq!(list[key].extension, "wav");
        assert!(!list[key].format_ok);
        assert_eq!(fs::read(dir.join("test.wav")).unwrap(), OGG);
        clear_personal_audio(&dir, key, None).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn personal_audio_overrides_packaged_and_can_be_removed() {
        let dir = std::env::temp_dir().join(format!("pintype-audio-{}-{}", std::process::id(), Local::now().timestamp_micros()));
        let dirs = [dir.join("mine"), dir.join("packaged")];
        let key = "word-6df1-shen1";
        store_audio(&dirs[1], key, "wav", WAV).unwrap();
        assert!(!inventory(&dirs).unwrap()[key].personal);
        store_audio(&dirs[0], key, "wav", WAV).unwrap();
        let mut replacement = WAV.to_vec();
        *replacement.last_mut().unwrap() = 3;
        store_audio(&dirs[0], key, "wav", &replacement).unwrap();
        assert_eq!(fs::read(dirs[0].join(format!("{key}.wav"))).unwrap(), replacement);
        store_audio(&dirs[0], key, "ogg", OGG).unwrap();
        assert!(inventory(&dirs).unwrap()[key].personal);
        assert_eq!(inventory(&dirs).unwrap()[key].extension, "ogg");
        assert!(!dirs[0].join(format!("{key}.wav")).exists());
        assert!(store_audio(&dirs[0], key, "ogg", &[]).is_err());
        assert!(clear_personal_audio(&dirs[0], "../", None).is_err());
        clear_personal_audio(&dirs[0], key, None).unwrap();
        assert!(!inventory(&dirs).unwrap()[key].personal);
        assert_eq!(inventory(&dirs).unwrap()[key].extension, "wav");
        clear_personal_audio(&dirs[1], key, None).unwrap();
        for folder in dirs { fs::remove_dir(folder).unwrap(); }
        fs::remove_dir(dir).unwrap();
    }
}
