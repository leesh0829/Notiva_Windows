#[cfg(target_os = "windows")]
use std::fs;
#[cfg(target_os = "windows")]
use std::net::{SocketAddr, TcpStream};
#[cfg(target_os = "windows")]
use std::path::{Path, PathBuf};
#[cfg(target_os = "windows")]
use std::process::Command;
#[cfg(target_os = "windows")]
use std::time::Duration;
#[cfg(target_os = "windows")]
use tauri::Manager;
#[cfg(target_os = "windows")]
use tauri::Runtime;

#[cfg(target_os = "windows")]
const EMBEDDED_RUNTIME_DIR: &str = "embedded-runtime";

#[cfg(target_os = "windows")]
fn development_runtime_root() -> PathBuf {
  PathBuf::from(env!("CARGO_MANIFEST_DIR"))
    .join("..")
    .join("..")
    .join("windows-runtime")
}

#[cfg(target_os = "windows")]
fn development_backend_root() -> PathBuf {
  PathBuf::from(env!("CARGO_MANIFEST_DIR"))
    .join("..")
    .join("..")
    .join("backend")
}

#[cfg(target_os = "windows")]
fn bundled_runtime_root<M: Manager<R>, R: Runtime>(manager: &M) -> Result<PathBuf, String> {
  manager
    .path()
    .resource_dir()
    .map(|path| path.join(EMBEDDED_RUNTIME_DIR))
    .map_err(|err| format!("failed to resolve bundled runtime: {err}"))
}

#[cfg(target_os = "windows")]
fn resolve_runtime_source<M: Manager<R>, R: Runtime>(manager: &M) -> Result<PathBuf, String> {
  let development_root = development_runtime_root();
  if development_root.join("backend_launcher.py").exists() {
    return Ok(development_root);
  }

  let bundled_root = bundled_runtime_root(manager)?;
  if bundled_root.join("backend_launcher.py").exists() {
    return Ok(bundled_root);
  }

  Err("embedded runtime resources were not found".to_string())
}

#[cfg(target_os = "windows")]
fn copy_runtime_tree(source: &Path, target: &Path) -> Result<(), String> {
  for entry in fs::read_dir(source).map_err(|err| format!("failed to read runtime dir: {err}"))? {
    let entry = entry.map_err(|err| format!("failed to enumerate runtime dir: {err}"))?;
    let entry_type = entry
      .file_type()
      .map_err(|err| format!("failed to inspect runtime entry: {err}"))?;
    let source_path = entry.path();
    let name = entry.file_name();
    let name_text = name.to_string_lossy();

    if name_text == "runtime-data" || name_text == "__pycache__" {
      continue;
    }

    let target_path = target.join(&name);
    if entry_type.is_dir() {
      fs::create_dir_all(&target_path)
        .map_err(|err| format!("failed to create runtime subdir: {err}"))?;
      copy_runtime_tree(&source_path, &target_path)?;
      continue;
    }

    if name_text == "backend.runtime.json" && target_path.exists() {
      continue;
    }

    if let Some(parent) = target_path.parent() {
      fs::create_dir_all(parent)
        .map_err(|err| format!("failed to create runtime parent dir: {err}"))?;
    }
    fs::copy(&source_path, &target_path)
      .map_err(|err| format!("failed to copy runtime file {:?}: {err}", source_path))?;
  }

  Ok(())
}

#[cfg(target_os = "windows")]
fn prepare_writable_runtime<M: Manager<R>, R: Runtime>(
  manager: &M,
  source_root: &Path,
) -> Result<PathBuf, String> {
  let writable_root = manager
    .path()
    .app_local_data_dir()
    .map_err(|err| format!("failed to resolve app data dir: {err}"))?
    .join(EMBEDDED_RUNTIME_DIR);

  fs::create_dir_all(&writable_root)
    .map_err(|err| format!("failed to create writable runtime dir: {err}"))?;
  copy_runtime_tree(source_root, &writable_root)?;
  let development_runtime = development_runtime_root();
  if source_root == development_runtime {
    let backend_source = development_backend_root();
    if backend_source.exists() {
      let backend_target = writable_root.join("backend");
      fs::create_dir_all(&backend_target)
        .map_err(|err| format!("failed to create backend runtime dir: {err}"))?;
      copy_runtime_tree(&backend_source, &backend_target)?;
    }
  }
  fs::create_dir_all(writable_root.join("runtime-data"))
    .map_err(|err| format!("failed to create runtime data dir: {err}"))?;

  Ok(writable_root)
}

