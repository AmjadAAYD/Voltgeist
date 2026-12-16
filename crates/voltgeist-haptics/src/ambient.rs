use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct AmbientRgbSample {
    pub left_r: u8,
    pub left_g: u8,
    pub left_b: u8,
    pub right_r: u8,
    pub right_g: u8,
    pub right_b: u8,
    pub hex_left: [u8; 3],
    pub hex_right: [u8; 3],
    pub live_capture: bool,
}

#[derive(Debug, Clone, Copy)]
struct SmoothAmbientState {
    left: [f32; 3],
    right: [f32; 3],
    initialized: bool,
}

static SMOOTH_AMBIENT: OnceLock<Mutex<SmoothAmbientState>> = OnceLock::new();

fn smooth_ambient_pair(left: [u8; 3], right: [u8; 3]) -> ([u8; 3], [u8; 3]) {
    let lock = SMOOTH_AMBIENT.get_or_init(|| {
        Mutex::new(SmoothAmbientState {
            left: [61.0, 139.0, 255.0],
            right: [56.0, 189.0, 248.0],
            initialized: false,
        })
    });
    let Ok(mut st) = lock.lock() else {
        return (left, right);
    };
    if !st.initialized {
        st.left = [f32::from(left[0]), f32::from(left[1]), f32::from(left[2])];
        st.right = [f32::from(right[0]), f32::from(right[1]), f32::from(right[2])];
        st.initialized = true;
        return (left, right);
    }
    // Smooth EMA matching ScreenAmbientSampler (0.28 new / 0.72 previous) for crisp, flicker-free transitions.
    const ALPHA: f32 = 0.28;
    for i in 0..3 {
        st.left[i] = st.left[i] * (1.0 - ALPHA) + f32::from(left[i]) * ALPHA;
        st.right[i] = st.right[i] * (1.0 - ALPHA) + f32::from(right[i]) * ALPHA;
    }
    (
        [
            st.left[0].round().clamp(0.0, 255.0) as u8,
            st.left[1].round().clamp(0.0, 255.0) as u8,
            st.left[2].round().clamp(0.0, 255.0) as u8,
        ],
        [
            st.right[0].round().clamp(0.0, 255.0) as u8,
            st.right[1].round().clamp(0.0, 255.0) as u8,
            st.right[2].round().clamp(0.0, 255.0) as u8,
        ],
    )
}

fn boost_vibrance(rgb: [f32; 3]) -> [u8; 3] {
    let r = rgb[0].clamp(0.0, 255.0);
    let g = rgb[1].clamp(0.0, 255.0);
    let b = rgb[2].clamp(0.0, 255.0);
    let max_c = r.max(g).max(b);
    let min_c = r.min(g).min(b);
    if max_c < 1.0 {
        return [0, 0, 0];
    }
    let avg = (r + g + b) / 3.0;
    let sat = (max_c - min_c) / max_c;
    // Gently enhance chroma on colorful frames while preserving clean whites/greys.
    let boost = if sat > 0.10 { 1.24 } else { 1.0 };
    let mut nr = (avg + (r - avg) * boost).clamp(0.0, 255.0);
    let mut ng = (avg + (g - avg) * boost).clamp(0.0, 255.0);
    let mut nb = (avg + (b - avg) * boost).clamp(0.0, 255.0);
    // Lift overly dim dominant hues slightly so LED diffusers remain vivid.
    let peak = nr.max(ng).max(nb);
    if peak > 14.0 && peak < 155.0 && sat > 0.18 {
        let lift = (155.0 / peak).min(1.65);
        nr = (nr * lift).min(255.0);
        ng = (ng * lift).min(255.0);
        nb = (nb * lift).min(255.0);
    }
    [nr.round() as u8, ng.round() as u8, nb.round() as u8]
}

