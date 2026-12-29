// 빠른 메모(PC): 어느 앱을 쓰고 있든 단축키를 누르면 작은 메모 창이 뜬다. 창 안의 화면은 웹의 ?quick(src/quick.js).
// 단축키는 앱이 켜져 있어야 받을 수 있어서, 켜 두면 큰 창을 닫아도 앱이 트레이(맥은 메뉴 막대)에 남는다.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    sync::{
        atomic::{AtomicBool, AtomicI32, Ordering},
        mpsc, Mutex,
    },
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    utils::config::WindowConfig,
    AppHandle, Emitter, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

// 컴퓨터를 켤 때 같이 켜진 경우. 큰 창 없이 트레이에만 뜬다
pub const QUIET: &str = "--quiet";
const FILE: &str = "quick.json";

// 앱 설정 폴더에 남는다. 화면이 뜨기 전에 알아야 해서 웹이 아니라 여기에 둔다
#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
struct Prefs {
    on: bool,
    keys: String,  // 등록할 단축키(Alt+Shift+KeyN)
    label: String, // 화면에 보일 단축키(Alt+Shift+N)
    words: [String; 3], // 트레이 메뉴의 글: 빠른 메모, 열기, 끝내기. 화면이 쓰는 언어로 준다
}
impl Default for Prefs {
    fn default() -> Self {
        // Ctrl+Alt 는 유럽 자판에서 글자를 치는 AltGr 과 같아서 윈도우에서는 쓰지 않는다
        let (keys, label) = if cfg!(target_os = "macos") { ("Control+Alt+KeyN", "⌃⌥N") } else { ("Alt+Shift+KeyN", "Alt+Shift+N") };
        Prefs { on: true, keys: keys.into(), label: label.into(), words: ["Quick note", "Open Notepia", "Quit"].map(String::from) }
    }
}
struct Quick {
    prefs: Mutex<Prefs>,
    live: AtomicBool, // 단축키를 받고 있다. 다른 앱이 먼저 쓰고 있으면 거짓
    from: AtomicI32,  // 작은 창을 띄울 때 쓰던 앱(맥). 0 이면 돌아갈 곳이 없다
}

#[derive(Serialize)]
pub struct Info {
    on: bool,
    keys: String,
    label: String,
    live: bool,
    boot: bool,
}
#[derive(Deserialize)]
pub struct Change {
    on: Option<bool>,
    keys: Option<String>,
    label: Option<String>,
    boot: Option<bool>,
    words: Option<[String; 3]>,
}

fn prefs(app: &AppHandle) -> Prefs {
    app.state::<Quick>().prefs.lock().unwrap().clone()
}
fn save(app: &AppHandle, p: &Prefs) {
    *app.state::<Quick>().prefs.lock().unwrap() = p.clone();
    if let (Ok(dir), Ok(text)) = (app.path().app_config_dir(), serde_json::to_vec(p)) {
        let _ = fs::create_dir_all(&dir).and_then(|_| fs::write(dir.join(FILE), text));
    }
}
fn info(app: &AppHandle) -> Info {
    let p = prefs(app);
    Info { on: p.on, keys: p.keys, label: p.label, live: app.state::<Quick>().live.load(Ordering::Relaxed), boot: app.autolaunch().is_enabled().unwrap_or(false) }
}