#[cfg(target_os = "windows")]
fn embedded_backend_port(runtime_root: &Path) -> u16 {
  let config_path = runtime_root.join("backend.runtime.json");
  let Ok(contents) = fs::read_to_string(config_path) else {
    return 8765;
  };
  let Ok(payload) = serde_json::from_str::<serde_json::Value>(&contents) else {
    return 8765;
  };

  payload
    .get("port")
    .and_then(|value| value.as_u64())
    .and_then(|value| u16::try_from(value).ok())
    .unwrap_or(8765)
}

#[cfg(target_os = "windows")]
fn backend_is_running(port: u16) -> bool {
  let address = SocketAddr::from(([127, 0, 0, 1], port));
  TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok()
}

#[cfg(target_os = "windows")]
fn load_runtime_payload(config_path: &Path) -> Result<serde_json::Value, String> {
  let raw = fs::read_to_string(config_path)
    .map_err(|err| format!("failed to read runtime config {:?}: {err}", config_path))?;
  let payload = serde_json::from_str::<serde_json::Value>(&raw)
    .map_err(|err| format!("failed to parse runtime config {:?}: {err}", config_path))?;
  if !payload.is_object() {
    return Err(format!("runtime config {:?} must be a JSON object", config_path));
  }
  Ok(payload)
}

#[cfg(target_os = "windows")]
fn write_runtime_payload(config_path: &Path, payload: &serde_json::Value) -> Result<(), String> {
  let serialized = serde_json::to_string_pretty(payload)
    .map_err(|err| format!("failed to serialize runtime config {:?}: {err}", config_path))?;
  fs::write(config_path, format!("{serialized}\n"))
    .map_err(|err| format!("failed to write runtime config {:?}: {err}", config_path))
}

#[cfg(target_os = "windows")]
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmbeddedRuntimeConfigPayload {
  open_ai_api_key: String,
  embedded_backend_port: u16,
  enable_dev_auto_auth: bool,
}

#[cfg(target_os = "windows")]
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct EmbeddedRuntimeConfigSyncResult {
  backend_config_path: String,
  restart_required: bool,
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn sync_embedded_runtime_config(
  app: tauri::AppHandle,
  payload: EmbeddedRuntimeConfigPayload,
) -> Result<EmbeddedRuntimeConfigSyncResult, String> {
  let source_root = resolve_runtime_source(&app)?;
  let runtime_root = prepare_writable_runtime(&app, &source_root)?;
  let config_path = runtime_root.join("backend.runtime.json");
  let mut runtime_payload = load_runtime_payload(&config_path)?;
  let runtime_object = runtime_payload
    .as_object_mut()
    .ok_or_else(|| "runtime config payload is not mutable".to_string())?;

  let previous_port = runtime_object
    .get("port")
    .and_then(|value| value.as_u64())
    .and_then(|value| u16::try_from(value).ok())
    .unwrap_or(8765);

  runtime_object.insert(
    "openai_api_key".to_string(),
    serde_json::Value::String(payload.open_ai_api_key),
  );
  runtime_object.insert(
    "port".to_string(),
    serde_json::Value::Number(serde_json::Number::from(payload.embedded_backend_port)),
  );
  runtime_object.insert(
    "enable_dev_auth_routes".to_string(),
    serde_json::Value::Bool(payload.enable_dev_auto_auth),
  );

  write_runtime_payload(&config_path, &runtime_payload)?;

  Ok(EmbeddedRuntimeConfigSyncResult {
    backend_config_path: config_path.display().to_string(),
    restart_required: previous_port != payload.embedded_backend_port,
  })
}

#[cfg(target_os = "windows")]
fn spawn_embedded_backend<M: Manager<R>, R: Runtime>(manager: &M) -> Result<(), String> {
  let source_root = resolve_runtime_source(manager)?;
  let runtime_root = prepare_writable_runtime(manager, &source_root)?;
  let port = embedded_backend_port(&runtime_root);

  if backend_is_running(port) {
    return Ok(());
  }

  let python_exe = runtime_root.join(".venv").join("Scripts").join("python.exe");
  let launcher = runtime_root.join("backend_launcher.py");
  let backend_dir = runtime_root.join("backend");
  if !python_exe.exists() || !launcher.exists() || !backend_dir.is_dir() {
    return Err("embedded backend runtime is incomplete".to_string());
  }

  Command::new(python_exe)
    .arg(launcher)
    .current_dir(runtime_root)
    .spawn()
    .map_err(|err| format!("failed to launch embedded backend: {err}"))?;

  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();
  #[cfg(target_os = "windows")]
  let builder = builder
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .invoke_handler(tauri::generate_handler![sync_embedded_runtime_config]);

  builder.setup(|app| {
      #[cfg(target_os = "windows")]
      if let Err(err) = spawn_embedded_backend(app) {
        return Err(Box::new(std::io::Error::new(std::io::ErrorKind::Other, err)));
      }

      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
