use super::*;
use base64::{engine::general_purpose::STANDARD,Engine};
use flate2::{bufread::GzDecoder,write::GzEncoder,Compression};
use rusqlite::types::Value as SqlValue;
use sha2::{Sha256,Digest};
use std::{collections::BTreeMap,io::{Read,Write},path::Path};
type Settings=BTreeMap<String,String>;
type Tables=BTreeMap<String,Vec<Vec<serde_json::Value>>>;
type Res<T>=Result<T,String>;
fn msg(e:impl std::fmt::Display)->String{ e.to_string() }
const TABLES:&[(&str,&str)]=&[
    ("attempts","id,item_text,expected,typed,correct,mode,elapsed_ms,tags_json,created_at"),
    ("mistakes","id,item_text,expected,typed,category,count,last_seen,correct_streak,context,review_due,review_last,review_checks,review_correct"),
    ("custom_words","id,word,pinyin,note,created_at"),("articles","id,title,content,tokens_json,created_at,revision,edit_version"),
    ("favorites","id,text,pinyin,context"),("favorite_articles","article_id"),
    ("article_progress","article_key,next_index,total,progress_version"),("assessments","id,payload,updated_at"),
    ("game_events","event_id"),("game_runs","id,payload,created_at"),
    ("survival_runs","id,active,payload,updated_at"),
    ("typing_runs","id,article_id,finished,payload,updated_at,plain"),
    ("endless_runs","id,active,turn,payload,updated_at")
];

#[derive(Serialize,Deserialize)]
struct Archive {
    format:String, created:String, settings:Settings, tables:Tables, audio:Settings
}
#[derive(Serialize)]
pub struct Summary {
    name:String, created:String, bytes:u64, attempts:usize, words:usize, articles:usize,
    favorites:usize, recordings:usize, hash:String
}
#[derive(Serialize)]
pub struct Restored { settings:Settings, safety:String }
#[derive(Serialize)]
pub struct Listing { folder:String, files:Vec<(String,u64)> }

fn base(db:&Database)->PathBuf {db.audio_dirs[0].parent().unwrap().parent().unwrap().join("backups")}
fn path_for(db:&Database,name:&str)->Res<PathBuf>{
    if !name.ends_with(".pintype") || !name.starts_with("PinType-") ||
        !name.chars().all(|c|c.is_ascii_alphanumeric()||"-_.".contains(c)) {
        return Err("备份文件名不正确".into());
    }
    Ok(base(db).join(name))
}
fn is_audio(name:&str)->bool {
    name.rsplit_once('.').is_some_and(|(stem,ext)|valid_audio_key(stem)&&
        AUDIO_FORMATS.contains(&ext.to_ascii_lowercase().as_str()))
}
fn collect(conn:&Connection,db:&Database,settings:Settings)->Res<Archive>{
    let mut tables=Tables::new();
    for &(table,cols) in TABLES {
        let mut stmt=conn.prepare(&format!("SELECT {cols} FROM {table}")).map_err(err)?;
        let n=stmt.column_count();
        let rows=stmt.query_map([],|r|{
            (0..n).map(|i|Ok(match r.get::<_,SqlValue>(i)?{
                SqlValue::Integer(v)=>v.into(), SqlValue::Text(s)=>s.into(),
                SqlValue::Null=>serde_json::Value::Null,
                _=>return Err(rusqlite::Error::InvalidQuery)
            })).collect::<rusqlite::Result<Vec<_>>>()
        }).map_err(err)?.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?;
        tables.insert(table.into(),rows);
    }
    let mut audio=Settings::new();
    let dir=&db.audio_dirs[0];
    if dir.try_exists().map_err(msg)? {
        for entry in fs::read_dir(dir).map_err(msg)? {
            let entry=entry.map_err(msg)?;
            let name=entry.file_name().to_string_lossy().into_owned();
            if is_audio(&name) && entry.file_type().map_err(msg)?.is_file(){
                audio.insert(name,STANDARD.encode(fs::read(entry.path()).map_err(msg)?));
            }
        }
    }
    Ok(Archive{format:"PinType-1".into(),created:Local::now().to_rfc3339(),settings,tables,audio})
}

const LIMIT:u64=512*1024*1024;
fn encode(a:&Archive)->Res<Vec<u8>>{
    let data=serde_json::to_vec(a).map_err(msg)?;
    if data.len() as u64>LIMIT {return Err("备份内容超过 512 MB，未写入文件。".into());}
    let mut encoder=GzEncoder::new(Vec::new(),Compression::fast());
    encoder.write_all(&data).map_err(msg)?;
    let bytes=encoder.finish().map_err(msg)?;
    if bytes.len() as u64>LIMIT {return Err("压缩文件过大".into());}
    Ok(bytes)
}
fn decode(bytes:&[u8])->Res<Archive>{
    let mut data=vec![];
    let mut decoder=GzDecoder::new(bytes);
    decoder.by_ref().take(LIMIT+1).read_to_end(&mut data).map_err(|_|"备份损坏或格式不符")?;
    if data.len() as u64>LIMIT{return Err("备份内容超过 512 MB".into());}
    if !decoder.into_inner().is_empty(){return Err("备份含多余数据".into());}
    let mut a:Archive=serde_json::from_slice(&data).map_err(|_|"无法读取备份数据")?;
    if let Some(rows)=a.tables.get_mut("articles") {
        for row in rows {
            if row.len()==5 {row.push(0.into());}
            if row.len()==6 {row.push(0.into());}
        }
    }
    if let Some(rows)=a.tables.get_mut("article_progress") {
        for row in rows {
            if row.len()==3 {row.push(0.into());}
        }
    }
    validate(&a)?;
    Ok(a)
}
// Payloads are stored as JSON strings in SQLite. read_snapshot only parses some
// rows and does not check the fields used when resuming a game or an assessment.
use serde_json::Value as Json;

