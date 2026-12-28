#[cfg(desktop)]
mod quick;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut context = tauri::generate_context!();
    let builder = tauri::Builder::default();
    // Google 로그인을 마치면 브라우저가 앱을 한 번 더 켠다. 새 창 대신 이미 켜진 창으로 주소를 넘긴다. (맨 먼저 등록해야 한다)
    #[cfg(desktop)]
    let builder = {
        context.config_mut().app.windows[0].create = !quick::quiet();
        builder
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| quick::open_main(app, None)))
            .plugin(tauri_plugin_global_shortcut::Builder::new().build())
            .plugin(tauri_plugin_autostart::Builder::new().arg(quick::QUIET).build())
            .invoke_handler(tauri::generate_handler![quick::quick_get, quick::quick_set, quick::quick_hide, quick::quick_main])
            .on_window_event(quick::on_window)
            .setup(|app| {
                quick::start(app.handle());
                Ok(())
            })
    };
    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        // 내보내기: 고른 자리에만 파일을 쓴다
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .build(context)
        .expect("Notepia 를 켜지 못했어요")
        .run(|_app, _event| {
            #[cfg(desktop)]
            quick::on_run(_app, _event);
        });
}
