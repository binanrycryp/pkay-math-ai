//! Native share sheet. Android opens `ACTION_SEND` from the Keystore-backed
//! Kotlin bridge; other targets fall back to the clipboard so the UI keeps one
//! code path.

const MAX_SHARE_BYTES: usize = 16 * 1024;

#[tauri::command]
pub fn share_text(app: tauri::AppHandle, text: String, title: Option<String>) -> Result<(), String> {
    if text.trim().is_empty() {
        return Err("nothing to share".into());
    }
    if text.len() > MAX_SHARE_BYTES {
        return Err("share payload too large".into());
    }
    let title = title.unwrap_or_else(|| "Pkay Math AI".to_string());
    platform::share(&app, &text, &title)
}

#[cfg(target_os = "android")]
mod platform {
    use jni::objects::{JObject, JValue};
    use jni::{JNIEnv, JavaVM};
    use tauri::AppHandle;

    const SHARE_CLASS: &str = "fun.pkay.mathai.ShareBridge";

    fn with_env<R>(f: impl FnOnce(&mut JNIEnv, &JObject) -> Result<R, String>) -> Result<R, String> {
        let ctx = ndk_context::android_context();
        let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.map_err(|e| e.to_string())?;
        let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };
        f(&mut env, &context)
    }

    pub fn share(_app: &AppHandle, text: &str, title: &str) -> Result<(), String> {
        with_env(|env, context| {
            let loader = env
                .call_method(context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])
                .and_then(|v| v.l())
                .map_err(|e| e.to_string())?;
            let name = env.new_string(SHARE_CLASS).map_err(|e| e.to_string())?;
            let class = env
                .call_method(
                    &loader,
                    "loadClass",
                    "(Ljava/lang/String;)Ljava/lang/Class;",
                    &[JValue::Object(&name)],
                )
                .and_then(|v| v.l())
                .map_err(|e| e.to_string())?;
            let jtext = env.new_string(text).map_err(|e| e.to_string())?;
            let jtitle = env.new_string(title).map_err(|e| e.to_string())?;
            let ok = env
                .call_static_method(
                    jni::objects::JClass::from(class),
                    "shareText",
                    "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)Z",
                    &[
                        JValue::Object(context),
                        JValue::Object(&jtext),
                        JValue::Object(&jtitle),
                    ],
                )
                .and_then(|v| v.z())
                .map_err(|e| e.to_string())?;
            if ok {
                Ok(())
            } else {
                Err("no share target".into())
            }
        })
    }
}

#[cfg(not(target_os = "android"))]
mod platform {
    use tauri::AppHandle;
    use tauri_plugin_clipboard_manager::ClipboardExt;

    pub fn share(app: &AppHandle, text: &str, _title: &str) -> Result<(), String> {
        app.clipboard()
            .write_text(text.to_string())
            .map_err(|e| e.to_string())
    }
}
