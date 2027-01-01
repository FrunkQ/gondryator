// A stand-in headset, for trying the app with none connected: just enough of an OpenXR runtime for native/ to talk to.
// It keeps a 120 Hz beat, sways the head, sends the eyes round, presses "next test" now and then, and saves one of the
// pictures it was given. Point XR_RUNTIME_JSON at mock/mock.json to use it. It is never installed or registered.
//   MOCK_HZ=120  MOCK_SIZE=2000  MOCK_SHOT=out.bmp  MOCK_SHOT_AT=<frame>  MOCK_PRESS=<seconds between presses>  MOCK_MENU=0-8,14-18  MOCK_NOGAZE=1  MOCK_STARE=0.29,-0.25 (left and up, from the head)  MOCK_STILL=1 (the head keeps still)  MOCK_BLINK=0.15 (seconds, every four)  MOCK_RISE=0.6 (metres the head comes up after three seconds)  MOCK_TREMBLE=1.5 (degrees)  MOCK_NOHEAD=1
#![allow(non_snake_case, clippy::missing_safety_doc)]
use openxr_sys as xr;
use openxr_sys::Handle;
use std::ffi::{c_char, c_void, CStr};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows::core::Interface;
use windows::Win32::Graphics::{Direct3D12::*, Dxgi::Common::*, Dxgi::*};
use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject};
type R = xr::Result;
const OK: R = R::SUCCESS;

struct S { dev: Option<ID3D12Device>, queue: Option<ID3D12CommandQueue>, images: Vec<ID3D12Resource>, next: u32, acquired: Option<u32>, last: u32, events: Vec<xr::SessionState>, start: Instant, frame: u64, begun: bool, waited: bool, spaces: Vec<char>, actions: Vec<String>, running: bool, layers: u64, bad: u64, pressed: i64, late: u64, menu: bool }
unsafe impl Send for S {}
static ST: Mutex<Option<S>> = Mutex::new(None);
fn with<T>(f: impl FnOnce(&mut S) -> T) -> T {
    let mut g = ST.lock().unwrap();
    f(g.get_or_insert_with(|| S { dev: None, queue: None, images: vec![], next: 0, acquired: None, last: 0, events: vec![], start: Instant::now(), frame: 0, begun: false, waited: false, spaces: vec![], actions: vec![], running: false, layers: 0, bad: 0, pressed: 0, late: 0, menu: false }))
}
fn env(k: &str, d: f64) -> f64 { std::env::var(k).ok().and_then(|v| v.parse().ok()).unwrap_or(d) }
/// Is a menu in front at this many seconds? (MOCK_MENU=0-8,14-18)
fn menu(t: f64) -> bool { std::env::var("MOCK_MENU").map_or(false, |v| v.split(',').any(|r| r.split_once('-').map_or(false, |(a, b)| t >= a.parse().unwrap_or(f64::MAX) && t < b.parse().unwrap_or(0.0)))) }
fn hz() -> f64 { env("MOCK_HZ", 120.0) }
fn put(dst: &mut [c_char], s: &str) { for (i, b) in s.bytes().chain([0]).enumerate() { dst[i] = b as c_char; } }
fn turn(yaw: f32, pitch: f32) -> xr::Quaternionf { let (a, b) = (yaw / 2.0, pitch / 2.0); xr::Quaternionf { x: b.sin() * a.cos(), y: a.sin() * b.cos(), z: -a.sin() * b.sin(), w: a.cos() * b.cos() } }
fn head(t: f64) -> (f32, f32) { if std::env::var("MOCK_STILL").is_ok() { return (0.5, 0.0); } (0.5 + 0.35 * (t * 0.5).sin() as f32, 0.12 * (t * 0.37).sin() as f32) } // (sat a little to the left of "ahead", so facing front has work to do)
/// How far the head has come up since the start (MOCK_RISE=0.6: put on and sat up after three seconds).
fn rise(t: f64) -> f32 { if t > 3.0 { env("MOCK_RISE", 0.0) as f32 } else { 0.0 } }
/// Eye trackers tremble (MOCK_TREMBLE=1.5: up to that many degrees either way).
fn tremble(t: f64) -> f32 { (((t * 7919.13).sin() * 43758.5453).fract() * env("MOCK_TREMBLE", 0.0)).to_radians() as f32 }
fn secs(t: xr::Time) -> f64 { t.as_nanos() as f64 / 1e9 }