/// Computes saturation-weighted dominant left and right colors from a 32-bit BGRA grid,
/// rejecting dark letterbox/UI-chrome bars (matching x20ctl ScreenAmbientSampler).
pub fn analyze_bgra_grid_ambient(bgra: &[u8], width: usize, height: usize) -> Option<([u8; 3], [u8; 3])> {
    if width < 2 || height < 1 || bgra.len() < width * height * 4 {
        return None;
    }
    let half_w = width / 2;
    let mut l_sum = [0.0f64; 3];
    let mut l_weight = 0.0f64;
    let mut l_raw = [0.0f64; 3];
    let mut l_cnt = 0.0f64;

    let mut r_sum = [0.0f64; 3];
    let mut r_weight = 0.0f64;
    let mut r_raw = [0.0f64; 3];
    let mut r_cnt = 0.0f64;

    for y in 0..height {
        for x in 0..width {
            let idx = (y * width + x) * 4;
            let b = f64::from(bgra[idx]);
            let g = f64::from(bgra[idx + 1]);
            let r = f64::from(bgra[idx + 2]);
            let max_c = r.max(g).max(b);
            let min_c = r.min(g).min(b);
            let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

            let is_left = x < half_w;
            if is_left {
                l_raw[0] += r;
                l_raw[1] += g;
                l_raw[2] += b;
                l_cnt += 1.0;
            } else {
                r_raw[0] += r;
                r_raw[1] += g;
                r_raw[2] += b;
                r_cnt += 1.0;
            }

            // Skip dark letterbox bars and near-black window chrome.
            if max_c < 18.0 || luma < 14.0 {
                continue;
            }
            let sat = (max_c - min_c) / max_c;
            let w = 0.08 + sat * sat * 4.5;
            if is_left {
                l_sum[0] += r * w;
                l_sum[1] += g * w;
                l_sum[2] += b * w;
                l_weight += w;
            } else {
                r_sum[0] += r * w;
                r_sum[1] += g * w;
                r_sum[2] += b * w;
                r_weight += w;
            }
        }
    }

    let left = if l_weight > 0.01 {
        [
            (l_sum[0] / l_weight).round().clamp(0.0, 255.0) as u8,
            (l_sum[1] / l_weight).round().clamp(0.0, 255.0) as u8,
            (l_sum[2] / l_weight).round().clamp(0.0, 255.0) as u8,
        ]
    } else if l_cnt > 0.0 {
        [
            (l_raw[0] / l_cnt).round() as u8,
            (l_raw[1] / l_cnt).round() as u8,
            (l_raw[2] / l_cnt).round() as u8,
        ]
    } else {
        return None;
    };

    let right = if r_weight > 0.01 {
        [
            (r_sum[0] / r_weight).round().clamp(0.0, 255.0) as u8,
            (r_sum[1] / r_weight).round().clamp(0.0, 255.0) as u8,
            (r_sum[2] / r_weight).round().clamp(0.0, 255.0) as u8,
        ]
    } else if r_cnt > 0.0 {
        [
            (r_raw[0] / r_cnt).round() as u8,
            (r_raw[1] / r_cnt).round() as u8,
            (r_raw[2] / r_cnt).round() as u8,
        ]
    } else {
        return None;
    };

    Some((left, right))
}

/// Parses a binary P6 PPM image buffer and computes saturation-weighted left and right colors.
pub fn parse_ppm_edge_rgb(bytes: &[u8]) -> Option<AmbientRgbSample> {
    if bytes.len() < 12 || &bytes[0..2] != b"P6" {
        return None;
    }
    let mut pos = 2usize;
    let mut nums = [0usize; 3];
    let mut count = 0usize;
    while count < 3 && pos < bytes.len() {
        while pos < bytes.len() && bytes[pos].is_ascii_whitespace() {
            pos += 1;
        }
        if pos < bytes.len() && bytes[pos] == b'#' {
            while pos < bytes.len() && bytes[pos] != b'\n' {
                pos += 1;
            }
            continue;
        }
        let start = pos;
        while pos < bytes.len() && bytes[pos].is_ascii_digit() {
            pos += 1;
        }
        if pos == start {
            return None;
        }
        nums[count] = std::str::from_utf8(&bytes[start..pos]).ok()?.parse().ok()?;
        count += 1;
    }
    if count != 3 || pos >= bytes.len() || !bytes[pos].is_ascii_whitespace() {
        return None;
    }
    pos += 1;
    let (w, h, max_val) = (nums[0], nums[1], nums[2]);
    if w == 0 || h == 0 || max_val != 255 || w > 8192 || h > 8192 {
        return None;
    }
    let pixel_bytes = w.checked_mul(h)?.checked_mul(3)?;
    let pixels = bytes.get(pos..pos + pixel_bytes)?;

    let mut bgra = Vec::with_capacity(w * h * 4);
    for px in pixels.chunks_exact(3) {
        bgra.push(px[2]);
        bgra.push(px[1]);
        bgra.push(px[0]);
        bgra.push(255);
    }
    let (left, right) = analyze_bgra_grid_ambient(&bgra, w, h)?;
    Some(AmbientRgbSample {
        left_r: left[0],
        left_g: left[1],
        left_b: left[2],
        right_r: right[0],
        right_g: right[1],
        right_b: right[2],
        hex_left: left,
        hex_right: right,
        live_capture: true,
    })
}

