mod db;

use db::Database;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_data = app.path().app_data_dir()?;
            let resource_dir = app.path().resource_dir().ok();
            let database = Database::open(app_data, resource_dir)
                .map_err(|error| std::io::Error::other(error.to_string()))?;
            app.manage(database);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::get_snapshot,
            db::library::manage_library,
            db::backup::create_backup,
            db::backup::list_backups,
            db::backup::preview_backup,
            db::backup::restore_backup,
            db::backup::export_file,
            db::backup::import_backup,
            db::save_attempt,
            db::save_flow_time,
            db::save_survival,
            db::save_endless,
            db::load_survival,
            db::save_game_run,
            db::get_game_runs,
            db::save_custom_word,
            db::delete_custom_word,
            db::save_article,
            db::delete_article,
            db::save_pronunciation,
            db::list_pronunciations,
            db::remove_pronunciation,
            db::pronunciation_asset_path
        ])
        .run(tauri::generate_context!())
        .expect("启动 PinType 拼练失败");
}