fn text(value: &Json) -> bool {
    value.as_str().is_some_and(|s| !s.trim().is_empty())
}
fn strings(value: &Json) -> bool {
    value.as_array().is_some_and(|items| items.iter().all(Json::is_string))
}
fn natural(value: &Json) -> Option<u64> {
    value.as_u64().filter(|n| *n <= 9_007_199_254_740_991)
}
fn counts(value: &Json, keys: &[&str]) -> bool {
    keys.iter().all(|key| natural(&value[*key]).is_some())
}
fn day(value: &Json) -> bool {
    value.as_str().is_some_and(|s| s.len() == 10 && NaiveDate::parse_from_str(s, "%Y-%m-%d").is_ok())
}
fn prompt(item: &Json) -> bool {
    text(&item["text"]) && text(&item["pinyin"])
        && item.get("context").is_none_or(Json::is_string)
        && item.get("choices").is_none_or(strings)
}
fn mistake(value: &Json, key: &str) -> bool {
    let item = if key.is_empty() { value } else { &value[key] };
    prompt(item) && value["typed"].is_string() && strings(&value["tags"])
}
fn valid_paper(p: &Json) -> bool {
    let (Some(items), Some(results)) = (p["items"].as_array(), p["results"].as_array()) else { return false };
    // Older papers have neither answers nor completedDay. Null answers are
    // placeholders inserted when a pre-upgrade paper is continued.
    day(&p["day"]) && p.get("completedDay").is_none_or(day)
        && matches!(items.len(), 40 | 50) && results.len() <= items.len()
        && items.iter().all(|i| prompt(i) && text(&i["skill"]))
        && results.iter().all(Json::is_boolean)
        && p.get("answers").is_none_or(|a| a.as_array().is_some_and(|values| {
            values.len() == results.len() && values.iter().all(|v| v.is_null() || v.is_string())
        }))
}
fn valid_flow(row: &[Json], p: &Json) -> bool {
    let (Some(total), Some(cursor), Some(missed)) = (natural(&p["total"]), natural(&p["cursor"]), natural(&p["missed"])) else { return false };
    let correcting = p.get("correcting");
    let plain = p.get("plain").map_or(Some(false), Json::as_bool);
    total > 0 && cursor <= total && missed <= cursor + u64::from(correcting.is_some())
        && p["articleId"].is_i64() && row[1] == p["articleId"]
        && row[2].as_i64() == Some(i64::from(cursor == total))
        && row[5].as_i64().is_some_and(|n| Some(n) == plain.map(i64::from))
        && p["title"].is_string() && text(&p["updated"]) && counts(p, &["elapsed", "streak", "best"])
        && p["errors"].as_array().is_some_and(|list| list.iter().all(|e| mistake(e, "")))
        && correcting.is_none_or(|e| cursor < total && missed > 0 && mistake(e, ""))
}
fn valid_journey(row: &[Json], p: &Json, flight: bool) -> bool {
    let Some(active @ (0 | 1)) = row[1].as_i64() else { return false };
    if !day(&p["day"]) || !counts(p, &["best", "score", "right"]) { return false; }
    let Some(right) = natural(&p["right"]) else { return false };
    if flight {
        let Some(turns) = natural(&p["turns"]) else { return false };
        if p["active"].as_bool() != Some(active == 1) || right > turns || natural(&row[2]).is_none() { return false; }
        if active == 0 { return p["landed"].is_boolean(); }
        let Some(leg) = natural(&p["leg"]) else { return false };
        if p["rev"] != row[2] || turns > leg * 6 || turns + 6 < leg * 6 || leg == 0
            || !matches!(p["route"].as_str(), Some("calm" | "storm"))
            || !matches!(natural(&p["paint"]), Some(0..=3)) || !strings(&p["recent"]) { return false; }
    } else {
        let Some(cursor) = natural(&p["cursor"]) else { return false };
        if cursor > 20 || right > cursor || !p["timed"].is_boolean()
            || !matches!(p["route"].as_str(), Some("daily" | "personal"))
            || p.get("rev").is_some_and(|v| natural(v).is_none())
            || p.get("answerId").is_some_and(|v| !v.is_string()) { return false; }
        // Finished trips store only a Ticket; the UI distinguishes it by the
        // absence of active, not by an explicit false flag.
        if active == 0 {
            return p.get("active").is_none() && p["won"].is_boolean() && p["abandoned"].is_boolean()
                && counts(p, &["recovered"]);
        }
        if p["active"] != true || !p["double"].is_boolean() || !counts(p, &["turns", "supplied"]) { return false; }
    }
    let Some(misses) = p["misses"].as_array() else { return false };
    let key = if flight { "word" } else { "item" };
    let length = if flight { 6 } else { 20 };
    counts(p, &["combo", "elapsed"]) && matches!(natural(&p["lives"]), Some(1..=3))
        && p["shield"].is_boolean() && p["banner"].is_string() && p.get("draft").is_none_or(Json::is_string)
        && p["deck"].as_array().is_some_and(|deck| deck.len() == length && deck.iter().all(prompt))
        && p.get("feedback").is_none_or(|e| mistake(e, key))
        && misses.iter().all(|e| mistake(e, key) && (flight || (natural(&e["due"]).is_some()
            && e.get("recovered").is_none_or(Json::is_boolean))))
        // At the last station an active trip can only be answering an echo.
        && (flight || p["cursor"] != 20 || misses.iter().any(|e| e.get("recovered").is_none()))
}
pub(super) fn valid_payload(table: &str, row: &[Json], p: &Json) -> bool {
    if !text(&p["id"]) || p["id"] != row[0] { return false; }
    match table {
        "assessments" => valid_paper(p),
        "typing_runs" => valid_flow(row, p),
        "survival_runs" => valid_journey(row, p, false),
        "endless_runs" => valid_journey(row, p, true),
        "game_runs" => matches!(p["mode"].as_str(), Some("rain" | "boss" | "sprint"))
            && matches!(p["difficulty"].as_str(), Some("easy" | "normal" | "hard"))
            && matches!(natural(&p["stars"]), Some(0..=3)) && p["completed"].is_boolean() && p["won"].is_boolean()
            && counts(p, &["chapter", "score", "correct", "attempted", "max_combo", "elapsed_ms"])
            && natural(&p["correct"]) <= natural(&p["attempted"]),
        _ => false,
    }
}

