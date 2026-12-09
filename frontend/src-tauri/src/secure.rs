//! Secure key/value storage exposed to the UI as `secure_store_*` commands.
//!
//! On Android every value is encrypted with an AES-256-GCM key that lives in the
//! Android Keystore (see `gen/android/.../SecureVault.kt`), so the token cannot be
//! read back from a copied app data directory. On desktop builds the same API is
//! backed by a JSON file in the app data directory; that path is for development
//! only and is logged as such in debug builds.

#[cfg(not(target_os = "android"))]
use std::collections::BTreeMap;
#[cfg(not(target_os = "android"))]
use std::path::PathBuf;
#[cfg(not(target_os = "android"))]
use tauri::Manager;

/// Keys are restricted so a caller cannot smuggle path separators or prefixed
/// names into the platform layer.
const MAX_KEY_LEN: usize = 64;
const MAX_VALUE_BYTES: usize = 8 * 1024;
const ALLOWED_KEY: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-";

fn validate_key(key: &str) -> Result<(), String> {
    if key.is_empty() || key.len() > MAX_KEY_LEN {
        return Err("invalid key length".into());
    }
    if !key.bytes().all(|b| ALLOWED_KEY.contains(&b)) {
        return Err("invalid key characters".into());
    }
    if key.starts_with('.') {
        return Err("invalid key".into());
    }
    Ok(())
}

fn validate_value(value: &str) -> Result<(), String> {
    if value.len() > MAX_VALUE_BYTES {
        return Err("value too large".into());
    }
    Ok(())
}

#[tauri::command]
pub fn secure_store_set(app: tauri::AppHandle, key: String, value: String) -> Result<(), String> {
    validate_key(&key)?;
    validate_value(&value)?;
    platform::set(&app, &key, &value)
}

#[tauri::command]
pub fn secure_store_get(app: tauri::AppHandle, key: String) -> Result<Option<String>, String> {
    validate_key(&key)?;
    platform::get(&app, &key)
}

#[tauri::command]
pub fn secure_store_delete(app: tauri::AppHandle, key: String) -> Result<(), String> {
    validate_key(&key)?;
    platform::delete(&app, &key)
}

#[tauri::command]
pub fn secure_store_clear(app: tauri::AppHandle) -> Result<(), String> {
    platform::clear(&app)
}

// ---------------------------------------------------------------- android impl

#[cfg(target_os = "android")]
mod platform {
    use jni::objects::{GlobalRef, JClass, JObject, JString, JValue};
    use jni::{JNIEnv, JavaVM};
    use tauri::AppHandle;

    const VAULT_CLASS: &str = "fun.pkay.mathai.SecureVault";

