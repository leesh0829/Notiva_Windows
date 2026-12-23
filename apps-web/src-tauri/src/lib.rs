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
fn bundled_runtime_root<M: Manager<R>, R: Runtime>(manager: &M) -> Result<PathBuf, String> {
  manager
    .path()
    .resource_dir()
    .map(|path| path.join(EMBEDDED_RUNTIME_DIR))
    .map_err(|err| format!("failed to resolve bundled runtime: {err}"))
}

#[cfg(target_os = "windows")]
fn resolve_runtime_source<M: Manager<R>, R: Runtime>(manager: &M) -> Result<PathBuf, String> {
  if cfg!(debug_assertions) { return Err("Development mode uses its separately launched backend; managed updating requires the installed app".into()); }
  let bundled_root = bundled_runtime_root(manager)?;
  if bundled_root.join("backend_launcher.py").exists() {
    return Ok(bundled_root);
  }

  Err("embedded runtime resources were not found".to_string())
}

#[cfg(target_os = "windows")]
fn stable_root<M: Manager<R>, R: Runtime>(manager: &M) -> Result<PathBuf, String> {
  Ok(manager.path().app_local_data_dir().map_err(|e| e.to_string())?.join(EMBEDDED_RUNTIME_DIR))
}

#[cfg(target_os = "windows")]
fn copy_runtime_tree(source: &Path, target: &Path) -> Result<(), String> {
  for entry in fs::read_dir(source).map_err(|e| e.to_string())? {
    let entry = entry.map_err(|e| e.to_string())?;
    let name = entry.file_name();
    let text = name.to_string_lossy();
    if matches!(text.as_ref(), "runtime-data" | "__pycache__" | "backend.runtime.json" | ".env" )
      || text.starts_with(".env.") || text.ends_with(".db") || text.ends_with(".sqlite") || text.ends_with(".pyc") { continue; }
    let metadata = fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?;
    use std::os::windows::fs::MetadataExt;
    if metadata.file_attributes() & 0x400 != 0 { return Err("Runtime reparse entries are unsupported".into()); }
    let destination = target.join(name);
    if metadata.is_dir() {
      fs::create_dir_all(&destination).map_err(|e| e.to_string())?;
      copy_runtime_tree(&entry.path(), &destination)?;
    } else if metadata.is_file() {
      fs::copy(entry.path(), destination).map_err(|e| e.to_string())?;
    } else { return Err("Unsupported runtime entry".into()); }
  }
  Ok(())
}

#[cfg(target_os = "windows")]
fn prepare_writable_runtime<M: Manager<R>, R: Runtime>(manager: &M, source: &Path) -> Result<PathBuf, String> {
  stage_runtime(&stable_root(manager)?, source, env!("CARGO_PKG_VERSION"))
}

