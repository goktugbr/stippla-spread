fn main() {
    // Simge değişince exe yeniden derlensin.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