unsafe extern "system" fn negotiate(_: *const xr::NegotiateLoaderInfo, r: *mut xr::NegotiateRuntimeRequest) -> R {
    (*r).runtime_interface_version = 1; (*r).runtime_api_version = xr::Version::new(1, 0, 34); (*r).get_instance_proc_addr = Some(gipa); OK
}
#[no_mangle]
pub unsafe extern "system" fn xrNegotiateLoaderRuntimeInterface(a: *const xr::NegotiateLoaderInfo, r: *mut xr::NegotiateRuntimeRequest) -> R { negotiate(a, r) }

unsafe extern "system" fn unsupported() -> R { R::ERROR_FUNCTION_UNSUPPORTED }
unsafe extern "system" fn fine() -> R { OK }
unsafe extern "system" fn gipa(_: xr::Instance, name: *const c_char, out: *mut Option<xr::pfn::VoidFunction>) -> R {
    macro_rules! table { ($n:expr, $($k:literal => $f:expr),* $(,)?) => { match $n { $($k => $f as *const c_void,)* _ => unsupported as *const c_void } } }
    let n = CStr::from_ptr(name).to_str().unwrap();
    let p = table!(n,
        "xrGetInstanceProcAddr" => gipa, "xrEnumerateInstanceExtensionProperties" => exts, "xrCreateInstance" => make_one_instance, "xrDestroyInstance" => fine,
        "xrGetInstanceProperties" => inst_props, "xrGetSystem" => system, "xrGetSystemProperties" => sys_props, "xrGetD3D12GraphicsRequirementsKHR" => needs,
        "xrCreateSession" => session, "xrDestroySession" => bye, "xrEnumerateSwapchainFormats" => formats, "xrCreateSwapchain" => chain, "xrDestroySwapchain" => fine, "xrEnumerateSwapchainImages" => images,
        "xrAcquireSwapchainImage" => acquire, "xrWaitSwapchainImage" => fine, "xrReleaseSwapchainImage" => release, "xrBeginSession" => begin, "xrEndSession" => end, "xrRequestExitSession" => leave,
        "xrCreateReferenceSpace" => ref_space, "xrCreateActionSpace" => act_space, "xrDestroySpace" => fine, "xrLocateSpace" => locate, "xrEnumerateViewConfigurationViews" => views, "xrWaitFrame" => wait_frame, "xrBeginFrame" => begin_frame,
        "xrLocateViews" => locate_views, "xrEndFrame" => end_frame, "xrPollEvent" => poll, "xrStringToPath" => path, "xrCreateActionSet" => action_set, "xrDestroyActionSet" => fine, "xrCreateAction" => action, "xrDestroyAction" => fine,
        "xrSuggestInteractionProfileBindings" => fine, "xrAttachSessionActionSets" => fine, "xrSyncActions" => fine, "xrGetActionStateBoolean" => get_bool, "xrGetActionStatePose" => get_pose, "xrResultToString" => unsupported,
        "xrEnumerateDisplayRefreshRatesFB" => rates, "xrGetDisplayRefreshRateFB" => rate, "xrRequestDisplayRefreshRateFB" => fine,
    );
    *out = Some(std::mem::transmute::<*const c_void, xr::pfn::VoidFunction>(p)); OK
}
unsafe extern "system" fn exts(_: *const c_char, cap: u32, n: *mut u32, out: *mut xr::ExtensionProperties) -> R {
    let l = ["XR_KHR_D3D12_enable", "XR_EXT_eye_gaze_interaction", "XR_FB_display_refresh_rate"];
    *n = 3; if cap >= 3 { for (i, e) in l.iter().enumerate() { put(&mut (*out.add(i)).extension_name, e); (*out.add(i)).extension_version = 1; } } OK
}
unsafe extern "system" fn make_one_instance(_: *const xr::InstanceCreateInfo, o: *mut xr::Instance) -> R {
    let mut d: Option<ID3D12Debug> = None; // (Windows' own checker of Direct3D use, where it is installed)
    if std::env::var("MOCK_CHECK").is_ok() && D3D12GetDebugInterface(&mut d).is_ok() { d.unwrap().EnableDebugLayer(); eprintln!("[mock] Direct3D checker on"); }
    *o = xr::Instance::from_raw(1); OK
}
unsafe extern "system" fn inst_props(_: xr::Instance, p: *mut xr::InstanceProperties) -> R { (*p).runtime_version = xr::Version::new(0, 1, 0); put(&mut (*p).runtime_name, "stand-in runtime"); OK }
unsafe extern "system" fn system(_: xr::Instance, _: *const xr::SystemGetInfo, o: *mut xr::SystemId) -> R { if std::env::var("MOCK_NOHEAD").is_ok() { return R::ERROR_FORM_FACTOR_UNAVAILABLE; } *o = xr::SystemId::from_raw(1); OK }
unsafe extern "system" fn sys_props(_: xr::Instance, _: xr::SystemId, p: *mut xr::SystemProperties) -> R {
    put(&mut (*p).system_name, "Stand-in headset");
    let g = (*p).next as *mut xr::SystemEyeGazeInteractionPropertiesEXT;
    if !g.is_null() { (*g).supports_eye_gaze_interaction = std::env::var("MOCK_NOGAZE").is_err().into(); } OK
}
unsafe extern "system" fn needs(_: xr::Instance, _: xr::SystemId, p: *mut xr::GraphicsRequirementsD3D12KHR) -> R {
    let f: IDXGIFactory1 = CreateDXGIFactory1().unwrap(); let mut best = (0, Default::default()); let mut i = 0;
    while let Ok(a) = f.EnumAdapters1(i) { i += 1; let d = a.GetDesc1().unwrap(); if d.DedicatedVideoMemory > best.0 { best = (d.DedicatedVideoMemory, d.AdapterLuid); } }
    (*p).adapter_luid = std::mem::transmute::<windows::Win32::Foundation::LUID, _>(best.1); (*p).min_feature_level = std::mem::transmute::<i32, _>(0xb000); OK
}
unsafe extern "system" fn session(_: xr::Instance, i: *const xr::SessionCreateInfo, o: *mut xr::Session) -> R {
    let b = &*((*i).next as *const xr::GraphicsBindingD3D12KHR);
    with(|s| { s.dev = ID3D12Device::from_raw_borrowed(&(b.device as *mut c_void)).cloned(); s.queue = ID3D12CommandQueue::from_raw_borrowed(&(b.queue as *mut c_void)).cloned(); s.events = vec![xr::SessionState::READY, xr::SessionState::IDLE]; });
    *o = xr::Session::from_raw(1); OK
}
unsafe extern "system" fn bye(_: xr::Session) -> R {
    with(|s| { eprintln!("[mock] {} frames, {} with a picture, {} wrong, {} beats missed", s.frame, s.layers, s.bad, s.late);
        if let Some(q) = s.dev.as_ref().and_then(|d| d.cast::<ID3D12InfoQueue>().ok()) { let n = q.GetNumStoredMessages(); eprintln!("[mock] the Direct3D checker had {n} things to say");
            for i in 0..n.min(12) { let mut len = 0usize; let _ = q.GetMessage(i, None, &mut len); let mut b = vec![0u64; len / 8 + 1]; let m = b.as_mut_ptr() as *mut D3D12_MESSAGE; if q.GetMessage(i, Some(m), &mut len).is_ok() { eprintln!("  {}", CStr::from_ptr((*m).pDescription as *const c_char).to_string_lossy()); } } } });
    OK
}
unsafe extern "system" fn formats(_: xr::Session, cap: u32, n: *mut u32, o: *mut i64) -> R { *n = 2; if cap >= 2 { *o = 29; *o.add(1) = 28; } OK }
unsafe extern "system" fn chain(_: xr::Session, i: *const xr::SwapchainCreateInfo, o: *mut xr::Swapchain) -> R {
    with(|s| { let d = D3D12_RESOURCE_DESC { Dimension: D3D12_RESOURCE_DIMENSION_TEXTURE2D, Width: (*i).width as u64, Height: (*i).height, DepthOrArraySize: 1, MipLevels: 1, Format: DXGI_FORMAT((*i).format as i32), SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Flags: D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET, ..Default::default() };
        for _ in 0..3 { let mut t: Option<ID3D12Resource> = None; s.dev.as_ref().unwrap().CreateCommittedResource(&D3D12_HEAP_PROPERTIES { Type: D3D12_HEAP_TYPE_DEFAULT, ..Default::default() }, D3D12_HEAP_FLAG_NONE, &d, D3D12_RESOURCE_STATE_RENDER_TARGET, None, &mut t).unwrap(); s.images.push(t.unwrap()); } });
    *o = xr::Swapchain::from_raw(1); OK
}
unsafe extern "system" fn images(_: xr::Swapchain, cap: u32, n: *mut u32, o: *mut xr::SwapchainImageBaseHeader) -> R { with(|s| { *n = 3; if cap >= 3 { for k in 0..3 { (*(o as *mut xr::SwapchainImageD3D12KHR).add(k)).texture = s.images[k].as_raw() as *mut _; } } }); OK }
unsafe extern "system" fn acquire(_: xr::Swapchain, _: *const c_void, i: *mut u32) -> R { with(|s| { if s.acquired.is_some() { return R::ERROR_CALL_ORDER_INVALID; } *i = s.next; s.acquired = Some(s.next); s.next = (s.next + 1) % 3; OK }) }
unsafe extern "system" fn release(_: xr::Swapchain, _: *const c_void) -> R { with(|s| match s.acquired.take() { Some(k) => { s.last = k; OK } None => R::ERROR_CALL_ORDER_INVALID }) }
unsafe extern "system" fn begin(_: xr::Session, _: *const c_void) -> R { with(|s| { s.running = true; s.start = Instant::now(); s.events = vec![xr::SessionState::FOCUSED, xr::SessionState::VISIBLE, xr::SessionState::SYNCHRONIZED]; }); OK }
unsafe extern "system" fn end(_: xr::Session) -> R { with(|s| { s.running = false; s.events = vec![xr::SessionState::EXITING, xr::SessionState::IDLE]; }); OK }
unsafe extern "system" fn leave(_: xr::Session) -> R { with(|s| s.events = vec![xr::SessionState::STOPPING]); OK }
fn space(kind: char) -> xr::Space { with(|s| { s.spaces.push(kind); xr::Space::from_raw(s.spaces.len() as u64) }) }
unsafe extern "system" fn ref_space(_: xr::Session, i: *const xr::ReferenceSpaceCreateInfo, o: *mut xr::Space) -> R { *o = space(if (*i).reference_space_type == xr::ReferenceSpaceType::VIEW { 'h' } else { 'r' }); OK }
unsafe extern "system" fn act_space(_: xr::Session, _: *const c_void, o: *mut xr::Space) -> R { *o = space('g'); OK }
unsafe extern "system" fn locate(a: xr::Space, _: xr::Space, t: xr::Time, o: *mut xr::SpaceLocation) -> R {
    let k = with(|s| s.spaces[a.into_raw() as usize - 1]); let t = secs(t); let (y, p) = head(t);
    // (The eyes hop to a new place every second and a half, and blink.)
    let hop = (t / 1.5).floor(); let look = (0.45 * (hop * 2.4).sin() as f32, 0.25 * (hop * 1.7).cos() as f32); let look = std::env::var("MOCK_STARE").ok().and_then(|v| v.split_once(',').and_then(|(a, b)| Some((a.parse().ok()?, b.parse().ok()?)))).unwrap_or(look); let blink = k == 'g' && t % 4.0 < env("MOCK_BLINK", 0.15);
    (*o).pose = xr::Posef { orientation: if k == 'g' { turn(y + look.0 + tremble(t), p + look.1 + tremble(t + 7.7)) } else { turn(y, p) }, position: xr::Vector3f { x: 0.1, y: rise(t), z: 0.0 } };
    (*o).location_flags = if blink { xr::SpaceLocationFlags::EMPTY } else { xr::SpaceLocationFlags::ORIENTATION_VALID | xr::SpaceLocationFlags::ORIENTATION_TRACKED | xr::SpaceLocationFlags::POSITION_VALID | xr::SpaceLocationFlags::POSITION_TRACKED }; OK
}
unsafe extern "system" fn views(_: xr::Instance, _: xr::SystemId, _: xr::ViewConfigurationType, cap: u32, n: *mut u32, o: *mut xr::ViewConfigurationView) -> R {
    let w = env("MOCK_SIZE", 2000.0) as u32; *n = 2; if cap >= 2 { for k in 0..2 { let v = &mut *o.add(k); v.recommended_image_rect_width = w; v.recommended_image_rect_height = w; v.max_image_rect_width = 8192; v.max_image_rect_height = 8192; v.recommended_swapchain_sample_count = 1; v.max_swapchain_sample_count = 1; } } OK
}
unsafe extern "system" fn wait_frame(_: xr::Session, _: *const c_void, o: *mut xr::FrameState) -> R {
    // One call to a beat; whoever comes late waits for the next.
    let (start, due) = with(|s| { let now = s.start.elapsed().as_secs_f64() * hz(); let want = (s.frame + 1) as f64; let at = if now > want { now.ceil() } else { want }; s.late += (at - want) as u64; if at > want { s.start -= Duration::ZERO; } s.waited = true; s.frame = at as u64; (s.start, at / hz()) });
    loop { let left = due - start.elapsed().as_secs_f64(); if left <= 0.0 { break; } if left > 0.002 { std::thread::sleep(Duration::from_millis(1)); } else { std::hint::spin_loop(); } }
    (*o).predicted_display_time = xr::Time::from_nanos(((due + 1.5 / hz()) * 1e9) as i64 + 1); (*o).predicted_display_period = xr::Duration::from_nanos((1e9 / hz()) as i64); (*o).should_render = true.into(); OK
}
unsafe extern "system" fn begin_frame(_: xr::Session, _: *const c_void) -> R { with(|s| { if !s.waited || s.begun { return R::ERROR_CALL_ORDER_INVALID; } s.waited = false; s.begun = true; OK }) }
unsafe extern "system" fn locate_views(_: xr::Session, i: *const xr::ViewLocateInfo, st: *mut xr::ViewState, cap: u32, n: *mut u32, o: *mut xr::View) -> R {
    *n = 2; if cap < 2 { return OK; } let (y, p) = head(secs((*i).display_time));
    (*st).view_state_flags = xr::ViewStateFlags::ORIENTATION_VALID | xr::ViewStateFlags::POSITION_VALID;
    for k in 0..2 { let side = if k == 0 { -1.0f32 } else { 1.0 }; let v = &mut *o.add(k); // (the pictures toed out by 5 degrees, as in some headsets)
        v.pose = xr::Posef { orientation: turn(y - side * 0.087, p), position: xr::Vector3f { x: 0.1 + side * 0.032 * y.cos(), y: rise(secs((*i).display_time)), z: -side * 0.032 * y.sin() } };
        let (inn, out) = (0.80f32, 0.92f32); v.fov = xr::Fovf { angle_left: if k == 0 { -out } else { -inn }, angle_right: if k == 0 { inn } else { out }, angle_up: 0.86, angle_down: -0.9 }; } OK
}
unsafe extern "system" fn end_frame(_: xr::Session, i: *const xr::FrameEndInfo) -> R {
    let shot = with(|s| { if !s.begun { s.bad += 1; return Err(R::ERROR_CALL_ORDER_INVALID); } s.begun = false;
        if (*i).layer_count > 0 { s.layers += 1; let l = &*(*(*i).layers as *const xr::CompositionLayerProjection); if l.view_count != 2 { s.bad += 1; } for k in 0..2 { let r = (*l.views.add(k)).sub_image.image_rect; if r.extent.width <= 0 || s.acquired.is_some() { s.bad += 1; } } }
        Ok(s.layers == env("MOCK_SHOT_AT", 900.0) as u64 && (*i).layer_count > 0) });
    match shot { Err(e) => e, Ok(true) => { if let Ok(p) = std::env::var("MOCK_SHOT") { save(&p); } OK } _ => OK }
}
unsafe extern "system" fn poll(_: xr::Instance, b: *mut xr::EventDataBuffer) -> R {
    with(|s| { if s.running && s.events.is_empty() && menu(s.start.elapsed().as_secs_f64()) != s.menu { s.menu = !s.menu; s.events.push(if s.menu { xr::SessionState::VISIBLE } else { xr::SessionState::FOCUSED }); }
        match s.events.pop() { None => R::EVENT_UNAVAILABLE, Some(st) => { let e = b as *mut xr::EventDataSessionStateChanged; (*e).ty = xr::StructureType::EVENT_DATA_SESSION_STATE_CHANGED; (*e).session = xr::Session::from_raw(1); (*e).state = st; (*e).time = xr::Time::from_nanos(1); OK } } })
}
unsafe extern "system" fn path(_: xr::Instance, s: *const c_char, o: *mut xr::Path) -> R { let mut h = 7u64; for b in CStr::from_ptr(s).to_bytes() { h = h.wrapping_mul(31).wrapping_add(*b as u64); } *o = xr::Path::from_raw(h | 1); OK }
unsafe extern "system" fn action_set(_: xr::Instance, _: *const c_void, o: *mut xr::ActionSet) -> R { *o = xr::ActionSet::from_raw(1); OK }
unsafe extern "system" fn action(_: xr::ActionSet, i: *const xr::ActionCreateInfo, o: *mut xr::Action) -> R { let n = CStr::from_ptr((*i).action_name.as_ptr()).to_string_lossy().into_owned(); *o = with(|s| { s.actions.push(n); xr::Action::from_raw(s.actions.len() as u64) }); OK }
unsafe extern "system" fn get_bool(_: xr::Session, i: *const xr::ActionStateGetInfo, o: *mut xr::ActionStateBoolean) -> R {
    with(|s| { let every = env("MOCK_PRESS", 0.0); let name = &s.actions[(*i).action.into_raw() as usize - 1]; let k = if every > 0.0 { (s.frame as f64 / hz() / every) as i64 } else { 0 }; let hit = name == "next" && k > s.pressed; if hit { s.pressed = k; }
        (*o).current_state = hit.into(); (*o).changed_since_last_sync = hit.into(); (*o).is_active = true.into(); }); OK
}
unsafe extern "system" fn get_pose(_: xr::Session, _: *const xr::ActionStateGetInfo, o: *mut xr::ActionStatePose) -> R { (*o).is_active = true.into(); OK }
unsafe extern "system" fn rates(_: xr::Session, cap: u32, n: *mut u32, o: *mut f32) -> R { *n = 3; if cap >= 3 { for (k, r) in [72.0, 90.0, 120.0].iter().enumerate() { *o.add(k) = *r; } } OK }
unsafe extern "system" fn rate(_: xr::Session, o: *mut f32) -> R { *o = hz() as f32; OK }

