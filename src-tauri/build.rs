fn main() {
    // 화면(웹)이 부를 수 있는 명령. 누가 부를 수 있는지는 capabilities/ 에 적는다
    let app = tauri_build::AppManifest::new().commands(&["quick_get", "quick_set", "quick_hide", "quick_main"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app)).expect("앱을 준비하지 못했어요")
}