fn validate(a:&Archive)->Res<()>{
    if a.format!="PinType-1" || a.tables.len()!=TABLES.len() {return Err("备份版本不兼容".into());}
    for &(table,cols) in TABLES {
        let rows=a.tables.get(table).ok_or("备份缺少必要数据")?;
        let names=cols.split(',').collect::<Vec<_>>();
        for row in rows {
            if row.len()!=names.len(){return Err("备份列数不符".into());}
            if table == "articles" && (natural(&row[5]).is_none() || natural(&row[6]).is_none()) {return Err("备份文章版本异常".into());}
            if table == "article_progress" && (natural(&row[3]).is_none() || !text(&row[0]) || !matches!((natural(&row[1]), natural(&row[2])),
                (Some(next), Some(total)) if total > 0 && next <= total)) {
                return Err("备份文章进度异常".into());
            }
            if table == "mistakes" {
                let col = |name: &str| names.iter().position(|n| *n == name).map(|i| &row[i]);
                if !matches!(col("correct_streak").and_then(natural), Some(0..=5))
                    || !matches!(col("count").and_then(natural), Some(0..))
                    || !matches!(col("review_checks").and_then(natural), Some(0..))
                    || !matches!(col("review_correct").and_then(natural), Some(0..)) {
                    return Err("备份错音记录数值异常".into());
                }
            }
            for (key,v) in names.iter().zip(row){
                if !v.is_string() && !v.is_i64(){return Err("备份字段类型错误".into());}
                if ["tags_json","tokens_json","payload"].contains(key) {
                    let obj:serde_json::Value=serde_json::from_str(v.as_str().ok_or("备份字段无效")?).map_err(msg)?;
                    match *key {
                        "payload" if !valid_payload(table, row, &obj) => return Err(format!("备份中 {table} 存档结构或进度异常")),
                        "tags_json" if !strings(&obj) => return Err("备份答题标签格式错误".into()),
                        "tokens_json" => {
                            let tokens = serde_json::from_value::<Vec<ArticleToken>>(obj).map_err(msg)?;
                            if tokens.is_empty() || tokens.iter().any(|t| t.text.trim().is_empty() || t.pinyin.trim().is_empty()) {
                                return Err("备份文章缺少练习内容".into());
                            }
                        }
                        _ => (),
                    }
                }
            }
        }
    }
    for (name,data) in &a.audio {
        if !is_audio(name) || STANDARD.decode(data).is_err(){return Err("录音数据损坏".into());}
    }
    Ok(())
}