/// The last picture handed over, as a BMP at half size.
unsafe fn save(file: &str) {
    let (dev, q, img) = with(|s| (s.dev.clone().unwrap(), s.queue.clone().unwrap(), s.images[s.last as usize].clone()));
    let d = img.GetDesc(); let mut foot = D3D12_PLACED_SUBRESOURCE_FOOTPRINT::default(); let mut size = 0;
    dev.GetCopyableFootprints(&d, 0, 1, 0, Some(&mut foot), None, None, Some(&mut size));
    let mut buf: Option<ID3D12Resource> = None;
    let bd = D3D12_RESOURCE_DESC { Dimension: D3D12_RESOURCE_DIMENSION_BUFFER, Width: size, Height: 1, DepthOrArraySize: 1, MipLevels: 1, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Layout: D3D12_TEXTURE_LAYOUT_ROW_MAJOR, ..Default::default() };
    dev.CreateCommittedResource(&D3D12_HEAP_PROPERTIES { Type: D3D12_HEAP_TYPE_READBACK, ..Default::default() }, D3D12_HEAP_FLAG_NONE, &bd, D3D12_RESOURCE_STATE_COPY_DEST, None, &mut buf).unwrap();
    let buf = buf.unwrap(); let al: ID3D12CommandAllocator = dev.CreateCommandAllocator(D3D12_COMMAND_LIST_TYPE_DIRECT).unwrap(); let li: ID3D12GraphicsCommandList = dev.CreateCommandList(0, D3D12_COMMAND_LIST_TYPE_DIRECT, &al, None).unwrap();
    let bar = |a, b| D3D12_RESOURCE_BARRIER { Type: D3D12_RESOURCE_BARRIER_TYPE_TRANSITION, Flags: D3D12_RESOURCE_BARRIER_FLAG_NONE, Anonymous: D3D12_RESOURCE_BARRIER_0 { Transition: std::mem::ManuallyDrop::new(D3D12_RESOURCE_TRANSITION_BARRIER { pResource: std::mem::transmute_copy(&img), Subresource: 0, StateBefore: a, StateAfter: b }) } };
    li.ResourceBarrier(&[bar(D3D12_RESOURCE_STATE_RENDER_TARGET, D3D12_RESOURCE_STATE_COPY_SOURCE)]);
    li.CopyTextureRegion(&D3D12_TEXTURE_COPY_LOCATION { pResource: std::mem::transmute_copy(&buf), Type: D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT, Anonymous: D3D12_TEXTURE_COPY_LOCATION_0 { PlacedFootprint: foot } }, 0, 0, 0,
        &D3D12_TEXTURE_COPY_LOCATION { pResource: std::mem::transmute_copy(&img), Type: D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX, Anonymous: D3D12_TEXTURE_COPY_LOCATION_0 { SubresourceIndex: 0 } }, None);
    li.ResourceBarrier(&[bar(D3D12_RESOURCE_STATE_COPY_SOURCE, D3D12_RESOURCE_STATE_RENDER_TARGET)]); li.Close().unwrap();
    let f: ID3D12Fence = dev.CreateFence(0, D3D12_FENCE_FLAG_NONE).unwrap(); let e = CreateEventW(None, false, false, None).unwrap();
    q.ExecuteCommandLists(&[Some(li.cast().unwrap())]); q.Signal(&f, 1).unwrap(); f.SetEventOnCompletion(1, e).unwrap(); WaitForSingleObject(e, 3000);
    let mut p = std::ptr::null_mut(); buf.Map(0, None, Some(&mut p)).unwrap();
    let (w, h) = (d.Width as usize / 2, d.Height as usize / 2); let mut o = vec![b'B', b'M'];
    for v in [(54 + w * h * 4) as u32, 0, 54, 40, w as u32, (-(h as i32)) as u32, 1 | 32 << 16, 0, 0, 0, 0, 0, 0] { o.extend(v.to_le_bytes()); }
    for y in 0..h { for x in 0..w { let a = (p as *const u8).add(y * 2 * foot.Footprint.RowPitch as usize + x * 8); o.extend([*a.add(2), *a.add(1), *a, 255]); } }
    std::fs::write(file, o).unwrap(); eprintln!("[mock] saved {file}");
}