#[cfg(target_os = "windows")]
fn stage_runtime(stable: &Path, source: &Path, version: &str) -> Result<PathBuf, String> {
  fs::create_dir_all(&stable).map_err(|e| e.to_string())?;
  let config = stable.join("backend.runtime.json");
  if !config.exists() {
    if stable.join("runtime-data").exists() { return Err("Existing data needs its original backend.runtime.json; restore the configuration before starting".into()); }
    let defaults = fs::read(source.join("backend.runtime.json")).map_err(|e| e.to_string())?;
    use std::io::Write;
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&config).map_err(|e| e.to_string())?;
    file.write_all(&defaults).map_err(|e| e.to_string())?;
  }
  let versions = stable.join("versions");
  fs::create_dir_all(&versions).map_err(|e| e.to_string())?;
  let target = versions.join(version);
  if fs::read_to_string(target.join(".complete")).ok().as_deref() == Some(version)
    && ["backend_launcher.py", "backend/app/main.py", ".venv/Scripts/python.exe"].iter().all(|p| target.join(p).is_file()) { return Ok(target); }
  if target.exists() { return Err("Incomplete runtime version exists; preserve it and reinstall a new app version".into()); }
  let stage = versions.join(format!(".stage-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?.as_nanos()));
  fs::create_dir(&stage).map_err(|e| e.to_string())?;
  copy_runtime_tree(source, &stage)?;
  for required in ["backend_launcher.py", "backend/app/main.py", ".venv/Scripts/python.exe"] {
    if !stage.join(required).is_file() { return Err(format!("Incomplete bundled runtime: {required}")); }
  }
  fs::write(stage.join(".complete"), version).map_err(|e| e.to_string())?;
  fs::rename(&stage, &target).map_err(|e| e.to_string())?;
  Ok(target)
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
  let owner = app.state::<Owner>();
  let state = owner.lock().map_err(|e| e.to_string())?;
  if state.reserved || state.recovering { return Err("업데이트 준비 중에는 설정을 변경할 수 없습니다.".into()); }
  let runtime_root = stable_root(&app)?;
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
#[derive(Default)]
struct BackendOwner {
  child: Option<std::process::Child>,
  runtime: PathBuf,
  config: PathBuf,
  ready: PathBuf,
  installed: bool,
  external: bool,
  reserved: bool,
  recovering: bool,
  recovery_started: bool,
  error: String,
}
#[cfg(target_os = "windows")]
type Owner = std::sync::Arc<std::sync::Mutex<BackendOwner>>;

#[cfg(target_os = "windows")]
impl BackendOwner {
  fn start(&mut self) -> Result<(), String> {
    if self.child.is_some() { return Err("Backend still draining; wait before retrying".into()); }
    let port = embedded_backend_port(self.config.parent().ok_or("Missing stable config directory")?);
    if backend_is_running(port) { self.external = true; return Err("An external backend is using the port. Close it normally and reopen Notiva".into()); }
    let _ = fs::remove_file(&self.ready);
    use std::os::windows::process::CommandExt;
    let child = Command::new(self.runtime.join(".venv/Scripts/python.exe"))
      .creation_flags(0x08000000)
      .arg(self.runtime.join("backend_launcher.py"))
      .env("RUNTIME_CONFIG_PATH", &self.config).env("NOTIVA_MANAGED_READY", &self.ready)
      .current_dir(self.config.parent().ok_or("Missing config directory")?)
      .stdin(std::process::Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    self.child = Some(child); self.external = false;
    Ok(())
  }
  fn begin_preparation(&mut self) -> Result<(), String> {
      if !self.installed || self.external { return Err("설치된 Notiva의 관리 백엔드에서만 업데이트할 수 있습니다. 외부 백엔드를 정상 종료하고 설치 앱을 열어 주세요.".into()); }
      if self.reserved || self.recovering { return Err("백엔드 종료 또는 복구 중입니다. 잠시 기다려 주세요.".into()); }
      if !self.ready.is_file() || self.child.is_none() { return Err("백엔드가 준비되지 않았습니다. 앱을 다시 열어 주세요.".into()); }
      self.reserved = true;
      if let Some(child) = self.child.as_mut() { child.stdin.take(); }
    Ok(())
  }
  fn poll_preparation(&mut self, deadline: std::time::Instant) -> Result<bool, String> {
        if let Some(status) = self.observe_exit()? {
          if status.success() { return Ok(true); }
          self.reserved = false; self.recovering = true; self.recovery_started = false;
          return Err("백엔드가 정상 종료되지 않아 설치를 중단했습니다. 복구 중입니다.".into());
        }
        if std::time::Instant::now() >= deadline {
          self.reserved = false; self.recovering = true; self.recovery_started = false;
          return Err("진행 중인 작업이 종료되기를 기다리고 있습니다. 설치하지 않았으며 작업 완료 후 백엔드를 복구합니다.".into());
        }
    Ok(false)
  }
  fn request_recovery(&mut self) -> Result<String, String> {
    if !self.reserved && !self.recovering { return Ok("기존 백엔드를 계속 사용합니다.".into()); }
    self.reserved = false;
    if !self.recovering { self.recovering = true; self.recovery_started = false; }
    // The supervisor consumes exit status, including failed replacement startup.
    Ok("작업 종료 후 백엔드를 복구합니다. 준비될 때까지 잠시 기다려 주세요. 설치 화면을 취소한 뒤 앱이 닫혔다면 다시 실행해 주세요.".into())
  }
  fn recover_tick(&mut self) {
    if !self.recovering { return; }
    match self.observe_exit() {
      Err(e) => { self.error = e; return; }
      Ok(Some(_)) if self.recovery_started => { self.error = "Backend recovery failed; reopen the app after work finishes".into(); self.recovering = false; return; }
      _ => {}
    }
    if self.child.is_none() {
      match self.start() {
        Err(e) => { self.error = e; self.recovering = false; }
        Ok(()) => { self.error.clear(); self.recovery_started = true; }
      }
    } else if self.recovery_started && self.ready.is_file() { self.recovering = false; }
  }
  fn observe_exit(&mut self) -> Result<Option<std::process::ExitStatus>, String> {
    let status = match self.child.as_mut() { Some(c) => c.try_wait().map_err(|e| e.to_string())?, None => None };
    if status.is_some() { self.child.take(); let _ = fs::remove_file(&self.ready); }
    Ok(status)
  }
}

#[cfg(target_os = "windows")]
fn prepare_owned_backend(owner: &Owner, timeout: Duration) -> Result<(), String> {
  owner.lock().map_err(|e| e.to_string())?.begin_preparation()?;
  let deadline = std::time::Instant::now() + timeout;
  loop {
    if owner.lock().map_err(|e| e.to_string())?.poll_preparation(deadline)? { return Ok(()); }
    std::thread::sleep(Duration::from_millis(100));
  }
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn prepare_embedded_runtime_update(app: tauri::AppHandle) -> Result<(), String> {
  let owner = app.state::<Owner>().inner().clone();
  tauri::async_runtime::spawn_blocking(move || {
    prepare_owned_backend(&owner, Duration::from_secs(30))
  }).await.map_err(|e| e.to_string())?
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn recover_embedded_runtime_update(app: tauri::AppHandle) -> Result<String, String> {
  let owner = app.state::<Owner>();
  let mut state = owner.lock().map_err(|e| e.to_string())?;
  state.request_recovery()
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn embedded_runtime_status(app: tauri::AppHandle) -> Result<String, String> {
  let owner = app.state::<Owner>();
  let mut state = owner.lock().map_err(|e| e.to_string())?;
  if !state.error.is_empty() { return Err(state.error.clone()); }
  if state.external { return Ok("external".into()); }
  if state.recovering { return Ok("recovering".into()); }
  if state.reserved { return Ok("prepared".into()); }
  if state.observe_exit()?.is_some() { return Err("Backend exited; reopen the app".into()); }
  Ok(if state.ready.is_file() { "ready" } else { "starting" }.into())
}

#[cfg(target_os = "windows")]
fn spawn_embedded_backend(app: &tauri::AppHandle) -> Result<(), String> {
  let owner: Owner = Default::default();
  app.manage(owner.clone());
  if cfg!(debug_assertions) { owner.lock().unwrap().external = true; return Ok(()); }
  let source = resolve_runtime_source(app)?;
  let runtime = prepare_writable_runtime(app, &source)?;
  let config = stable_root(app)?.join("backend.runtime.json");
  let exe = std::env::current_exe().map_err(|e| e.to_string())?;
  // NSIS installs its uninstaller beside the application. An unpackaged release is not an install destination.
  let installed = exe.parent().map(|p| p.join("uninstall.exe").is_file() && p.join("embedded-runtime/backend_launcher.py").is_file()).unwrap_or(false);
  let ready = stable_root(app)?.join(format!(".backend-ready-{}", std::process::id()));
  {
    let mut state = owner.lock().unwrap();
    state.runtime = runtime; state.config = config; state.ready = ready; state.installed = installed;
    if let Err(e) = state.start() { state.error = e; }
  }
  std::thread::spawn(move || loop {
    std::thread::sleep(Duration::from_millis(250));
    let Ok(mut state) = owner.lock() else { break; };
    state.recover_tick();
  });
  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();
  #[cfg(target_os = "windows")]
  let builder = builder
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .invoke_handler(tauri::generate_handler![sync_embedded_runtime_config, prepare_embedded_runtime_update, recover_embedded_runtime_update, embedded_runtime_status]);
  let application = builder.setup(|app| {
      #[cfg(target_os = "windows")]
      if let Err(err) = spawn_embedded_backend(app.handle()) {
        return Err(Box::new(std::io::Error::new(std::io::ErrorKind::Other, err)));
      }
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      Ok(())
    }).build(tauri::generate_context!()).expect("error while building tauri application");
  application.run(|app, event| {
    #[cfg(target_os = "windows")]
    if matches!(event, tauri::RunEvent::Exit) {
      if let Some(owner) = app.try_state::<Owner>() {
        if let Ok(mut state) = owner.lock() {
          state.recovering = false;
          if let Some(child) = state.child.as_mut() { child.stdin.take(); }
        }
      }
    }
  });
}

#[cfg(all(test, target_os = "windows"))]
mod lifecycle_tests {
  use super::*;
  fn temporary(name: &str) -> PathBuf {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    loop {
      let sequence = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
      let path = std::env::temp_dir().join(format!("notiva-{name}-{}-{sequence}", std::process::id()));
      match fs::create_dir(&path) {
        Ok(()) => { eprintln!("fixture directory: {}", path.display()); return path; }
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
        Err(error) => panic!("Cannot create isolated fixture directory: {error}"),
      }
    }
  }
  fn wait_fixture_exit(child: &mut std::process::Child, timeout: Duration, phase: &str) -> Result<std::process::ExitStatus, String> {
    let deadline = std::time::Instant::now() + timeout;
    loop {
      if let Some(status) = child.try_wait().map_err(|e| e.to_string())? { return Ok(status); }
      if std::time::Instant::now() >= deadline { break; }
      std::thread::sleep(Duration::from_millis(25));
    }
    let failure = format!("Fixture-owned PID {} timed out during {phase}; stdin_open={}", child.id(), child.stdin.is_some());
    eprintln!("{failure}");
    // Test-only emergency cleanup of this exact synthetic child; never a production shutdown path.
    child.kill().map_err(|e| format!("{failure}; owned cleanup failed: {e}"))?;
    let cleanup_deadline = std::time::Instant::now() + Duration::from_secs(5);
    while std::time::Instant::now() < cleanup_deadline {
      if child.try_wait().map_err(|e| e.to_string())?.is_some() { return Err(failure); }
      std::thread::sleep(Duration::from_millis(25));
    }
    Err(format!("{failure}; exact owned process did not exit after cleanup"))
  }
  #[test]
  fn version_staging_keeps_data_and_reuses_complete_versions() {
    let root = temporary("stage"); let source = root.join("source"); let stable = root.join("stable");
    for file in ["backend_launcher.py", "backend/app/main.py", ".venv/Scripts/python.exe", "backend.runtime.json", ".env", "runtime-data/app.db"] {
      let path = source.join(file); fs::create_dir_all(path.parent().unwrap()).unwrap(); fs::write(path, "default").unwrap();
    }
    fs::create_dir_all(stable.join("runtime-data")).unwrap();
    fs::write(stable.join("backend.runtime.json"), "user-config").unwrap();
    fs::write(stable.join("runtime-data/app.db"), "user-db").unwrap();
    let first = stage_runtime(&stable, &source, "1.0.0").unwrap();
    assert!(!first.join("runtime-data").exists()); assert!(!first.join(".env").exists()); assert!(!first.join("backend.runtime.json").exists());
    fs::write(source.join("backend_launcher.py"), "changed").unwrap();
    assert_eq!(stage_runtime(&stable, &source, "1.0.0").unwrap(), first);
    assert_eq!(fs::read_to_string(first.join("backend_launcher.py")).unwrap(), "default");
    stage_runtime(&stable, &source, "1.0.1").unwrap();
    assert_eq!(fs::read_to_string(stable.join("backend.runtime.json")).unwrap(), "user-config");
    assert_eq!(fs::read_to_string(stable.join("runtime-data/app.db")).unwrap(), "user-db");
    fs::create_dir(stable.join("versions/2.0.0")).unwrap();
    assert!(stage_runtime(&stable, &source, "2.0.0").is_err());
    fs::remove_dir_all(root).unwrap();
  }
  #[test]
  fn native_owner_keeps_external_listener_and_reaps_only_owned_backend() {
    let root = temporary("owner");
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let config = root.join("backend.runtime.json");
    fs::write(&config, serde_json::json!({"port":port,"task_always_eager":true,"database_url":"sqlite:///./runtime-data/app.db","local_storage_dir":"./runtime-data/storage"}).to_string()).unwrap();
    let runtime = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../.build/windows-runtime").canonicalize().unwrap();
    let mut owner = BackendOwner { runtime, config, ready: root.join("ready"), installed: true, ..Default::default() };
    assert!(owner.start().is_err()); assert!(owner.external); assert!(owner.child.is_none());
    assert_eq!(listener.local_addr().unwrap().port(), port); drop(listener);
    owner.start().unwrap();
    let deadline = std::time::Instant::now() + Duration::from_secs(30);
    while !owner.ready.is_file() {
      if let Some(status) = owner.observe_exit().unwrap() { panic!("Native backend exited before readiness: {status}"); }
      if std::time::Instant::now() >= deadline {
        owner.child.as_mut().unwrap().stdin.take();
        wait_fixture_exit(owner.child.as_mut().unwrap(), Duration::from_secs(15), "owner close").unwrap();
        panic!("Native backend did not become ready");
      }
      std::thread::sleep(Duration::from_millis(50));
    }
    assert!(owner.start().is_err()); // Never duplicate an existing owned child.
    let old_pid = owner.child.as_ref().unwrap().id();
    owner.child.as_mut().unwrap().stdin.take();
    owner.recovering = true;
    owner.recover_tick();
    assert!(owner.recovering); // Old readiness cannot mark a draining child as recovered.
    let deadline = std::time::Instant::now() + Duration::from_secs(30);
    while owner.recovering {
      owner.recover_tick();
      if std::time::Instant::now() >= deadline {
        if let Some(child) = owner.child.as_mut() { child.stdin.take(); wait_fixture_exit(child, Duration::from_secs(15), "owner recovery cleanup").unwrap(); }
        panic!("Native recovery did not complete: {}", owner.error);
      }
      std::thread::sleep(Duration::from_millis(50));
    }
    assert!(owner.error.is_empty());
    assert_ne!(owner.child.as_ref().unwrap().id(), old_pid);
    owner.child.as_mut().unwrap().stdin.take();
    assert!(wait_fixture_exit(owner.child.as_mut().unwrap(), Duration::from_secs(15), "owner close").unwrap().success());
    assert!(owner.observe_exit().unwrap().is_some()); assert!(owner.child.is_none());
    assert!(root.join("runtime-data/app.db").is_file());
    fs::remove_dir_all(root).unwrap();
  }
  struct PreparationFixture { root: PathBuf, gate: PathBuf, owner: Owner }
  impl PreparationFixture {
    fn new(exit_code: i32) -> Self {
      let root = temporary("preparation");
      let gate = root.join("drain-complete"); let ready = root.join("ready");
      let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
      let port = listener.local_addr().unwrap().port(); drop(listener);
      let config = root.join("backend.runtime.json");
      fs::write(&config, serde_json::json!({"port":port,"task_always_eager":true,"database_url":"sqlite:///./runtime-data/app.db","local_storage_dir":"./runtime-data/storage"}).to_string()).unwrap();
      let runtime = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../.build/windows-runtime").canonicalize().unwrap();
      let script = "import os,sys,time; from pathlib import Path; Path(sys.argv[1]).write_text(str(os.getpid())); sys.stdin.buffer.read(); exec('while not Path(sys.argv[2]).exists(): time.sleep(.01)'); sys.exit(int(sys.argv[3]))";
      let child = Command::new(runtime.join(".venv/Scripts/python.exe")).arg("-c").arg(script)
        .arg(&ready).arg(&gate).arg(exit_code.to_string()).stdin(std::process::Stdio::piped()).spawn().unwrap();
      let owner: Owner = std::sync::Arc::new(std::sync::Mutex::new(BackendOwner { child: Some(child), runtime, config, ready: ready.clone(), installed: true, ..Default::default() }));
      let fixture = Self { root, gate, owner };
      let deadline = std::time::Instant::now() + Duration::from_secs(20);
      while !ready.exists() {
        assert!(std::time::Instant::now() < deadline, "synthetic owned child readiness timeout");
        std::thread::sleep(Duration::from_millis(10));
      }
      fixture
    }
    fn finish_drain(&self) { fs::write(&self.gate, "finished").unwrap(); }
    fn recover_until_complete(&self) {
      let deadline = std::time::Instant::now() + Duration::from_secs(30);
      loop {
        let mut state = self.owner.lock().unwrap();
        state.recover_tick();
        if !state.recovering { return; }
        assert!(std::time::Instant::now() < deadline, "recovery timeout: {}", state.error);
        drop(state); std::thread::sleep(Duration::from_millis(25));
      }
    }
  }
  impl Drop for PreparationFixture {
    fn drop(&mut self) {
      let mut failures = Vec::new();
      if let Err(error) = fs::write(&self.gate, "finished") { failures.push(format!("Cannot release fixture gate {}: {error}", self.gate.display())); }
      {
        let mut state = self.owner.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        state.recovering = false;
        if let Some(child) = state.child.as_mut() {
          child.stdin.take();
          if let Err(error) = wait_fixture_exit(child, Duration::from_secs(15), "fixture drop") { failures.push(error); }
        }
        state.child.take(); // Release the exact exited process handle before deleting its cwd.
      }
      if let Err(error) = fs::remove_dir_all(&self.root) { failures.push(format!("Cannot remove fixture {}: {error}", self.root.display())); }
      if !failures.is_empty() {
        let message = failures.join("; "); eprintln!("{message}");
        if !std::thread::panicking() { panic!("{message}"); }
      }
    }
  }
  #[test]
  fn production_preparation_timeout_retains_child_until_confirmed_exit_then_recovers_once() {
    let fixture = PreparationFixture::new(0);
    let old_pid = fixture.owner.lock().unwrap().child.as_ref().unwrap().id();
    assert!(prepare_owned_backend(&fixture.owner, Duration::from_millis(1)).is_err());
    {
      let mut state = fixture.owner.lock().unwrap();
      assert!(!state.reserved); assert!(state.recovering); assert!(!state.recovery_started);
      for _ in 0..3 {
        state.request_recovery().unwrap(); state.recover_tick();
        assert_eq!(state.child.as_ref().unwrap().id(), old_pid);
        assert!(state.recovering); assert!(!state.recovery_started);
        assert!(state.start().is_err());
      }
    }
    assert!(prepare_owned_backend(&fixture.owner, Duration::ZERO).is_err());
    fixture.finish_drain(); fixture.recover_until_complete();
    let mut state = fixture.owner.lock().unwrap();
    assert!(state.error.is_empty()); assert!(!state.reserved);
    let replacement = state.child.as_ref().unwrap().id(); assert_ne!(replacement, old_pid);
    for _ in 0..3 { state.request_recovery().unwrap(); state.recover_tick(); }
    assert_eq!(state.child.as_ref().unwrap().id(), replacement); assert!(!state.recovering);
  }
  #[test]
  fn production_preparation_success_keeps_reservation_until_idempotent_recovery() {
    let fixture = PreparationFixture::new(0); fixture.finish_drain();
    prepare_owned_backend(&fixture.owner, Duration::from_secs(10)).unwrap();
    {
      let mut state = fixture.owner.lock().unwrap();
      assert!(state.reserved); assert!(state.child.is_none()); assert!(!state.recovering);
      assert!(state.begin_preparation().is_err());
      state.request_recovery().unwrap(); state.request_recovery().unwrap();
      assert!(!state.reserved); assert!(state.recovering);
    }
    fixture.recover_until_complete();
    assert!(fixture.owner.lock().unwrap().error.is_empty());
  }
  #[test]
  fn production_preparation_refuses_development_external_busy_and_unready_without_closing_pipe() {
    let fixture = PreparationFixture::new(0);
    for refusal in ["development", "external", "reserved", "recovering", "unready"] {
      {
        let mut state = fixture.owner.lock().unwrap();
        state.installed = refusal != "development"; state.external = refusal == "external";
        state.reserved = refusal == "reserved"; state.recovering = refusal == "recovering";
        if refusal == "unready" { fs::remove_file(&state.ready).unwrap(); }
      }
      assert!(prepare_owned_backend(&fixture.owner, Duration::ZERO).is_err(), "{refusal}");
      let state = fixture.owner.lock().unwrap();
      assert!(state.child.as_ref().unwrap().stdin.is_some());
    }
  }
  #[test]
  fn production_preparation_rejects_unsuccessful_exit_and_failed_replacement_readiness() {
    let fixture = PreparationFixture::new(7); fixture.finish_drain();
    eprintln!("failure fixture {}: prepare old exit7", fixture.root.display());
    assert!(prepare_owned_backend(&fixture.owner, Duration::from_secs(10)).is_err());
    {
      let mut state = fixture.owner.lock().unwrap();
      assert!(state.child.is_none()); assert!(!state.reserved); assert!(state.recovering);
      // The actual launcher refuses non-eager managed jobs before publishing readiness.
      let mut config = load_runtime_payload(&state.config).unwrap();
      config["task_always_eager"] = serde_json::Value::Bool(false);
      write_runtime_payload(&state.config, &config).unwrap();
      eprintln!("failure fixture {}: non-eager config readback={}", fixture.root.display(), load_runtime_payload(&state.config).unwrap()["task_always_eager"]);
      state.recover_tick(); assert!(state.recovery_started); assert!(state.child.is_some());
      eprintln!("failure fixture {}: replacement PID {}", fixture.root.display(), state.child.as_ref().unwrap().id());
      assert!(!wait_fixture_exit(state.child.as_mut().unwrap(), Duration::from_secs(15), "non-eager replacement must refuse startup").unwrap().success());
      // Repeated recovery must not swallow the failed replacement's exit status.
      state.request_recovery().unwrap(); state.request_recovery().unwrap();
      state.recover_tick();
      assert!(!state.recovering); assert!(state.child.is_none()); assert!(!state.error.is_empty());
      state.recover_tick(); assert!(state.child.is_none());
    }
  }
  #[test]
  fn missing_config_never_selects_a_new_database() {
    let root = temporary("legacy"); fs::create_dir(root.join("runtime-data")).unwrap();
    assert!(stage_runtime(&root, &root, "1.0.0").is_err());
    assert!(!root.join("backend.runtime.json").exists()); fs::remove_dir_all(root).unwrap();
  }
}
