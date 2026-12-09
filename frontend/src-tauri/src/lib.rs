//! Pkay Math AI — Tauri shell.
//!
//! The React application in `../src` is the whole UI; this crate adds the parts a
//! browser cannot provide: Keystore-backed token storage, the native share sheet,
//! notifications, deep links and file pickers. The Rust API service in
//! `../../backend` stays the only place that talks to the database and the model.

mod secure;
mod share;

use tauri::{Listener, Manager};

#[derive(serde::Serialize)]
struct AppInfo {
    version: String,
    identifier: String,
    platform: &'static str,
    secure_storage: &'static str,
}

#[tauri::command]
fn app_info(app: tauri::AppHandle) -> AppInfo {
    let package = app.package_info();
    AppInfo {
        version: package.version.to_string(),
        identifier: app.config().identifier.clone(),
        platform: std::env::consts::OS,
        secure_storage: if cfg!(target_os = "android") {
            "android-keystore"
        } else {
            "app-data-file"
        },
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_biometric::init())
        .plugin(tauri_plugin_deep_link::init());

    // Logging is debug-only: a release build must not write conversation content
    // or tokens anywhere a logcat reader can reach.
    if cfg!(debug_assertions) {
        builder = builder.plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        );
    }

    builder
        .invoke_handler(tauri::generate_handler![
            app_info,
            secure::secure_store_set,
            secure::secure_store_get,
            secure::secure_store_delete,
            secure::secure_store_clear,
            share::share_text,
        ])
        .setup(|app| {
            // Register deep links for non-mobile targets; Android registers them
            // from the manifest through the plugin itself.
            #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                if let Err(err) = app.deep_link().register_all() {
                    log::warn!("deep link registration skipped: {err}");
                }
            }

            // Bring the main window forward when a notification is tapped.
            let handle = app.handle().clone();
            app.listen("notification://clicked", move |_event| {
                if let Some(window) = handle.get_webview_window("main") {
                    let _ = window.set_focus();
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Pkay Math AI");
}