fn read_bytes(path:&Path)->Res<Vec<u8>>{
    if fs::metadata(path).map_err(msg)?.len()>LIMIT{return Err("文件超过 512 MB".into());}
    fs::read(path).map_err(msg)
}
fn summary(name:String,a:&Archive,bytes:&[u8])->Summary{
    Summary{name,created:a.created.clone(),bytes:bytes.len() as u64,attempts:a.tables["attempts"].len(),
        words:a.tables["custom_words"].len(),articles:a.tables["articles"].len(),
        favorites:a.tables["favorites"].len()+a.tables["favorite_articles"].len(),
        recordings:a.audio.len(),hash:format!("{:x}",Sha256::digest(bytes))}
}
fn save_copy(db:&Database,label:&str,bytes:&[u8])->Res<String>{
    fs::create_dir_all(base(db)).map_err(msg)?;
    let name=format!("PinType-{}-{label}.pintype",Local::now().format("%Y%m%d-%H%M%S-%6f"));
    let target=path_for(db,&name)?;
    let mut f=fs::File::create_new(&target).map_err(msg)?;
    if let Err(e)=f.write_all(bytes).and_then(|_|f.sync_all()){
        drop(f);let _=fs::remove_file(target);return Err(msg(e));
    }
    Ok(name)
}
fn save(db:&Database,conn:&Connection,settings:Settings,label:&str)->Res<Summary>{
    save_archive(db, collect(conn,db,settings)?, label)
}
fn save_archive(db:&Database,a:Archive,label:&str)->Res<Summary>{
    validate(&a)?;
    let bytes=encode(&a)?;
    let name=save_copy(db,label,&bytes)?;
    Ok(summary(name,&a,&bytes))
}
fn load_tables(conn:&Connection,a:&Archive)->Res<()>{
    for &(table,cols) in TABLES {
        conn.execute(&format!("DELETE FROM {table}"),[]).map_err(err)?;
        let marks=vec!["?";cols.split(',').count()].join(",");
        let mut stmt=conn.prepare(&format!("INSERT INTO {table}({cols}) VALUES ({marks})")).map_err(err)?;
        for row in &a.tables[table]{
            let values=row.iter().map(|v|if let Some(s)=v.as_str(){SqlValue::Text(s.into())}else{SqlValue::Integer(v.as_i64().unwrap())});
            stmt.execute(rusqlite::params_from_iter(values)).map_err(err)?;
        }
    }
    read_snapshot(conn)?;
    Ok(())
}

// The normal archive validates every record. In recovery mode preserve the
// original SQLite pages (including committed WAL data) without parsing JSON.
fn recovery_copy(db:&Database,settings:&Settings)->Res<String> {
    let folder=base(db).join(format!("recovery-{}",Local::now().timestamp_micros()));
    fs::create_dir_all(base(db)).map_err(msg)?;
    fs::create_dir(&folder).map_err(msg)?;
    let source=Connection::open_with_flags(base(db).parent().unwrap().join("pintype.sqlite3"),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
    source.backup(rusqlite::DatabaseName::Main,folder.join("pintype.sqlite3"),None).map_err(err)?;
    let mut prefs=fs::File::create_new(folder.join("settings.json")).map_err(msg)?;
    serde_json::to_writer(&mut prefs,settings).map_err(msg)?;
    prefs.sync_all().map_err(msg)?;
    let dir=&db.audio_dirs[0];
    if dir.try_exists().map_err(msg)? {
        let copy=folder.join("audio");
        fs::create_dir(&copy).map_err(msg)?;
        for entry in fs::read_dir(dir).map_err(msg)? {
            let file=entry.map_err(msg)?;
            if !file.file_type().map_err(msg)?.is_file() {
                return Err("录音目录含子目录或链接，请先移出后再恢复。".into());
            }
            fs::copy(file.path(),copy.join(file.file_name())).map_err(msg)?;
        }
    }
    Ok(folder.to_string_lossy().into_owned())
}

fn restore(db:&Database,name:&str,hash:&str,settings:Settings,recovery:bool)->Res<Restored>{
    let bytes=read_bytes(&path_for(db,name)?)?;
    if format!("{:x}",Sha256::digest(&bytes))!=hash{return Err("文件已变化，请重新预览".into());}
    let a=decode(&bytes)?;
    let mut conn=lock(db)?;
    // Reserve the write lock before making either safety copy.
    let tx=conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).map_err(err)?;
    let safety=if recovery {
        recovery_copy(db,&settings).map_err(|e|format!("保全原始数据失败，已停止恢复。{e}"))?
    } else {
        save(db,&tx,settings,"before-restore")?.name
    };
    load_tables(&tx,&a)?;
    let dir=&db.audio_dirs[0];
    let parent=dir.parent().unwrap();
    fs::create_dir_all(parent).map_err(msg)?;
    let stage=parent.join(format!("stage-{}",Local::now().timestamp_micros()));
    let old=stage.with_extension("old");
    let existed=dir.try_exists().map_err(msg)?;
    fs::create_dir(&stage).map_err(msg)?;
    let staged=(||->Res<()>{
        for (name,data) in &a.audio{fs::write(stage.join(name),STANDARD.decode(data).map_err(msg)?).map_err(msg)?;}
        if existed{
            for entry in fs::read_dir(dir).map_err(msg)?{
                let e=entry.map_err(msg)?;
                if !e.file_type().map_err(msg)?.is_file(){return Err("录音目录含子目录或链接，请先移出后再恢复。".into());}
                if !is_audio(&e.file_name().to_string_lossy()){
                    fs::copy(e.path(),stage.join(e.file_name())).map_err(msg)?;
                }
            }
            fs::rename(dir,&old).map_err(msg)?;
        }
        Ok(())
    })();
    if let Err(e)=staged{let _=fs::remove_dir_all(&stage);return Err(e);}
    if let Err(e)=fs::rename(&stage,dir){
        if existed {fs::rename(&old,dir).map_err(msg)?;}
        let _=fs::remove_dir_all(&stage);
        return Err(msg(e));
    }
    if let Err(e)=tx.commit(){
        fs::rename(dir,&stage).map_err(msg)?;
        if existed {fs::rename(&old,dir).map_err(msg)?;}
        let _=fs::remove_dir_all(&stage);
        return Err(err(e));
    }
    if existed {let _=fs::remove_dir_all(old);}
    Ok(Restored{settings:a.settings,safety})
}
#[tauri::command]
pub fn create_backup(db:State<'_,Database>,settings:Settings)->Res<Summary>{
    // Collect every table and recording under one snapshot. Compression and
    // file I/O need only the owned archive, not the database writer slot.
    let archive=with_media_lock(&db, |conn| collect(conn,&db,settings))?;
    save_archive(&db,archive,"manual")
}
#[tauri::command]
pub fn list_backups(db:State<'_,Database>)->Res<Listing>{
    let folder=base(&db);
    let mut files=vec![];
    if folder.try_exists().map_err(msg)?{
        for entry in fs::read_dir(&folder).map_err(msg)? {
            let entry=entry.map_err(msg)?;
            let name=entry.file_name().to_string_lossy().into_owned();
            if path_for(&db,&name).is_ok() && entry.file_type().map_err(msg)?.is_file() {
                files.push((name,entry.metadata().map_err(msg)?.len()));
            }
        }
        files.sort_by(|a,b|b.0.cmp(&a.0));
    }
    Ok(Listing{folder:folder.to_string_lossy().into_owned(),files})
}
#[tauri::command]
pub fn preview_backup(db:State<'_,Database>,name:String)->Res<Summary>{
    let bytes=read_bytes(&path_for(&db,&name)?)?;
    let a=decode(&bytes)?;
    Ok(summary(name,&a,&bytes))
}
#[tauri::command]
pub fn restore_backup(db:State<'_,Database>,name:String,hash:String,settings:Settings,recovery:Option<bool>)->Res<Restored>{
    restore(&db,&name,&hash,settings,recovery.unwrap_or(false))
}

