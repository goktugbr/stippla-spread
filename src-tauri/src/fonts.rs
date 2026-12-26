//! Bilgisayardaki yazı tiplerinin listesi. Dosyaların yalnızca başlık tabloları okunur.
use serde::Serialize;
use std::{collections::BTreeMap, fs, path::{Path, PathBuf}};
use ttf_parser::{name_id, Face, PlatformId, Tag};

#[derive(Serialize)]
pub struct Info {
    family: String,
    style: String,
    weight: u16,
    italic: bool,
    path: String,
    index: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    coords: Option<BTreeMap<String, f32>>,
    embed: bool,
}

pub fn dirs() -> Vec<PathBuf> {
    let mut v = Vec::new();
    if cfg!(windows) {
        if let Some(w) = std::env::var_os("SystemRoot") { v.push(PathBuf::from(w).join("Fonts")); }
        if let Some(l) = std::env::var_os("LOCALAPPDATA") { v.push(PathBuf::from(l).join(r"Microsoft\Windows\Fonts")); }
    } else {
        v.push("/usr/share/fonts".into());
    }
    v
}
fn is_font(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| ["ttf", "otf", "ttc", "otc"].contains(&e.to_ascii_lowercase().as_str()))
}
/// Yalnızca yazı tipi klasörlerindeki yazı tipi dosyaları okunabilir.
pub fn allowed(p: &Path) -> bool {
    let Ok(real) = fs::canonicalize(p) else { return false };
    is_font(&real) && dirs().iter().filter_map(|d| fs::canonicalize(d).ok()).any(|d| real.starts_with(d))
}

fn name(f: &Face, id: u16) -> Option<String> {
    let all = f.names();
    let pick = |english: bool| all.into_iter().filter(|n| n.name_id == id && n.is_unicode()).find(|n| !english || (n.platform_id == PlatformId::Windows && n.language_id == 0x409) || n.platform_id == PlatformId::Unicode).and_then(|n| n.to_string());
    pick(true).or_else(|| pick(false)).filter(|s| !s.trim().is_empty())
}
fn u16_at(d: &[u8], o: usize) -> Option<usize> { Some(u16::from_be_bytes(d.get(o..o + 2)?.try_into().ok()?) as usize) }
fn fixed_at(d: &[u8], o: usize) -> Option<f32> { Some(i32::from_be_bytes(d.get(o..o + 4)?.try_into().ok()?) as f32 / 65536.0) }
/// Değişken yazı tipindeki hazır stiller: (ad numarası, eksen değerleri).
fn instances(f: &Face) -> Option<Vec<(u16, BTreeMap<String, f32>)>> {
    let d = f.raw_face().table(Tag::from_bytes(b"fvar"))?;
    let (start, axes, axis_size, count, size) = (u16_at(d, 4)?, u16_at(d, 8)?, u16_at(d, 10)?, u16_at(d, 12)?, u16_at(d, 14)?);
    let tags: Vec<String> = (0..axes).filter_map(|i| Some(String::from_utf8_lossy(d.get(start + i * axis_size..start + i * axis_size + 4)?).into_owned())).collect();
    let base = start + axes * axis_size;
    Some((0..count).filter_map(|i| {
        let o = base + i * size;
        let coords = tags.iter().enumerate().map(|(k, t)| Some((t.clone(), fixed_at(d, o + 4 + k * 4)?))).collect::<Option<_>>()?;
        Some((u16_at(d, o)? as u16, coords))
    }).collect())
}

fn scan(path: &Path, out: &mut Vec<Info>) {
    let Ok(file) = fs::File::open(path) else { return };
    // Windows yazı tiplerini paylaşımlı açar; harita, büyük CJK dosyalarını belleğe almadan okur.
    let Ok(data) = (unsafe { memmap2::Mmap::map(&file) }) else { return };
    for index in 0..ttf_parser::fonts_in_collection(&data).unwrap_or(1).min(64) {
        let Ok(f) = Face::parse(&data, index) else { continue };
        if f.is_symbol_only() { continue }
        let Some(family) = name(&f, name_id::TYPOGRAPHIC_FAMILY).or_else(|| name(&f, name_id::FAMILY)) else { continue };
        let style = name(&f, name_id::TYPOGRAPHIC_SUBFAMILY).or_else(|| name(&f, name_id::SUBFAMILY)).unwrap_or_else(|| "Regular".into());
        let embed = !matches!(f.permissions(), Some(ttf_parser::Permissions::Restricted));
        let base = |style: String, weight: u16, italic: bool, coords| Info { family: family.clone(), style, weight, italic, path: path.to_string_lossy().into_owned(), index, coords, embed };
        let list = instances(&f).unwrap_or_default();
        if list.is_empty() { out.push(base(style, f.weight().to_number(), f.is_italic() || f.is_oblique(), None)); continue }
        for (id, coords) in list {
            let Some(n) = name(&f, id) else { continue };
            let weight = coords.get("wght").map_or(f.weight().to_number(), |w| *w as u16);
            let italic = f.is_italic() || n.contains("Italic");
            out.push(base(n, weight, italic, Some(coords)));
        }
    }
}
trait SymbolOnly { fn is_symbol_only(&self) -> bool; }
impl SymbolOnly for Face<'_> {
    /// Harf içermeyen dosyalar (ikon kümeleri de) listede kalır; yalnızca harf çizgisi olmayanlar elenir.
    fn is_symbol_only(&self) -> bool { self.number_of_glyphs() < 2 || (self.tables().glyf.is_none() && self.tables().cff.is_none() && self.raw_face().table(Tag::from_bytes(b"CFF2")).is_none()) }
}

pub fn list() -> Vec<Info> {
    let mut files = Vec::new();
    let mut todo = dirs();
    while let Some(d) = todo.pop() {
        for e in fs::read_dir(d).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() { todo.push(p) } else if is_font(&p) { files.push(p) }
        }
    }
    files.sort();
    let mut out = Vec::new();
    for p in &files { scan(p, &mut out); }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_bundled() {
        let mut v = Vec::new();
        for f in ["Inter_600SemiBold.ttf", "SourceSerif4_700Bold_Italic.ttf"] { super::scan(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/fonts").join(f), &mut v); }
        assert_eq!(v.len(), 2);
        assert_eq!((v[0].family.as_str(), v[0].style.as_str(), v[0].weight, v[0].italic), ("Inter", "SemiBold", 600, false));
        assert!(v[1].italic && v[1].weight == 700 && v[1].embed);
    }
}