// ---------- 창 ----------
fn main_config(app: &AppHandle) -> WindowConfig {
    app.config().app.windows[0].clone()
}
fn page(app: &AppHandle) -> Option<Url> {
    match main_config(app).url {
        WebviewUrl::External(u) => Some(u),
        _ => None,
    }
}
fn front(w: &WebviewWindow) {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
}
// 큰 창을 앞으로. 닫혀 있으면 새로 연다. note 는 열 메모(#/n/번호)
pub fn open_main(app: &AppHandle, note: Option<String>) {
    if let Some(w) = app.get_webview_window("main") {
        if let Some(n) = note {
            let _ = w.emit_to("main", "quick-goto", n);
        }
        return front(&w);
    }
    let (app, mut conf) = (app.clone(), main_config(app));
    if let (WebviewUrl::External(u), Some(n)) = (&mut conf.url, note) {
        u.set_fragment(Some(n.trim_start_matches('#')));
    }
    // 윈도우에서는 이벤트를 받는 자리에서 바로 창을 만들면 멈춘다
    std::thread::spawn(move || {
        if let Ok(w) = WebviewWindowBuilder::from_config(&app, &conf).and_then(|b| b.build()) {
            front(&w);
        }
    });
}
// 윈도우는 창을 숨기면 쓰던 앱으로 돌아가지만, 맥은 우리 앱의 큰 창이 앞으로 나온다. 띄울 때 쓰던 앱을 적어 두었다가 돌려준다
#[cfg(target_os = "macos")]
fn leave_from(app: &AppHandle) {
    let front = objc2_app_kit::NSWorkspace::sharedWorkspace().frontmostApplication().map_or(0, |a| a.processIdentifier());
    let from = &app.state::<Quick>().from;
    if front != std::process::id() as i32 {
        from.store(front, Ordering::Relaxed);
    } else if !app.get_webview_window("quick").is_some_and(|w| w.is_visible().unwrap_or(false)) {
        from.store(0, Ordering::Relaxed);
    }
}
#[cfg(target_os = "macos")]
fn go_back(app: &AppHandle) {
    use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
    let pid = app.state::<Quick>().from.swap(0, Ordering::Relaxed);
    let here = objc2_app_kit::NSWorkspace::sharedWorkspace().frontmostApplication().is_some_and(|a| a.processIdentifier() == std::process::id() as i32);
    if pid == 0 || !here {
        return; // 그 사이 다른 앱으로 갔으면 그대로 둔다
    }
    if let Some(a) = NSRunningApplication::runningApplicationWithProcessIdentifier(pid) {
        a.activateWithOptions(NSApplicationActivationOptions::empty());
    }
}
#[cfg(not(target_os = "macos"))]
fn leave_from(_: &AppHandle) {}
#[cfg(not(target_os = "macos"))]
fn go_back(_: &AppHandle) {}
fn show(app: &AppHandle) {
    leave_from(app);
    if let Some(w) = app.get_webview_window("quick") {
        return front(&w);
    }
    let Some(mut url) = page(app) else { return };
    url.set_query(Some("quick"));
    let app = app.clone();
    std::thread::spawn(move || {
        let made = WebviewWindowBuilder::new(&app, "quick", WebviewUrl::External(url))
            .title("Notepia")
            .inner_size(400.0, 420.0)
            .min_inner_size(300.0, 220.0)
            .always_on_top(true)
            .skip_taskbar(true)
            .maximizable(false)
            .minimizable(false)
            .visible_on_all_workspaces(true)
            .center()
            .build();
        if let Ok(w) = made {
            front(&w);
        }
    });
}
fn hide(app: &AppHandle) {
    let Some(w) = app.get_webview_window("quick") else { return };
    go_back(app);
    let _ = w.hide();
    let _ = w.emit_to("quick", "quick-hidden", ());
}
// 윈도우의 is_focused 는 창을 막 만든 뒤에 틀리게 답해서, 맨 앞의 창을 직접 묻는다
#[cfg(windows)]
fn in_front(w: &WebviewWindow) -> bool {
    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> isize;
    }
    w.hwnd().is_ok_and(|h| h.0 as isize == unsafe { GetForegroundWindow() })
}
#[cfg(not(windows))]
fn in_front(w: &WebviewWindow) -> bool {
    w.is_focused().unwrap_or(false)
}
fn toggle(app: &AppHandle) {
    match app.get_webview_window("quick") {
        Some(w) if w.is_visible().unwrap_or(false) && in_front(&w) => hide(app),
        _ => show(app),
    }
}

// ---------- 단축키와 트레이 ----------
// 메인 스레드에서만 부른다. 단축키를 받게 되었으면 참
fn listen(app: &AppHandle, keys: &str) -> bool {
    let all = app.global_shortcut();
    let _ = all.unregister_all();
    let ok = !keys.is_empty() && all.on_shortcut(keys, |app, _, e| if e.state == ShortcutState::Pressed { toggle(app) }).is_ok();
    app.state::<Quick>().live.store(ok, Ordering::Relaxed);
    ok
}
fn tray(app: &AppHandle, p: &Prefs) -> tauri::Result<()> {
    if !p.on {
        app.remove_tray_by_id("tray");
        return Ok(());
    }
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let menu = Menu::with_items(app, &[&item("quick", &p.words[0])?, &item("open", &p.words[1])?, &PredefinedMenuItem::separator(app)?, &item("quit", &p.words[2])?])?;
    if let Some(t) = app.tray_by_id("tray") {
        return t.set_menu(Some(menu));
    }
    let mut b = TrayIconBuilder::with_id("tray")
        .menu(&menu)
        .tooltip("Notepia")
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, e| match e.id().as_ref() {
            "quick" => show(app),
            "open" => open_main(app, None),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                if !cfg!(target_os = "macos") {
                    open_main(t.app_handle(), None);
                }
            }
        });
    if cfg!(target_os = "macos") {
        b = b.icon_templated(tauri::include_image!("icons/tray.png"));
    } else if let Some(i) = app.default_window_icon() {
        b = b.icon(i.clone());
    }
    b.build(app).map(|_| ())
}