/// Samples dominant left and right screen colors via a single HALFTONE StretchBlt into a 32x18 DIB.
#[cfg(target_os = "windows")]
pub fn sample_screen_ambient_rgb() -> AmbientRgbSample {
    use core::ffi::c_void;

    const SAMPLE_W: i32 = 32;
    const SAMPLE_H: i32 = 18;
    const DESKTOPVERTRES: i32 = 117;
    const DESKTOPHORZRES: i32 = 118;
    const HALFTONE: i32 = 4;
    const SRCCOPY: u32 = 0x00CC_0020;
    const DIB_RGB_COLORS: u32 = 0;

    #[repr(C)]
    struct BitmapInfoHeader {
        bi_size: u32,
        bi_width: i32,
        bi_height: i32,
        bi_planes: u16,
        bi_bit_count: u16,
        bi_compression: u32,
        bi_size_image: u32,
        bi_x_pels_per_meter: i32,
        bi_y_pels_per_meter: i32,
        bi_clr_used: u32,
        bi_clr_important: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetDC(hwnd: *mut c_void) -> *mut c_void;
        fn ReleaseDC(hwnd: *mut c_void, hdc: *mut c_void) -> i32;
        fn GetSystemMetrics(index: i32) -> i32;
    }
    #[link(name = "gdi32")]
    extern "system" {
        fn GetDeviceCaps(hdc: *mut c_void, index: i32) -> i32;
        fn CreateCompatibleDC(hdc: *mut c_void) -> *mut c_void;
        fn DeleteDC(hdc: *mut c_void) -> i32;
        fn CreateDIBSection(
            hdc: *mut c_void,
            pbmi: *const BitmapInfoHeader,
            usage: u32,
            ppv_bits: *mut *mut c_void,
            h_section: *mut c_void,
            offset: u32,
        ) -> *mut c_void;
        fn SelectObject(hdc: *mut c_void, h: *mut c_void) -> *mut c_void;
        fn DeleteObject(h: *mut c_void) -> i32;
        fn SetStretchBltMode(hdc: *mut c_void, mode: i32) -> i32;
        fn SetBrushOrgEx(hdc: *mut c_void, x: i32, y: i32, lppt: *mut c_void) -> i32;
        fn StretchBlt(
            hdc_dest: *mut c_void,
            x_dest: i32,
            y_dest: i32,
            w_dest: i32,
            h_dest: i32,
            hdc_src: *mut c_void,
            x_src: i32,
            y_src: i32,
            w_src: i32,
            h_src: i32,
            rop: u32,
        ) -> i32;
    }

    unsafe {
        let screen_dc = GetDC(core::ptr::null_mut());
        if screen_dc.is_null() {
            return fallback_sample();
        }
        let phys_w = GetDeviceCaps(screen_dc, DESKTOPHORZRES);
        let phys_h = GetDeviceCaps(screen_dc, DESKTOPVERTRES);
        let src_w = if phys_w >= 64 {
            phys_w
        } else {
            GetSystemMetrics(0).max(64)
        };
        let src_h = if phys_h >= 64 {
            phys_h
        } else {
            GetSystemMetrics(1).max(64)
        };

        let mem_dc = CreateCompatibleDC(screen_dc);
        if mem_dc.is_null() {
            ReleaseDC(core::ptr::null_mut(), screen_dc);
            return fallback_sample();
        }

        let bmi = BitmapInfoHeader {
            bi_size: core::mem::size_of::<BitmapInfoHeader>() as u32,
            bi_width: SAMPLE_W,
            bi_height: -SAMPLE_H, // top-down DIB
            bi_planes: 1,
            bi_bit_count: 32,
            bi_compression: 0, // BI_RGB
            bi_size_image: 0,
            bi_x_pels_per_meter: 0,
            bi_y_pels_per_meter: 0,
            bi_clr_used: 0,
            bi_clr_important: 0,
        };

        let mut bits_ptr: *mut c_void = core::ptr::null_mut();
        let dib = CreateDIBSection(
            mem_dc,
            &bmi,
            DIB_RGB_COLORS,
            &mut bits_ptr,
            core::ptr::null_mut(),
            0,
        );
        if dib.is_null() || bits_ptr.is_null() {
            DeleteDC(mem_dc);
            ReleaseDC(core::ptr::null_mut(), screen_dc);
            return fallback_sample();
        }

        let prev_obj = SelectObject(mem_dc, dib);
        SetStretchBltMode(mem_dc, HALFTONE);
        SetBrushOrgEx(mem_dc, 0, 0, core::ptr::null_mut());
        let ok = StretchBlt(
            mem_dc,
            0,
            0,
            SAMPLE_W,
            SAMPLE_H,
            screen_dc,
            0,
            0,
            src_w,
            src_h,
            SRCCOPY,
        );

        let result = if ok != 0 {
            let byte_len = (SAMPLE_W as usize) * (SAMPLE_H as usize) * 4;
            let slice = core::slice::from_raw_parts(bits_ptr as *const u8, byte_len);
            analyze_bgra_grid_ambient(slice, SAMPLE_W as usize, SAMPLE_H as usize)
        } else {
            None
        };

        SelectObject(mem_dc, prev_obj);
        DeleteObject(dib);
        DeleteDC(mem_dc);
        ReleaseDC(core::ptr::null_mut(), screen_dc);

        let Some((raw_left, raw_right)) = result else {
            return fallback_sample();
        };
        let vivid_left = boost_vibrance([
            f32::from(raw_left[0]),
            f32::from(raw_left[1]),
            f32::from(raw_left[2]),
        ]);
        let vivid_right = boost_vibrance([
            f32::from(raw_right[0]),
            f32::from(raw_right[1]),
            f32::from(raw_right[2]),
        ]);
        let (left, right) = smooth_ambient_pair(vivid_left, vivid_right);
        AmbientRgbSample {
            left_r: left[0],
            left_g: left[1],
            left_b: left[2],
            right_r: right[0],
            right_g: right[1],
            right_b: right[2],
            hex_left: left,
            hex_right: right,
            live_capture: true,
        }
    }
}

