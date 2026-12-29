use super::*;
#[derive(Debug,Serialize,Deserialize)]
pub struct Favorite {
    pub text:String,
    pub pinyin:String,
    pub context:String,
}

#[derive(Deserialize)]
pub struct Entry { word:String, pinyin:String, note:String }

#[derive(Deserialize)]
#[serde(tag="action")]
pub enum Change {
    Words { items:Vec<Entry>, replace:bool },
    Articles { items:Vec<ArticleInput> },
    Delete { ids:Vec<i64> },
    Star { items:Vec<Favorite>, value:bool },
    Mark { id:i64, value:bool },
}

// Match MAX_WORD_PINYIN in library.ts: six letters, optional r, tone and space.
const MAX_WORD_PINYIN: usize = 40 * 9;
fn apply(conn:&mut Connection, change:Change)->Result<usize,String>{
    let tx=conn.transaction().map_err(err)?;
    let mut n=0;
    match change {
        Change::Words{items,replace}=>{
            for item in items {
                if item.word.trim().is_empty() || item.pinyin.trim().is_empty() || item.word.chars().count()>40 ||
                    item.note.chars().count()>100 || item.pinyin.len()>MAX_WORD_PINYIN {return Err("生词内容为空或过长".into());}
                n+=tx.execute("INSERT INTO custom_words(word,pinyin,note) VALUES(?1,?2,?3)
                    ON CONFLICT(word) DO UPDATE SET pinyin=excluded.pinyin,note=excluded.note WHERE ?4",
                    params![item.word,item.pinyin,item.note,replace]).map_err(err)?;
            }
        }
        Change::Articles{items}=>{
            for item in items {
                if item.title.trim().is_empty() || item.content.trim().is_empty() || item.tokens.is_empty() ||
                    item.content.chars().count()>20000 {return Err("文章内容为空或过长".into());}
                let tokens=serde_json::to_string(&item.tokens).map_err(|e|e.to_string())?;
                n+=tx.execute("INSERT INTO articles(title,content,tokens_json)
                    SELECT ?1,?2,?3 WHERE NOT EXISTS(SELECT 1 FROM articles WHERE content=?2)",
                    params![item.title,item.content,tokens]).map_err(err)?;
            }
        }
        Change::Delete{ids}=>{
            for id in ids { n+=tx.execute("DELETE FROM custom_words WHERE id=?1",[id]).map_err(err)?; }
        }
        Change::Star{items,value}=>{
            for item in items {
                if item.text.trim().is_empty() || item.pinyin.trim().is_empty(){return Err("收藏内容为空".into());}
                n+=if value {
                    tx.execute("INSERT OR IGNORE INTO favorites(text,pinyin,context) VALUES(?1,?2,?3)",
                        params![item.text,item.pinyin,item.context])
                }else{
                    tx.execute("DELETE FROM favorites WHERE text=?1 AND pinyin=?2",params![item.text,item.pinyin])
                }.map_err(err)?;
            }
        }
        Change::Mark{id,value}=>{
            n=tx.execute(if value {"INSERT OR IGNORE INTO favorite_articles VALUES(?1)"}
                else {"DELETE FROM favorite_articles WHERE article_id=?1"},[id]).map_err(err)?;
        }
    }
    tx.commit().map_err(err)?;
    Ok(n)
}

#[tauri::command]
pub fn manage_library(change:Change,db:State<'_,Database>)->Result<usize,String>{
    let mut conn=lock(&db)?;
    apply(&mut conn,change)
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn long_generated_readings_import_with_short_words() {
        let mut conn=Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../migrations/001_initial.sql")).unwrap();
        let word=|c:&str,n:usize| Entry{word:c.repeat(n),pinyin:vec!["zhuang1";n].join(" "),note:String::new()};
        let items=vec![word("装",1),word("装",31),word("装",40)];
        assert_eq!(items[2].pinyin.len(),319);
        assert_eq!(apply(&mut conn,Change::Words{items,replace:false}).unwrap(),3);
        let oversized=Entry{pinyin:"a".repeat(MAX_WORD_PINYIN+1),..word("装",2)};
        assert!(apply(&mut conn,Change::Words{items:vec![oversized],replace:false}).is_err());
    }
    #[test]
    fn word_conflicts_and_rollback(){
        let mut conn=Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../migrations/001_initial.sql")).unwrap();
        conn.execute_batch(include_str!("../migrations/010_library.sql")).unwrap();
        let entry=|w:&str| Entry{word:w.into(),pinyin:"shen1".into(),note:"".into()};
        let batch=|items,replace|Change::Words{items,replace};
        assert_eq!(apply(&mut conn,batch(vec![entry("深")],false)).unwrap(),1);
        assert_eq!(apply(&mut conn,batch(vec![entry("深")],false)).unwrap(),0);
        assert!(apply(&mut conn,batch(vec![entry("申"),entry("")],true)).is_err());
        assert_eq!(conn.query_row("select count(*) from custom_words",[],|r|r.get::<_,i64>(0)).unwrap(),1);
    }
}