    /// Resolves the app class loader. Threads spawned by Rust are not attached to
    /// the Android class loader chain, so `FindClass` would miss app classes;
    /// going through the context's own loader always works.
    fn with_env<R>(f: impl FnOnce(&mut JNIEnv, &JObject) -> Result<R, String>) -> Result<R, String> {
        let ctx = ndk_context::android_context();
        let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.map_err(|e| e.to_string())?;
        let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
        // The context is a global reference owned by ndk-context; it stays valid
        // for the life of the process and must not be deleted here.
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };
        f(&mut env, &context)
    }

    fn vault_class<'a>(env: &mut JNIEnv<'a>, context: &JObject) -> Result<JClass<'a>, String> {
        let loader = env
            .call_method(context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])
            .and_then(|v| v.l())
            .map_err(|e| e.to_string())?;
        let name = env.new_string(VAULT_CLASS).map_err(|e| e.to_string())?;
        let class = env
            .call_method(
                &loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[JValue::Object(&name)],
            )
            .and_then(|v| v.l())
            .map_err(|e| e.to_string())?;
        Ok(JClass::from(class))
    }

    fn throw_to_string(env: &mut JNIEnv, err: jni::errors::Error) -> String {
        if matches!(err, jni::errors::Error::JavaException) {
            env.exception_clear().ok();
            return "native storage error".to_string();
        }
        err.to_string()
    }

    pub fn set(_app: &AppHandle, key: &str, value: &str) -> Result<(), String> {
        with_env(|env, context| {
            let class = vault_class(env, context)?;
            let jkey = env.new_string(key).map_err(|e| e.to_string())?;
            let jvalue = env.new_string(value).map_err(|e| e.to_string())?;
            let ok = env
                .call_static_method(
                    &class,
                    "set",
                    "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)Z",
                    &[
                        JValue::Object(context),
                        JValue::Object(&jkey),
                        JValue::Object(&jvalue),
                    ],
                )
                .and_then(|v| v.z())
                .map_err(|e| throw_to_string(env, e))?;
            if ok {
                Ok(())
            } else {
                Err("secure storage rejected the write".into())
            }
        })
    }

    pub fn get(_app: &AppHandle, key: &str) -> Result<Option<String>, String> {
        with_env(|env, context| {
            let class = vault_class(env, context)?;
            let jkey = env.new_string(key).map_err(|e| e.to_string())?;
            let result = env
                .call_static_method(
                    &class,
                    "get",
                    "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;",
                    &[JValue::Object(context), JValue::Object(&jkey)],
                )
                .and_then(|v| v.l())
                .map_err(|e| throw_to_string(env, e))?;
            if result.is_null() {
                return Ok(None);
            }
            let jstr = JString::from(result);
            env.get_string(&jstr)
                .map(|s| Some(String::from(s)))
                .map_err(|e| e.to_string())
        })
    }

    pub fn delete(_app: &AppHandle, key: &str) -> Result<(), String> {
        with_env(|env, context| {
            let class = vault_class(env, context)?;
            let jkey = env.new_string(key).map_err(|e| e.to_string())?;
            env.call_static_method(
                &class,
                "delete",
                "(Landroid/content/Context;Ljava/lang/String;)Z",
                &[JValue::Object(context), JValue::Object(&jkey)],
            )
            .map_err(|e| throw_to_string(env, e))?;
            Ok(())
        })
    }

    pub fn clear(_app: &AppHandle) -> Result<(), String> {
        with_env(|env, context| {
            let class = vault_class(env, context)?;
            env.call_static_method(
                &class,
                "clear",
                "(Landroid/content/Context;)Z",
                &[JValue::Object(context)],
            )
            .map_err(|e| throw_to_string(env, e))?;
            Ok(())
        })
    }

    // Keeps the unused-import warnings away for desktop-only code paths.
    #[allow(dead_code)]
    fn _assert_types(_: GlobalRef) {}
}

// --------------------------------------------------- desktop / dev fallback

#[cfg(not(target_os = "android"))]
mod platform {
    use super::*;

    fn vault_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
        let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(dir.join("secure-store.json"))
    }

    fn read(app: &tauri::AppHandle) -> Result<BTreeMap<String, String>, String> {
        let path = vault_path(app)?;
        match std::fs::read_to_string(&path) {
            Ok(raw) => serde_json::from_str(&raw).map_err(|e| e.to_string()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
            Err(e) => Err(e.to_string()),
        }
    }

    fn write(app: &tauri::AppHandle, map: &BTreeMap<String, String>) -> Result<(), String> {
        let path = vault_path(app)?;
        let raw = serde_json::to_string(map).map_err(|e| e.to_string())?;
        std::fs::write(&path, raw).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
        }
        Ok(())
    }

    pub fn set(app: &tauri::AppHandle, key: &str, value: &str) -> Result<(), String> {
        let mut map = read(app)?;
        map.insert(key.to_string(), value.to_string());
        write(app, &map)
    }

    pub fn get(app: &tauri::AppHandle, key: &str) -> Result<Option<String>, String> {
        Ok(read(app)?.get(key).cloned())
    }

    pub fn delete(app: &tauri::AppHandle, key: &str) -> Result<(), String> {
        let mut map = read(app)?;
        map.remove(key);
        write(app, &map)
    }

    pub fn clear(app: &tauri::AppHandle) -> Result<(), String> {
        write(app, &BTreeMap::new())
    }
}