#[cfg(target_os = "linux")]
pub fn sample_screen_ambient_rgb() -> AmbientRgbSample {
    let has_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
    let has_x11 = std::env::var_os("DISPLAY").is_some();

    // Wayland: fast lightweight grim PPM output to stdout
    if has_wayland {
        if let Ok(out) = std::process::Command::new("grim")
            .args(["-s", "0.05", "-t", "ppm", "-"])
            .output()
        {
            if out.status.success() {
                if let Some(sample) = parse_ppm_edge_rgb(&out.stdout) {
                    return sample;
                }
            }
        }
    }

    // X11: ImageMagick `import` scaled directly to 64x36 P6 PPM in memory
    if has_x11 {
        if let Ok(out) = std::process::Command::new("import")
            .args(["-window", "root", "-resize", "64x36!", "ppm:-"])
            .output()
        {
            if out.status.success() {
                if let Some(sample) = parse_ppm_edge_rgb(&out.stdout) {
                    return sample;
                }
            }
        }
    }

    fallback_sample()
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
pub fn sample_screen_ambient_rgb() -> AmbientRgbSample {
    fallback_sample()
}

fn fallback_sample() -> AmbientRgbSample {
    AmbientRgbSample {
        left_r: 61,
        left_g: 139,
        left_b: 255,
        right_r: 56,
        right_g: 189,
        right_b: 248,
        hex_left: [61, 139, 255],
        hex_right: [56, 189, 248],
        live_capture: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_p6_ppm_left_and_right_monitor_edges() {
        let mut ppm = Vec::from(&b"P6\n# voltgeist test\n20 10\n255\n"[..]);
        for _y in 0..10 {
            for x in 0..20 {
                if x < 10 {
                    ppm.extend_from_slice(&[240, 40, 20]);
                } else {
                    ppm.extend_from_slice(&[20, 120, 250]);
                }
            }
        }
        let sample = parse_ppm_edge_rgb(&ppm).expect("valid PPM");
        assert!(sample.live_capture);
        assert_eq!(sample.hex_left, [240, 40, 20]);
        assert_eq!(sample.hex_right, [20, 120, 250]);
        assert!(parse_ppm_edge_rgb(b"P3\n1 1\n255\n0 0 0").is_none());
        assert!(parse_ppm_edge_rgb(b"P6\n20 10\n255\nshort").is_none());
    }

    #[test]
    fn ambient_grid_ignores_dark_letterbox_and_weights_saturated_color() {
        let (w, h) = (32usize, 18usize);
        let mut bgra = vec![0u8; w * h * 4];
        for y in 0..h {
            for x in 0..w {
                let idx = (y * w + x) * 4;
                // 75% dark black/charcoal UI chrome, 25% vivid neon magenta left / cyan right
                if y >= 6 && y <= 10 {
                    if x < 16 {
                        bgra[idx] = 200; // B
                        bgra[idx + 1] = 20; // G
                        bgra[idx + 2] = 240; // R
                    } else {
                        bgra[idx] = 250; // B
                        bgra[idx + 1] = 210; // G
                        bgra[idx + 2] = 15; // R
                    }
                } else {
                    bgra[idx] = 10;
                    bgra[idx + 1] = 10;
                    bgra[idx + 2] = 10;
                }
                bgra[idx + 3] = 255;
            }
        }
        let (left, right) = analyze_bgra_grid_ambient(&bgra, w, h).expect("valid BGRA grid");
        assert!(left[0] > 200 && left[2] > 160, "left should capture vivid magenta, got {left:?}");
        assert!(right[1] > 180 && right[2] > 200, "right should capture vivid cyan, got {right:?}");
    }
}