#[cfg(windows)]
fn choose(window:&tauri::Window,save:bool,ext:&str)->Res<Option<PathBuf>>{
    use windows_sys::Win32::UI::Controls::Dialogs::*;
    use std::os::windows::ffi::OsStringExt;
    let mut buf=vec![0u16;32768];
    if save {
        let default=format!("PinType-{}.{ext}",Local::now().format("%Y%m%d-%H%M%S"));
        for (dst,src) in buf.iter_mut().zip(default.encode_utf16()){*dst=src;}
    }
    let filter=format!("PinType (*.{ext})\0*.{ext}\0\0").encode_utf16().collect::<Vec<_>>();
    let suffix=format!("{ext}\0").encode_utf16().collect::<Vec<_>>();
    let mut opt=OPENFILENAMEW::default();
    opt.lStructSize=std::mem::size_of::<OPENFILENAMEW>() as u32;
    opt.hwndOwner=window.hwnd().map_err(msg)?.0;
    opt.lpstrFile=buf.as_mut_ptr();opt.nMaxFile=buf.len() as u32;
    opt.lpstrFilter=filter.as_ptr();opt.lpstrDefExt=suffix.as_ptr();
    opt.Flags=OFN_NOCHANGEDIR|OFN_PATHMUSTEXIST|OFN_EXPLORER|if save {0}else{OFN_FILEMUSTEXIST};
    // All UTF-16 buffers live until the synchronous Windows dialog returns.
    let success=unsafe{if save{GetSaveFileNameW(&mut opt)}else{GetOpenFileNameW(&mut opt)}};
    if success==0 {
        let code=unsafe{CommDlgExtendedError()};
        return if code==0{Ok(None)}else{Err(format!("无法选择文件 ({code})"))};
    }
    let end=buf.iter().position(|v|*v==0).ok_or("路径过长")?;
    Ok(Some(std::ffi::OsString::from_wide(&buf[..end]).into()))
}

