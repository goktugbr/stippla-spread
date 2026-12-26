//! `indd` okuyucusunun tarayıcı içi arayüzü. Dışarıdan hiçbir işlev almaz; dosya ve ağ göremez.
use std::sync::Mutex;

static OUT: Mutex<Vec<u8>> = Mutex::new(Vec::new());

/// `len` baytlık yer ayırır; çağıran doldurup `convert`e verir.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    std::mem::ManuallyDrop::new(Vec::<u8>::with_capacity(len)).as_mut_ptr()
}

fn put(out: &mut Vec<u8>, b: &[u8]) {
    out.extend((b.len() as u32).to_le_bytes());
    out.extend(b);
}

/// Sonuç uzunluğu; hata olursa eksi uzunluk (içerik hata metnidir).
/// Düzen: IDML, uyarı metni, ardından her önizleme için "kimlik kimlik…" ve veri. Her parça u32 uzunlukla başlar.
///
/// # Safety
/// `input`, aynı `len` ile `alloc`tan gelmiş ve doldurulmuş olmalıdır.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn convert(input: *mut u8, len: usize) -> isize {
    let input = unsafe { Vec::from_raw_parts(input, len, len) };
    let mut out = Vec::new();
    let ok = match indd::convert(&input, "document.indd") {
        Ok(c) => {
            put(&mut out, &c.idml);
            put(&mut out, c.warnings.iter().map(|w| w.message()).collect::<Vec<_>>().join("\n").as_bytes());
            for p in &c.previews {
                put(&mut out, p.graphics.join(" ").as_bytes());
                put(&mut out, &p.data);
            }
            true
        }
        Err(e) => {
            out.extend(e.to_string().into_bytes());
            false
        }
    };
    let n = out.len() as isize;
    if let Ok(mut o) = OUT.lock() {
        *o = out;
    }
    if ok { n } else { -n.max(1) }
}

#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const u8 {
    OUT.lock().map_or(std::ptr::null(), |o| o.as_ptr())
}