pub fn start(app: &AppHandle) {
    let old = app.path().app_config_dir().ok().and_then(|d| fs::read(d.join(FILE)).ok());
    let p: Prefs = old.and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    app.manage(Quick { prefs: Mutex::new(p.clone()), live: AtomicBool::new(false), from: AtomicI32::new(0) });
    listen(app, if p.on { &p.keys } else { "" });
    let _ = tray(app, &p);
    if quiet() && !p.on {
        open_main(app, None); // 트레이가 없으면 창 없는 앱을 끌 길이 없다
    }
}
// 큰 창 없이 켤지
pub fn quiet() -> bool {
    std::env::args().any(|a| a == QUIET)
}
pub fn on_window(w: &Window, e: &WindowEvent) {
    if let (WindowEvent::CloseRequested { api, .. }, "quick") = (e, w.label()) {
        api.prevent_close();
        hide(w.app_handle());
    }
}
pub fn on_run(app: &AppHandle, e: RunEvent) {
    match e {
        // 마지막 창을 닫은 것. 트레이의 끝내기는 code 가 있다
        RunEvent::ExitRequested { code: None, api, .. } if prefs(app).on => api.prevent_exit(),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } if app.get_webview_window("main").is_none() => open_main(app, None),
        _ => {}
    }
}

// ---------- 화면이 부르는 명령 ----------
#[tauri::command]
pub async fn quick_get(app: AppHandle) -> Info {
    info(&app)
}
// 바꾸고 지금 상태를 돌려준다. 다른 앱이 쓰는 단축키면 전 것을 그대로 두고 오류
#[tauri::command]
pub async fn quick_set(app: AppHandle, change: Change) -> Result<Info, String> {
    if let Some(boot) = change.boot {
        let auto = app.autolaunch();
        (if boot { auto.enable() } else { auto.disable() }).map_err(|e| e.to_string())?;
    }
    let (tx, rx) = mpsc::channel();
    let a = app.clone();
    app.run_on_main_thread(move || {
        let (was, mut p) = (prefs(&a), prefs(&a));
        p.on = change.on.unwrap_or(p.on);
        p.words = change.words.unwrap_or(p.words);
        if let Some(k) = change.keys {
            p.label = change.label.unwrap_or_else(|| k.clone());
            p.keys = k;
        }
        if p.on != was.on || p.keys != was.keys || (p.on && !a.state::<Quick>().live.load(Ordering::Relaxed)) {
            let ok = listen(&a, if p.on { &p.keys } else { "" });
            if !ok && p.on && p.keys != was.keys {
                listen(&a, if was.on { &was.keys } else { "" });
                let _ = tx.send(false);
                return;
            }
        }
        save(&a, &p);
        let _ = tray(&a, &p);
        if !p.on {
            if let Some(w) = a.get_webview_window("quick") {
                let _ = w.destroy();
            }
        }
        let _ = tx.send(true);
    })
    .map_err(|e| e.to_string())?;
    match rx.recv() {
        Ok(true) => Ok(info(&app)),
        _ => Err("taken".into()),
    }
}
#[tauri::command]
pub async fn quick_hide(app: AppHandle) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || hide(&a));
}
// 작은 창을 닫고 큰 창으로. note 가 있으면 그 메모를 연다
#[tauri::command]
pub async fn quick_main(app: AppHandle, note: Option<String>) {
    let note = note.filter(|n| n.len() == 36 && n.chars().all(|c| c.is_ascii_hexdigit() || c == '-')).map(|n| format!("#/n/{n}"));
    let a = app.clone();
    let _ = app.run_on_main_thread(move || {
        a.state::<Quick>().from.store(0, Ordering::Relaxed); // 전에 쓰던 앱으로 돌아가지 않는다
        hide(&a);
        open_main(&a, note);
    });
}