#[cfg(target_os = "macos")]
fn choose(_: &tauri::Window, save: bool, ext: &str) -> Res<Option<PathBuf>> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponseCancel, NSModalResponseOK, NSOpenPanel, NSSavePanel};
    use objc2_foundation::{NSArray, NSString};

    // Synchronous Tauri commands run on the UI thread. AppKit requires it.
    let main = MainThreadMarker::new().ok_or("请在应用主线程打开文件选择窗口")?;
    let show = |panel: &NSSavePanel| -> Res<Option<PathBuf>> {
        let suffix = NSString::from_str(ext);
        // Custom backup files have no registered system type.
        #[allow(deprecated)]
        panel.setAllowedFileTypes(Some(&NSArray::from_slice(&[&*suffix])));
        let response = panel.runModal();
        if response == NSModalResponseCancel {
            return Ok(None);
        }
        if response != NSModalResponseOK {
            return Err(format!("文件选择窗口异常关闭 ({response})"));
        }
        panel.URL().and_then(|url| url.to_file_path()).map(Some)
            .ok_or_else(|| "无法读取选中的本地文件路径".into())
    };
    if save {
        let panel = NSSavePanel::savePanel(main);
        let name = format!("PinType-{}.{ext}", Local::now().format("%Y%m%d-%H%M%S"));
        panel.setNameFieldStringValue(&NSString::from_str(&name));
        show(&panel)
    } else {
        let panel = NSOpenPanel::openPanel(main);
        panel.setAllowsMultipleSelection(false);
        panel.setCanChooseDirectories(false);
        panel.setCanChooseFiles(true);
        show(&panel)
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
fn choose(_: &tauri::Window, _: bool, _: &str) -> Res<Option<PathBuf>> {
    Err("当前平台尚未支持文件选择".into())
}

#[tauri::command]
pub fn import_backup(window:tauri::Window,db:State<'_,Database>)->Res<Option<Summary>>{
    let Some(file)=choose(&window,false,"pintype")? else{return Ok(None)};
    let bytes=read_bytes(&file)?;
    let a=decode(&bytes)?;
    let name=save_copy(&db,"import",&bytes)?;
    Ok(Some(summary(name,&a,&bytes)))
}

#[tauri::command]
pub fn export_file(window:tauri::Window,db:State<'_,Database>,name:Option<String>,csv:Option<String>,conflicts:Option<String>)->Res<Option<String>>{
    let (bytes,ext)=match (name,csv,conflicts){
        (Some(name),None,None)=>(read_bytes(&path_for(&db,&name)?)?,"pintype"),
        (None,Some(csv),None)=>(csv.into_bytes(),"csv"),
        (None,None,Some(json))=>(json.into_bytes(),"json"),
        _=>return Err("请选择一种导出内容".into()),
    };
    let Some(mut file)=choose(&window,true,ext)? else{return Ok(None)};
    if !file.extension().is_some_and(|s|s.eq_ignore_ascii_case(ext)){file.set_extension(ext);}
    let mut handle=fs::File::create_new(&file).map_err(|e|if e.kind()==std::io::ErrorKind::AlreadyExists{
        "文件已存在，请使用其他名称。".into()
    }else{msg(e)})?;
    handle.write_all(&bytes).and_then(|_|handle.sync_all()).map_err(msg)?;
    Ok(Some(file.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn backup_snapshot_excludes_concurrent_writes_and_recording_changes() {
        let root=std::env::temp_dir().join(format!("pintype-snapshot-{}-{}",std::process::id(),Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let other=Database::open(root.clone(),None).unwrap();
        lock(&other).unwrap().busy_timeout(std::time::Duration::ZERO).unwrap();
        let write="BEGIN IMMEDIATE;
            INSERT INTO attempts(item_text,expected,typed,correct,mode) VALUES('我','wo3','wo3',1,'words');
            INSERT INTO game_events(event_id) VALUES('test-answer'); COMMIT;";
        let snapshot=with_media_lock(&db, |conn| {
            assert!(!conn.is_autocommit());
            let error=lock(&other)?.execute_batch(write).unwrap_err();
            assert_eq!(error.sqlite_error_code(),Some(rusqlite::ErrorCode::DatabaseBusy));
            assert!(with_media_lock(&other, |_| -> Res<()> {panic!("recording writer entered snapshot")}).is_err());
            collect(conn,&db,Settings::new())
        }).unwrap();
        lock(&other).unwrap().execute_batch(write).unwrap();
        let after=with_media_lock(&db, |conn|collect(conn,&db,Settings::new())).unwrap();
        for table in ["attempts","game_events"] {
            assert!(snapshot.tables[table].is_empty());
            assert_eq!(after.tables[table].len(),1);
        }
        drop(other);drop(db);fs::remove_dir_all(root).unwrap();
    }

    fn flight() -> Json {
        json!({"id":"flight","active":true,"rev":2,"day":"2026-01-02","score":0,"turns":0,
            "best":0,"right":0,"combo":0,"lives":3,"shield":false,"paint":0,"recent":[],
            "route":"calm","leg":1,"elapsed":0,"draft":"","misses":[],"banner":"开始",
            "deck":vec![json!({"id":"w","text":"深圳","pinyin":"shen1 zhen4"});6]})
    }

    #[test]
    fn validate_old_and_damaged_records() {
        let prompt = json!({"id":"w","text":"深","pinyin":"shen1","skill":"声调"});
        let mut paper = json!({"day":"2026-01-02","items":vec![prompt.clone();40],"results":[true]});
        assert!(valid_paper(&paper));
        paper["answers"] = json!([null]);
        assert!(valid_paper(&paper));
        paper["answers"] = json!([]);
        assert!(!valid_paper(&paper));
        paper["answers"] = json!(vec![Json::Null;41]);
        paper["results"] = json!(vec![true;41]);
        assert!(!valid_paper(&paper));

        let mut flow = json!({"id":"run","articleId":-1,"title":"旧版","total":3,"cursor":1,
            "elapsed":300,"missed":0,"streak":1,"best":1,"errors":[],"updated":"2026-01-02T00:00:00Z"});
        let row = [json!("run"),json!(-1),json!(0),Json::Null,Json::Null,json!(0)];
        assert!(valid_payload("typing_runs", &row, &flow));
        flow["cursor"] = json!(4);
        assert!(!valid_payload("typing_runs", &row, &flow));

        let mut trip = json!({"id":"trip","active":true,"day":"2026-01-02","route":"daily","timed":false,
            "deck":vec![prompt;20],"cursor":0,"right":0,"combo":0,"best":0,"score":0,"lives":3,
            "shield":false,"double":false,"elapsed":0,"turns":0,"supplied":0,"misses":[],"banner":"出发"});
        let active = [json!("trip"),json!(1)];
        assert!(valid_payload("survival_runs", &active, &trip));
        trip["cursor"] = json!(20);
        assert!(!valid_payload("survival_runs", &active, &trip));
        trip["misses"] = json!([{"item":{"text":"深","pinyin":"shen1"},"typed":"","tags":[],"due":22}]);
        assert!(valid_payload("survival_runs", &active, &trip));
        trip["lives"] = json!(4);
        assert!(!valid_payload("survival_runs", &active, &trip));
        let ticket = json!({"id":"trip","day":"2026-01-02","route":"daily","timed":true,"cursor":20,
            "right":19,"score":123,"best":10,"recovered":1,"won":true,"abandoned":false});
        assert!(valid_payload("survival_runs", &[json!("trip"),json!(0)], &ticket));

        let row = [json!("flight"),json!(1),json!(2)];
        for (field, invalid) in [("leg",json!(2)), ("deck",json!([])), ("rev",json!(1)), ("lives",json!(0)), ("feedback",json!({}))] {
            let mut p = flight();
            p[field] = invalid;
            assert!(!valid_payload("endless_runs", &row, &p), "{field}");
        }
        let mut game = json!({"id":"game","mode":"sprint","difficulty":"easy","chapter":0,"stars":1,
            "won":true,"completed":true,"score":10,"correct":1,"attempted":1,"max_combo":1,"elapsed_ms":60000});
        assert!(valid_payload("game_runs", &[json!("game")], &game));
        game["stars"] = json!(4);
        assert!(!valid_payload("game_runs", &[json!("game")], &game));
    }

    #[test]
    fn recovery_preserves_unreadable_rows_and_pending_answers() {
        let root=std::env::temp_dir().join(format!("pintype-damaged-{}",Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let good=save(&db,&lock(&db).unwrap(),Settings::new(),"test").unwrap();
        let prefs=Settings::from([("pintype.flow.pending.v1".into(),"[1]".into())]);
        fs::create_dir_all(&db.audio_dirs[0]).unwrap();
        fs::write(db.audio_dirs[0].join("sample.wav"),b"recording").unwrap();
        lock(&db).unwrap().execute("INSERT INTO assessments VALUES('bad','{','2026-01-01')",[]).unwrap();
        assert!(read_snapshot(&lock(&db).unwrap()).is_err());
        assert!(restore(&db,&good.name,&good.hash,prefs.clone(),false).is_err());
        assert!(restore(&db,&good.name,"bad",prefs.clone(),true).is_err());
        assert!(read_snapshot(&lock(&db).unwrap()).is_err());
        let restored=restore(&db,&good.name,&good.hash,prefs.clone(),true).unwrap();
        let copy=PathBuf::from(restored.safety);
        let saved=Connection::open(copy.join("pintype.sqlite3")).unwrap();
        assert_eq!(saved.query_row("SELECT payload FROM assessments",[],|r|r.get::<_,String>(0)).unwrap(),"{");
        assert_eq!(fs::read(copy.join("audio/sample.wav")).unwrap(),b"recording");
        assert_eq!(serde_json::from_slice::<Settings>(&fs::read(copy.join("settings.json")).unwrap()).unwrap(),prefs);
        assert!(read_snapshot(&lock(&db).unwrap()).unwrap().papers.is_empty());
        drop(saved);
        drop(db);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn restore_roundtrip_and_recovery(){
        let root=std::env::temp_dir().join(format!("pintype-backup-{}-{}",std::process::id(),Local::now().timestamp_micros()));
        let db=Database::open(root.clone(),None).unwrap();
        let dir=&db.audio_dirs[0];
        fs::create_dir_all(dir).unwrap();
        let wav = include_bytes!("../../scripts/fixtures/silence.wav");
        let ogg = include_bytes!("../../scripts/fixtures/silence.ogg");
        fs::write(dir.join("sample.wav"), wav).unwrap();
        fs::write(dir.join("sample.ogg"), ogg).unwrap();
        let mut prefs=Settings::new();prefs.insert("pintype.plain".into(),"yes".into());
        let damaged_key="pintype.arcade.damaged.test";
        let damaged=json!({"key":"pintype.arcade.event.partial","raw":"{"}).to_string();
        prefs.insert(damaged_key.into(),damaged.clone());
        let legacy_key="pintype.article.draft.v1";
        let second_key="pintype.article.draft.v1.27b5b1d6-19a4-4ce6-8f82-000000000001";
        prefs.insert(legacy_key.into(),json!({"title":"甲","content":"草稿一","tokens":null}).to_string());
        prefs.insert(second_key.into(),json!({"title":"乙","content":"草稿二","tokens":null}).to_string());
        let first={
            let conn=lock(&db).unwrap();
            conn.execute_batch("INSERT INTO favorites(text,pinyin) VALUES('深','shen1');
                INSERT INTO custom_words(word,pinyin) VALUES('深','shen1');
                INSERT INTO attempts(item_text,expected,typed,correct,mode) VALUES('深','shen1','shen1',1,'words');
                INSERT INTO favorite_articles VALUES(-1);
                INSERT INTO articles(title,content,tokens_json) VALUES('练习','深','[{\"text\":\"深\",\"pinyin\":\"shen1\"}]');
                INSERT INTO article_progress VALUES('plain:1',1,1,7);").unwrap();
            conn.execute("INSERT INTO endless_runs VALUES('flight',1,2,?1,'2026-01-02')", [flight().to_string()]).unwrap();
            let mut legacy = collect(&conn, &db, Settings::new()).unwrap();
            legacy.tables.get_mut("articles").unwrap()[0].truncate(5);
            legacy.tables.get_mut("article_progress").unwrap()[0].truncate(3);
            let decoded=decode(&encode(&legacy).unwrap()).unwrap();
            assert_eq!(decoded.tables["articles"][0][5..], [json!(0),json!(0)]);
            assert_eq!(decoded.tables["article_progress"][0][3],0);
            let mut broken = collect(&conn, &db, Settings::new()).unwrap();
            broken.tables.get_mut("endless_runs").unwrap()[0][3] = json!(r#"{"id":"flight"}"#);
            let bytes = encode(&broken).unwrap();
            let name = save_copy(&db, "invalid", &bytes).unwrap();
            let hash = format!("{:x}", Sha256::digest(&bytes));
            drop(conn);
            assert!(matches!(restore(&db, &name, &hash, Settings::new(),false), Err(e) if e.contains("endless_runs")));
            let conn = lock(&db).unwrap();
            assert_eq!(read_snapshot(&conn).unwrap().flights[0], flight());
            let first=save(&db,&conn,prefs,"test").unwrap();
            conn.execute_batch("DELETE FROM custom_words;DELETE FROM favorites;DELETE FROM attempts;").unwrap();
            first
        };
        fs::write(dir.join("sample.wav"),b"current").unwrap();
        fs::remove_file(dir.join("sample.ogg")).unwrap();
        assert!(restore(&db,&first.name,"bad",Settings::new(),false).is_err());
        // Exchange only synthetic test data between CI runners.
        if let Some(out) = std::env::var_os("PINTYPE_TEST_EXPORT") {
            fs::copy(path_for(&db, &first.name).unwrap(), out).unwrap();
        }
        let first = if let Some(input) = std::env::var_os("PINTYPE_TEST_IMPORT") {
            let bytes = read_bytes(&PathBuf::from(input)).unwrap();
            let archive = decode(&bytes).unwrap();
            let name = save_copy(&db, "import", &bytes).unwrap();
            summary(name, &archive, &bytes)
        } else {
            first
        };
        let result=restore(&db,&first.name,&first.hash,Settings::new(),false).unwrap();
        assert_eq!(result.settings["pintype.plain"],"yes");
        assert_eq!(result.settings[damaged_key],damaged);
        assert_eq!(serde_json::from_str::<Json>(&result.settings[legacy_key]).unwrap()["content"],"草稿一");
        assert_eq!(serde_json::from_str::<Json>(&result.settings[second_key]).unwrap()["content"],"草稿二");
        let s=read_snapshot(&lock(&db).unwrap()).unwrap();
        assert_eq!(s.progress[0].progress_version,7);
        assert_eq!((s.words.len(),s.favorites.len(),s.articles.len(),s.progress.len(),s.total_count,s.flights.len()),(1,1,1,1,1,1));
        assert_eq!(fs::read(dir.join("sample.wav")).unwrap(), wav.as_slice());
        assert_eq!(fs::read(dir.join("sample.ogg")).unwrap(), ogg.as_slice());
        let b=read_bytes(&path_for(&db,&result.safety).unwrap()).unwrap();
        assert!(decode(&b[..b.len()-5]).is_err());
        assert!(decode(&[b.as_slice(),b"extra"].concat()).is_err());
        let hash=format!("{:x}",Sha256::digest(&b));
        restore(&db,&result.safety,&hash,Settings::new(),false).unwrap();
        assert_eq!(read_snapshot(&lock(&db).unwrap()).unwrap().total_count,0);
        assert_eq!(fs::read(dir.join("sample.wav")).unwrap(),b"current");
        assert!(!dir.join("sample.ogg").exists());
        drop(db);fs::remove_dir_all(root).unwrap();
    }
}
