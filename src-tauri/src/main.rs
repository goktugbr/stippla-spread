// Stippla Spread. SPDX-License-Identifier: GPL-3.0-or-later
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod fonts;

use std::{collections::{HashMap, HashSet, VecDeque}, fs, io::Write, path::{Path, PathBuf}, sync::Mutex, time::Duration};
use serde::{Deserialize, Serialize};
use tauri::{ipc::{InvokeBody, Request, Response}, AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const READ: &[&str] = &["stpspread", "indd", "indt", "idml", "pdf", "png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "tif", "tiff", "psd", "psb", "ai", "txt", "md", "docx"];
const WRITE: &[&str] = &["stpspread", "pdf", "png", "jpg"];

/// İlk satır çatının kendi varsayılanı. Son özellik: Chromium perdeli pencereyi "örtülü" sayıp çizimi
/// durdurur; o zaman perde kalkınca pencere bir an boş görünür.
const BROWSER_ARGS: &str = concat!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection", ",CalculateNativeWinOcclusion");

struct App {
    /// Stippla Studio klasörü (theme.json burada); yoksa kendi başına çalışır.
    root: Option<PathBuf>,
    data: PathBuf,
    file: Mutex<Option<String>>,
    seen: Mutex<(Option<String>, Option<String>)>,
    test: bool,
    /// Açılışta istenen boyut. Gizli pencere başka ölçekli ekranda gösterilince Windows onu yeniden boyutlar.
    want: Mutex<Option<(u32, u32)>>,
    shown: Mutex<bool>,
}
#[derive(Serialize)]
struct Startup { theme: Option<String>, language: Option<String>, file: Option<String>, recovery: bool, version: String }
#[derive(Serialize, Deserialize)]
struct Place { x: i32, y: i32, w: u32, h: u32, max: bool }

fn ext_ok(p: &Path, list: &[&str]) -> bool {
    p.is_absolute() && p.extension().and_then(|e| e.to_str()).is_some_and(|e| list.contains(&e.to_ascii_lowercase().as_str()))
}
fn arg_file(args: impl IntoIterator<Item = String>) -> Option<String> {
    args.into_iter().skip(1).find(|a| ext_ok(Path::new(a), READ) && Path::new(a).is_file())
}
fn studio_root() -> Option<PathBuf> {
    std::env::current_exe().ok()?.ancestors().skip(1).take(6).find(|p| p.join("theme.json").is_file() || p.join("_toolchain").is_dir()).map(Path::to_path_buf)
}
fn field(root: &Option<PathBuf>, file: &str, key: &str, allowed: &[&str]) -> Option<String> {
    let s = fs::read_to_string(root.as_ref()?.join(file)).ok()?;
    let v: serde_json::Value = serde_json::from_str(s.trim_start_matches('\u{feff}')).ok()?;
    v.get(key)?.as_str().filter(|x| allowed.contains(x)).map(String::from)
}
fn studio(root: &Option<PathBuf>) -> (Option<String>, Option<String>) {
    (field(root, "theme.json", "mode", &["system", "light", "dark"]), field(root, "language.json", "language", &["en", "tr", "de"]))
}
/// Yarım dosya kalmasın: önce yanına yaz, sonra yerine koy.
fn put(path: &Path, data: &[u8]) -> Result<(), String> {
    let mut name = path.file_name().ok_or("path")?.to_os_string();
    name.push(".tmp");
    let tmp = path.with_file_name(name);
    let r = (|| { let mut f = fs::File::create(&tmp)?; f.write_all(data)?; f.sync_all()?; drop(f); fs::rename(&tmp, path) })();
    if r.is_err() { let _ = fs::remove_file(&tmp); }
    r.map_err(|e| e.to_string())
}
fn raw<'a>(r: &'a Request<'_>) -> Result<&'a [u8], String> {
    match r.body() { InvokeBody::Raw(b) => Ok(b), _ => Err("body".into()) }
}

#[tauri::command]
fn startup(app: State<App>) -> Startup {
    let (theme, language) = studio(&app.root);
    Startup { theme, language, file: app.file.lock().unwrap().take(), recovery: app.data.join("recovery.stpspread").is_file(), version: env!("CARGO_PKG_VERSION").into() }
}
#[tauri::command(async)]
fn read_file(path: String) -> Result<Response, String> {
    let p = Path::new(&path);
    if !ext_ok(p, READ) { return Err("type".into()); }
    fs::read(p).map(Response::new).map_err(|e| e.to_string())
}
/// Belgede yazan yol da gelebilir; ağ adresine bağlanmamak için yalnızca yerel sürücü.
fn local(p: &Path) -> bool { let s = p.to_string_lossy(); !s.starts_with("\\\\") && !s.starts_with("//") && ext_ok(p, READ) }
fn modified(p: &Path) -> Option<f64> { Some(fs::metadata(p).ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as f64) }
/// Yerleştirilen dosyaların değişme zamanı (ms); dosya yoksa boş.
#[tauri::command(async)]
fn stat_files(paths: Vec<String>) -> Vec<Option<f64>> { paths.iter().map(|p| { let p = Path::new(p); if local(p) { modified(p) } else { None } }).collect() }
/// Klasörde ve alt klasörlerinde ada göre arar: küçük harfli ad → yol. Üstteki klasör önce gelir.
#[tauri::command(async)]
fn find_files(dir: String, names: Vec<String>) -> HashMap<String, String> {
    let want: HashSet<String> = names.iter().map(|n| n.to_lowercase()).collect();
    let (mut out, mut todo, mut seen) = (HashMap::new(), VecDeque::from([(PathBuf::from(dir), 0)]), 0);
    while let Some((d, depth)) = todo.pop_front() {
        for e in fs::read_dir(d).into_iter().flatten().flatten() {
            seen += 1;
            if seen > 200_000 || out.len() == want.len() { return out; }
            let Ok(kind) = e.file_type() else { continue };
            if kind.is_dir() { if depth < 8 { todo.push_back((e.path(), depth + 1)); } continue; }
            let name = e.file_name().to_string_lossy().to_lowercase();
            if want.contains(&name) && ext_ok(&e.path(), READ) { out.entry(name).or_insert_with(|| e.path().to_string_lossy().into_owned()); }
        }
    }
    out
}
#[tauri::command(async)]
fn system_fonts() -> Vec<fonts::Info> { fonts::list() }
#[tauri::command(async)]
fn read_font(path: String) -> Result<Response, String> {
    let p = Path::new(&path);
    if !fonts::allowed(p) { return Err("font".into()); }
    fs::read(p).map(Response::new).map_err(|e| e.to_string())
}
#[tauri::command(async)]
fn write_file(request: Request<'_>) -> Result<(), String> {
    let h = request.headers().get("path").and_then(|v| v.to_str().ok()).ok_or("path")?;
    let p = PathBuf::from(percent_encoding::percent_decode_str(h).decode_utf8().map_err(|e| e.to_string())?.into_owned());
    if !ext_ok(&p, WRITE) { return Err("type".into()); }
    put(&p, raw(&request)?)
}
#[tauri::command(async)]
fn write_recovery(app: State<App>, request: Request<'_>) -> Result<(), String> { put(&app.data.join("recovery.stpspread"), raw(&request)?) }
#[tauri::command(async)]
fn read_recovery(app: State<App>) -> Result<Response, String> { fs::read(app.data.join("recovery.stpspread")).map(Response::new).map_err(|e| e.to_string()) }
#[tauri::command(async)]
fn clear_recovery(app: State<App>) { let _ = fs::remove_file(app.data.join("recovery.stpspread")); }

/// Pencereyi "açık ama görünmez" yapar. Gizli pencerede WebView2 çizim yapmaz; perdelenmiş pencerede
/// sayfa hazırlanır, perde kalkınca dolu görünür.
#[cfg(windows)]
fn cloak(w: &tauri::WebviewWindow, on: bool) {
    #[link(name = "dwmapi")]
    extern "system" { fn DwmSetWindowAttribute(hwnd: *mut std::ffi::c_void, attribute: u32, value: *const i32, size: u32) -> i32; }
    const DWMWA_CLOAK: u32 = 13;
    let value = i32::from(on);
    // SAFETY: değer çağrı boyunca yaşar; geçersiz bir pencere yalnızca hata kodu döndürür.
    if let Ok(h) = w.hwnd() { unsafe { DwmSetWindowAttribute(h.0, DWMWA_CLOAK, &value, 4) }; }
}
#[cfg(not(windows))]
fn cloak(_: &tauri::WebviewWindow, _: bool) {}

/// tokens.css içindeki --bg ile aynı.
fn background(dark: bool) -> tauri::window::Color { if dark { tauri::window::Color(28, 28, 30, 255) } else { tauri::window::Color(255, 255, 255, 255) } }
#[tauri::command(async)]
fn paint_window(w: tauri::WebviewWindow, dark: bool) { let _ = w.set_background_color(Some(background(dark))); }

/// Ölçek değişimi boyutu bozduysa perde arkasında düzeltir; pencerenin son iç boyutunu verir.
fn fit(w: &tauri::WebviewWindow) -> (u32, u32) {
    if let Some((x, y)) = w.state::<App>().want.lock().unwrap().take() {
        for _ in 0..10 {
            if w.is_maximized().unwrap_or(true) || w.inner_size().is_ok_and(|s| s.width.abs_diff(x) <= 2 && s.height.abs_diff(y) <= 2) { break; }
            let _ = w.set_size(tauri::PhysicalSize::new(x, y));
            std::thread::sleep(Duration::from_millis(30));
        }
    }
    w.inner_size().map_or((0, 0), |s| (s.width, s.height))
}
/// Arayüz boyutun oturmasını bekler, o boyutta çizer, sonra `shown` çağırır.
#[tauri::command(async)]
fn settle(w: tauri::WebviewWindow) -> (u32, u32) { fit(&w) }

/// Perdeyi bir kez kaldırır.
fn reveal(w: &tauri::WebviewWindow) {
    fit(w);
    // Kilit bitene kadar tutulur: arayüz ile yedek zamanlayıcı aynı anda gelirse ikincisi bekler.
    let st = w.state::<App>();
    let mut done = st.shown.lock().unwrap();
    if !*done { cloak(w, false); *done = true; }
}
/// Arayüz ilk çizimini bitirdi.
#[tauri::command(async)]
fn shown(w: tauri::WebviewWindow) { reveal(&w); }

/// İlk açılış: en soldaki ekranın ortası. Asıl ekran kullanıcıya kalır.
fn first_place(w: &tauri::WebviewWindow) -> Option<Place> {
    let m = w.available_monitors().ok()?.into_iter().min_by_key(|m| m.position().x)?;
    let (a, k) = (m.work_area(), m.scale_factor());
    let fit = |want: f64, have: u32| ((want * k) as u32).min(have.saturating_sub((48.0 * k) as u32));
    let (width, height) = (fit(1440.0, a.size.width), fit(900.0, a.size.height));
    Some(Place { x: a.position.x + (a.size.width - width) as i32 / 2, y: a.position.y + (a.size.height - height) as i32 / 2, w: width, h: height, max: false })
}

fn open_window(app: &AppHandle) -> tauri::Result<()> {
    let st = app.state::<App>();
    let dark = studio(&st.root).0.as_deref() == Some("dark");
    let w = WebviewWindowBuilder::new(app, "main", WebviewUrl::default()).title("Stippla Spread").decorations(false).visible(false)
        .inner_size(1440.0, 900.0).min_inner_size(960.0, 620.0).center().enable_clipboard_access().data_directory(st.data.join("WebView"))
        .background_color(background(dark)).additional_browser_args(BROWSER_ARGS).build()?;
    cloak(&w, true);
    // Deneme için konum: STIPPLA_WINDOW="x,y,genişlik,yükseklik" (kaydedilmez).
    let place = std::env::var("STIPPLA_WINDOW").ok().and_then(|s| {
        let n: Vec<i32> = s.split(',').filter_map(|v| v.trim().parse().ok()).collect();
        (n.len() == 4).then(|| Place { x: n[0], y: n[1], w: n[2] as u32, h: n[3] as u32, max: false })
    }).or_else(|| serde_json::from_slice(&fs::read(st.data.join("window.json")).ok()?).ok());
    let screens = w.available_monitors()?;
    let place = place.filter(|p| screens.iter().any(|m| {
        let (o, s) = (m.position(), m.size());
        p.x + (p.w as i32) / 2 >= o.x && p.x + (p.w as i32) / 2 < o.x + s.width as i32 && p.y >= o.y - 20 && p.y < o.y + s.height as i32 - 60
    })).or_else(|| first_place(&w));
    if let Some(p) = place {
        w.set_position(tauri::PhysicalPosition::new(p.x, p.y))?;
        w.set_size(tauri::PhysicalSize::new(p.w, p.h))?;
        if p.max { w.maximize()?; } else { *st.want.lock().unwrap() = Some((p.w, p.h)); }
    }
    w.show()?;
    // Arayüz hiç haber veremezse pencere yine de görünsün.
    std::thread::spawn(move || { std::thread::sleep(Duration::from_secs(4)); reveal(&w); });
    Ok(())
}
fn save_place(w: &tauri::Window) {
    let st = w.state::<App>();
    // Açılıştaki geçici yer kaydedilmesin.
    if st.test || !st.shown.try_lock().is_ok_and(|s| *s) || w.is_minimized().unwrap_or(true) { return; }
    let max = w.is_maximized().unwrap_or(false);
    let file = st.data.join("window.json");
    if let (Ok(p), Ok(s)) = (w.outer_position(), w.inner_size()) {
        let mut n = Place { x: p.x, y: p.y, w: s.width, h: s.height, max };
        if max {
            // Büyütülmüşken eski boyutu koru; ekran bilgisi için konum yeterli.
            if let Some(o) = fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Place>(&b).ok()) { n.w = o.w; n.h = o.h; } else { n.w = 1360; n.h = 860; }
            n.x += 40; n.y += 40;
        }
        if let Ok(b) = serde_json::to_vec(&n) { let _ = put(&file, &b); }
    }
}

fn main() {
    let test = std::env::var_os("STIPPLA_WINDOW").is_some();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if let Some(w) = app.get_webview_window("main") { let _ = w.unminimize(); let _ = w.set_focus(); }
            if let Some(f) = arg_file(args) { let _ = app.emit("open-file", f); }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![startup, settle, shown, paint_window, read_file, stat_files, find_files, system_fonts, read_font, write_file, write_recovery, read_recovery, clear_recovery])
        .setup(move |app| {
            let root = studio_root();
            let mut data = match &root { Some(r) => r.join("Apps").join("Spread-data"), None => app.path().app_local_data_dir()? };
            if test { data = data.join("test"); }
            fs::create_dir_all(&data)?;
            let seen = Mutex::new(studio(&root));
            app.manage(App { root, data, file: Mutex::new(arg_file(std::env::args())), seen, test, want: Mutex::new(None), shown: Mutex::new(false) });
            open_window(app.handle())?;
            Ok(())
        })
        .on_window_event(|w, e| match e {
            WindowEvent::CloseRequested { .. } => save_place(w),
            // Studio'da tema ya da dil değiştiyse, pencereye dönünce uygula.
            WindowEvent::Focused(true) => {
                let st = w.state::<App>();
                let now = studio(&st.root);
                let mut old = st.seen.lock().unwrap();
                if *old != now { *old = now; let _ = w.emit("studio-settings", ()); }
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("Stippla Spread");
}
