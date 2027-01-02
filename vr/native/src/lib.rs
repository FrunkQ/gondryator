// The bridge between Dawn (WebGPU, running our TypeScript effects in Node) and a headset (OpenXR).
//
// Dawn's Node build has no way to hand a texture to anyone else. But on Windows, everything in one process
// that opens the same graphics card with Direct3D 12 gets the *same* device object. So this module opens the
// card first, watches for the texture Dawn makes at an agreed (and unusual) size, and notes the queue Dawn
// draws on. A frame then goes: our effects draw into that texture, this module copies it into the headset's
// own picture on the same queue (so it can only run after the drawing), and OpenXR shows it.

use napi::{Error, Result};
use napi_derive::napi;
use openxr as xr;
use std::cell::RefCell;
use std::ffi::c_void;
use std::mem::{offset_of, transmute};
use std::sync::atomic::{AtomicPtr, AtomicU32, AtomicU64, AtomicUsize, Ordering::SeqCst};
use windows::core::{Interface, GUID, HRESULT};
use windows::Win32::Foundation::{CloseHandle, HANDLE, LUID};
use windows::Win32::Graphics::Direct3D::D3D_FEATURE_LEVEL_11_0;
use windows::Win32::Graphics::Direct3D12::*;
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::Graphics::Dxgi::*;
use windows::Win32::System::Memory::{VirtualProtect, PAGE_EXECUTE_READWRITE, PAGE_PROTECTION_FLAGS};
use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject};

fn err(what: &str, e: impl std::fmt::Display) -> Error { Error::from_reason(format!("{what}: {e}")) }
macro_rules! ok { ($what:expr, $e:expr) => { $e.map_err(|e| err($what, e))? }; }

// ------------------------------------------------------------------ watching Direct3D

static ORIG_COMMITTED: AtomicUsize = AtomicUsize::new(0);
static ORIG_PLACED: AtomicUsize = AtomicUsize::new(0);
static ORIG_QUEUE: AtomicUsize = AtomicUsize::new(0);
static WANT_W: AtomicU64 = AtomicU64::new(0);
static WANT_H: AtomicU32 = AtomicU32::new(0);
static GOT: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
/// Our card's device: Dawn also opens every other card in the machine, and their queues are no use to us.
static OURS: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
/// The newest drawing queue on it (Dawn makes one while looking round, then the one it draws on).
static QUEUE: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());

type Committed = unsafe extern "system" fn(*mut c_void, *const D3D12_HEAP_PROPERTIES, D3D12_HEAP_FLAGS, *const D3D12_RESOURCE_DESC, D3D12_RESOURCE_STATES, *const D3D12_CLEAR_VALUE, *const GUID, *mut *mut c_void) -> HRESULT;
type Placed = unsafe extern "system" fn(*mut c_void, *mut c_void, u64, *const D3D12_RESOURCE_DESC, D3D12_RESOURCE_STATES, *const D3D12_CLEAR_VALUE, *const GUID, *mut *mut c_void) -> HRESULT;
type MakeQueue = unsafe extern "system" fn(*mut c_void, *const D3D12_COMMAND_QUEUE_DESC, *const GUID, *mut *mut c_void) -> HRESULT;

/// Keep a reference of our own to a COM object we were shown.
unsafe fn keep(slot: &AtomicPtr<c_void>, p: *mut c_void) {
    if let Some(u) = windows::core::IUnknown::from_raw_borrowed(&p) { std::mem::forget(u.clone()); }
    let old = slot.swap(p, SeqCst);
    if !old.is_null() { drop(windows::core::IUnknown::from_raw(old)); }
}
unsafe fn seen(desc: *const D3D12_RESOURCE_DESC, hr: HRESULT, out: *mut *mut c_void) {
    if hr.is_err() || out.is_null() || (*out).is_null() || desc.is_null() { return; }
    let d = &*desc;
    if d.Dimension == D3D12_RESOURCE_DIMENSION_TEXTURE2D && WANT_W.load(SeqCst) != 0 && d.Width == WANT_W.load(SeqCst) && d.Height == WANT_H.load(SeqCst) {
        WANT_W.store(0, SeqCst);
        keep(&GOT, *out);
    }
}
unsafe extern "system" fn on_committed(this: *mut c_void, hp: *const D3D12_HEAP_PROPERTIES, hf: D3D12_HEAP_FLAGS, d: *const D3D12_RESOURCE_DESC, st: D3D12_RESOURCE_STATES, cv: *const D3D12_CLEAR_VALUE, iid: *const GUID, out: *mut *mut c_void) -> HRESULT {
    let f: Committed = transmute(ORIG_COMMITTED.load(SeqCst));
    let hr = f(this, hp, hf, d, st, cv, iid, out);
    seen(d, hr, out);
    hr
}
unsafe extern "system" fn on_placed(this: *mut c_void, heap: *mut c_void, at: u64, d: *const D3D12_RESOURCE_DESC, st: D3D12_RESOURCE_STATES, cv: *const D3D12_CLEAR_VALUE, iid: *const GUID, out: *mut *mut c_void) -> HRESULT {
    let f: Placed = transmute(ORIG_PLACED.load(SeqCst));
    let hr = f(this, heap, at, d, st, cv, iid, out);
    seen(d, hr, out);
    hr
}
unsafe extern "system" fn on_queue(this: *mut c_void, d: *const D3D12_COMMAND_QUEUE_DESC, iid: *const GUID, out: *mut *mut c_void) -> HRESULT {
    let f: MakeQueue = transmute(ORIG_QUEUE.load(SeqCst));
    let hr = f(this, d, iid, out);
    if hr.is_ok() && !out.is_null() && !(*out).is_null() && !d.is_null() && this == OURS.load(SeqCst) && (*d).Type == D3D12_COMMAND_LIST_TYPE_DIRECT { keep(&QUEUE, *out); }
    hr
}
unsafe fn patch(vtbl: *mut u8, offset: usize, to: usize, orig: &AtomicUsize) -> windows::core::Result<()> {
    let slot = vtbl.add(offset) as *mut usize;
    if *slot == to { return Ok(()); }
    let mut old = PAGE_PROTECTION_FLAGS(0);
    VirtualProtect(slot as _, 8, PAGE_EXECUTE_READWRITE, &mut old)?;
    orig.store(*slot, SeqCst);
    *slot = to;
    VirtualProtect(slot as _, 8, old, &mut old)
}

// ------------------------------------------------------------------ state

struct Running {
    session: xr::Session<xr::D3D12>,
    waiter: xr::FrameWaiter,
    stream: xr::FrameStream<xr::D3D12>,
    room: xr::Space,
    head: xr::Space,
    chain: xr::Swapchain<xr::D3D12>,
    images: Vec<ID3D12Resource>,
    size: (u32, u32),
    set: xr::ActionSet,
    press: [xr::Action<bool>; 4],
    gaze: Option<(xr::Action<xr::Posef>, xr::Space)>,
    on: bool,
    focused: bool,
    over: bool,
    /// The frame being drawn: its time, and the views it is drawn for.
    now: Option<(xr::Time, Vec<xr::View>, bool)>,
}
struct Copier { queue: ID3D12CommandQueue, alloc: Vec<ID3D12CommandAllocator>, list: ID3D12GraphicsCommandList, fence: ID3D12Fence, value: u64, event: HANDLE, marks: Vec<u64> }
#[derive(Default)]
struct State {
    device: Option<ID3D12Device>,
    instance: Option<(xr::Instance, xr::SystemId, bool)>,
    textures: Vec<ID3D12Resource>,
    copier: Option<Copier>,
    run: Option<Running>,
}
thread_local! { static STATE: RefCell<State> = RefCell::new(State::default()); }

// ------------------------------------------------------------------ if it all falls over

/// Says which library it happened in, and where, before Windows takes the program away.
unsafe extern "system" fn fell(p: *const windows::Win32::System::Diagnostics::Debug::EXCEPTION_POINTERS) -> i32 {
    use windows::Win32::System::LibraryLoader::*;
    let e = &*(*p).ExceptionRecord;
    let mut m = Default::default();
    let mut name = [0u16; 512];
    let _ = GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, windows::core::PCWSTR(e.ExceptionAddress as *const u16), &mut m);
    let n = GetModuleFileNameW(Some(m), &mut name) as usize;
    eprintln!("Crashed: {:#x} in {} + {:#x}, thread {:?}", e.ExceptionCode.0, String::from_utf16_lossy(&name[..n]), (e.ExceptionAddress as usize).wrapping_sub(m.0 as usize), std::thread::current().id());
    // The way there, one library and place for each step.
    let mut at = [std::ptr::null_mut(); 48];
    let deep = windows::Win32::System::Diagnostics::Debug::RtlCaptureStackBackTrace(0, &mut at, None) as usize;
    for a in at.into_iter().take(deep) {
        let mut m = Default::default();
        let _ = GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, windows::core::PCWSTR(a as *const u16), &mut m);
        let n = GetModuleFileNameW(Some(m), &mut name) as usize;
        eprintln!("    {} + {:#x}", String::from_utf16_lossy(&name[..n]).rsplit('\\').next().unwrap_or("?"), (a as usize).wrapping_sub(m.0 as usize));
    }
    0
}

// ------------------------------------------------------------------ opening the runtime

/// Where the headset software says it lives: XR_RUNTIME_JSON, or the registry, as the standard loader does.
fn runtime_json() -> Option<String> {
    if let Ok(p) = std::env::var("XR_RUNTIME_JSON") { if !p.is_empty() { return Some(p); } }
    use windows::Win32::System::Registry::*;
    for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        let mut buf = [0u16; 1024];
        let mut n = (buf.len() * 2) as u32;
        let r = unsafe { RegGetValueW(root, windows::core::w!("SOFTWARE\\Khronos\\OpenXR\\1"), windows::core::w!("ActiveRuntime"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as _), Some(&mut n)) };
        if r.is_ok() { return Some(String::from_utf16_lossy(&buf[..(n as usize / 2).saturating_sub(1)])); }
    }
    None
}
/// `"library_path": "..."` out of the runtime's manifest.
fn library_path(json: &str) -> Option<String> {
    let at = json.find("\"library_path\"")? + 14;
    let rest = &json[at..];
    let open = rest[rest.find(':')?..].find('"')? + rest.find(':')? + 1;
    let mut out = String::new();
    let mut esc = false;
    for c in rest[open..].chars() {
        if esc { out.push(c); esc = false } else if c == '\\' { esc = true } else if c == '"' { return Some(out) } else { out.push(c) }
    }
    None
}
fn open_runtime(json: &str) -> Result<xr::Entry> {
    let text = ok!("reading the headset runtime's manifest", std::fs::read_to_string(json));
    let lib = library_path(&text).ok_or_else(|| Error::from_reason("the headset runtime's manifest names no library"))?;
    let path = std::path::Path::new(json).parent().unwrap().join(lib);
    unsafe {
        let l = ok!("loading the headset runtime", libloading::os::windows::Library::load_with_flags(&path, 0x8 /* LOAD_WITH_ALTERED_SEARCH_PATH */));
        let f: libloading::os::windows::Symbol<xr::sys::pfn::NegotiateLoaderRuntimeInterface> = ok!("the headset runtime", l.get(b"xrNegotiateLoaderRuntimeInterface\0"));
        let info = xr::sys::NegotiateLoaderInfo {
            struct_type: xr::sys::LoaderInterfaceStructs::LOADER_INFO, struct_version: 1, struct_size: size_of::<xr::sys::NegotiateLoaderInfo>(),
            min_interface_version: 1, max_interface_version: 1, min_api_version: xr::Version::new(1, 0, 0), max_api_version: xr::Version::new(1, 0x3ff, 0xfff),
        };
        let mut req = xr::sys::NegotiateRuntimeRequest {
            struct_type: xr::sys::LoaderInterfaceStructs::RUNTIME_REQUEST, struct_version: 1, struct_size: size_of::<xr::sys::NegotiateRuntimeRequest>(),
            runtime_interface_version: 0, runtime_api_version: xr::Version::new(0, 0, 0), get_instance_proc_addr: None,
        };
        let r = f(&info, &mut req);
        if r != xr::sys::Result::SUCCESS { return Err(err("the headset runtime would not start", r)); }
        std::mem::forget(l); // (loaded for good)
        let gipa = req.get_instance_proc_addr.ok_or_else(|| Error::from_reason("the headset runtime gave no entry point"))?;
        Ok(ok!("the headset runtime", xr::Entry::from_get_instance_proc_addr(gipa, &())))
    }
}

#[napi(object)]
pub struct Opened { pub adapter: String, pub runtime: Option<String>, pub headset: Option<String>, pub gaze: bool, pub problem: Option<String> }

/// First of all, before Dawn: find the headset (unless `window`), open the graphics card it is on, and start watching.
#[napi]
pub fn open(window: bool) -> Result<Opened> {
    unsafe { windows::Win32::System::Diagnostics::Debug::SetUnhandledExceptionFilter(Some(fell)); }
    STATE.with_borrow_mut(|st| {
        let (mut luid, mut out) = (None, Opened { adapter: String::new(), runtime: None, headset: None, gaze: false, problem: None });
        if !window {
            match find_headset() {
                Ok((inst, sys, need, name, head, gaze)) => {
                    luid = Some(need);
                    out.runtime = Some(name); out.headset = Some(head); out.gaze = gaze;
                    st.instance = Some((inst, sys, gaze));
                }
                Err(e) => { out.problem = Some(e.reason.to_string()); return Ok(out); }
            }
        }
        unsafe {
            let f: IDXGIFactory1 = ok!("graphics", CreateDXGIFactory1());
            let mut best: Option<(IDXGIAdapter1, usize, String)> = None;
            let mut i = 0;
            while let Ok(a) = f.EnumAdapters1(i) {
                i += 1;
                let d = ok!("graphics card", a.GetDesc1());
                let name = String::from_utf16_lossy(&d.Description).trim_end_matches('\0').to_string();
                let fits = match luid { Some(l) => (l.LowPart, l.HighPart) == (d.AdapterLuid.LowPart, d.AdapterLuid.HighPart), None => true };
                if fits && best.as_ref().map_or(true, |b| d.DedicatedVideoMemory > b.1) { best = Some((a, d.DedicatedVideoMemory, name)); }
            }
            let (a, _, name) = best.ok_or_else(|| Error::from_reason("no graphics card fits the headset"))?;
            let mut dev: Option<ID3D12Device> = None;
            ok!("opening the graphics card", D3D12CreateDevice(&a, D3D_FEATURE_LEVEL_11_0, &mut dev));
            let dev = dev.unwrap();
            let vt = Interface::vtable(&dev) as *const ID3D12Device_Vtbl as *mut u8;
            ok!("watching", patch(vt, offset_of!(ID3D12Device_Vtbl, CreateCommittedResource), on_committed as *const () as usize, &ORIG_COMMITTED));
            ok!("watching", patch(vt, offset_of!(ID3D12Device_Vtbl, CreatePlacedResource), on_placed as *const () as usize, &ORIG_PLACED));
            ok!("watching", patch(vt, offset_of!(ID3D12Device_Vtbl, CreateCommandQueue), on_queue as *const () as usize, &ORIG_QUEUE));
            OURS.store(dev.as_raw(), SeqCst);
            st.device = Some(dev);
            out.adapter = name;
        }
        Ok(out)
    })
}

fn find_headset() -> Result<(xr::Instance, xr::SystemId, LUID, String, String, bool)> {
    let json = runtime_json().ok_or_else(|| Error::from_reason("no headset software found: SteamVR is not installed (or not set as the OpenXR runtime)"))?;
    let entry = open_runtime(&json)?;
    let have = ok!("asking the runtime what it can do", entry.enumerate_extensions());
    if !have.khr_d3d12_enable { return Err(Error::from_reason("the headset runtime can't take Direct3D 12 pictures")); }
    let mut want = xr::ExtensionSet::default();
    want.khr_d3d12_enable = true;
    want.ext_eye_gaze_interaction = have.ext_eye_gaze_interaction;
    want.fb_display_refresh_rate = have.fb_display_refresh_rate;
    let app = xr::ApplicationInfo { application_name: "Gondryator VR", application_version: 1, engine_name: "Gondryator", engine_version: 1, api_version: xr::Version::new(1, 0, 0) };
    let inst = ok!("starting OpenXR", entry.create_instance(&app, &want, &[], &()));
    let p = ok!("runtime", inst.properties());
    let sys = inst.system(xr::FormFactor::HEAD_MOUNTED_DISPLAY).map_err(|e| Error::from_reason(format!("No headset is connected. Connect it to this PC with Steam Link, put it on, then try again. (OpenXR says: {e})")))?;
    let mut gaze = false;
    let mut name = String::from("headset");
    unsafe {
        let mut g = xr::sys::SystemEyeGazeInteractionPropertiesEXT { ty: xr::sys::SystemEyeGazeInteractionPropertiesEXT::TYPE, next: std::ptr::null_mut(), supports_eye_gaze_interaction: false.into() };
        let mut sp = xr::sys::SystemProperties::out(if have.ext_eye_gaze_interaction { &mut g as *mut _ as *mut _ } else { std::ptr::null_mut() });
        if (inst.fp().get_system_properties)(inst.as_raw(), sys, sp.as_mut_ptr()) == xr::sys::Result::SUCCESS {
            gaze = have.ext_eye_gaze_interaction && g.supports_eye_gaze_interaction.into();
            let raw = sp.assume_init().system_name;
            name = std::ffi::CStr::from_ptr(raw.as_ptr()).to_string_lossy().into_owned();
        }
    }
    let r = ok!("graphics needs", inst.graphics_requirements::<xr::D3D12>(sys));
    let luid: LUID = unsafe { transmute(r.adapter_luid) };
    Ok((inst, sys, luid, format!("{} {}", p.runtime_name, p.runtime_version), name, gaze))
}

// ------------------------------------------------------------------ Dawn's textures

/// The next texture made at exactly this size is ours to show.
#[napi]
pub fn expect(w: u32, h: u32) { WANT_H.store(h, SeqCst); WANT_W.store(w as u64, SeqCst); }

/// The texture just made, as a number to show it by.
#[napi]
pub fn caught() -> Result<u32> {
    let p = GOT.swap(std::ptr::null_mut(), SeqCst);
    if p.is_null() { return Err(Error::from_reason("Dawn's texture was not seen being made")); }
    STATE.with_borrow_mut(|st| {
        st.textures.push(unsafe { ID3D12Resource::from_raw(p) });
        Ok(st.textures.len() as u32 - 1)
    })
}

fn copier(st: &mut State) -> Result<()> {
    if st.copier.is_some() { return Ok(()); }
    let q = QUEUE.load(SeqCst);
    if q.is_null() { return Err(Error::from_reason("Dawn's drawing queue was not seen being made")); }
    unsafe {
        let queue = ID3D12CommandQueue::from_raw_borrowed(&q).unwrap().clone();
        let dev = st.device.as_ref().unwrap();
        let mut alloc = vec![];
        for _ in 0..4 { alloc.push(ok!("copying", dev.CreateCommandAllocator::<ID3D12CommandAllocator>(D3D12_COMMAND_LIST_TYPE_DIRECT))); }
        let list: ID3D12GraphicsCommandList = ok!("copying", dev.CreateCommandList(0, D3D12_COMMAND_LIST_TYPE_DIRECT, &alloc[0], None));
        ok!("copying", list.Close());
        let fence = ok!("copying", dev.CreateFence(0, D3D12_FENCE_FLAG_NONE));
        let event = ok!("copying", CreateEventW(None, false, false, None));
        st.copier = Some(Copier { queue, alloc, list, fence, value: 0, event, marks: vec![0; 4] });
    }
    Ok(())
}
fn turn(r: &ID3D12Resource, from: D3D12_RESOURCE_STATES, to: D3D12_RESOURCE_STATES) -> D3D12_RESOURCE_BARRIER {
    D3D12_RESOURCE_BARRIER { Type: D3D12_RESOURCE_BARRIER_TYPE_TRANSITION, Flags: D3D12_RESOURCE_BARRIER_FLAG_NONE, Anonymous: D3D12_RESOURCE_BARRIER_0 {
        Transition: std::mem::ManuallyDrop::new(D3D12_RESOURCE_TRANSITION_BARRIER { pResource: unsafe { std::mem::transmute_copy(r) }, Subresource: D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES, StateBefore: from, StateAfter: to }) } }
}
impl Copier {
    /// Both pictures start and finish as something drawn into, which is how Dawn leaves one and OpenXR wants the other.
    unsafe fn copy(&mut self, from: &ID3D12Resource, to: &ID3D12Resource) -> windows::core::Result<()> {
        let k = (self.value % 4) as usize;
        if self.fence.GetCompletedValue() < self.marks[k] {
            self.fence.SetEventOnCompletion(self.marks[k], self.event)?;
            WaitForSingleObject(self.event, 1000);
        }
        self.alloc[k].Reset()?;
        self.list.Reset(&self.alloc[k], None)?;
        const RT: D3D12_RESOURCE_STATES = D3D12_RESOURCE_STATE_RENDER_TARGET;
        self.list.ResourceBarrier(&[turn(from, RT, D3D12_RESOURCE_STATE_COPY_SOURCE), turn(to, RT, D3D12_RESOURCE_STATE_COPY_DEST)]);
        self.list.CopyResource(to, from);
        self.list.ResourceBarrier(&[turn(from, D3D12_RESOURCE_STATE_COPY_SOURCE, RT), turn(to, D3D12_RESOURCE_STATE_COPY_DEST, RT)]);
        self.list.Close()?;
        self.queue.ExecuteCommandLists(&[Some(self.list.cast()?)]);
        self.value += 1;
        self.queue.Signal(&self.fence, self.value)?;
        self.marks[k] = self.value;
        Ok(())
    }
}
impl Drop for Copier { fn drop(&mut self) { unsafe { let _ = CloseHandle(self.event); } } }

/// For testing: hand texture `n` over exactly as a headset would get it, then read back the pixel at x, y.
#[napi]
pub fn probe(n: u32, x: u32, y: u32) -> Result<Vec<u8>> {
    STATE.with_borrow_mut(|st| {
        copier(st)?;
        let dev = st.device.clone().unwrap();
        let from = st.textures.get(n as usize).ok_or_else(|| Error::from_reason("no such texture"))?;
        let c = st.copier.as_mut().unwrap();
        unsafe {
            let mut d = from.GetDesc();
            d.Format = DXGI_FORMAT_R8G8B8A8_UNORM_SRGB;
            d.Flags = D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET;
            let heap = |t| D3D12_HEAP_PROPERTIES { Type: t, ..Default::default() };
            let (mut to, mut buf): (Option<ID3D12Resource>, Option<ID3D12Resource>) = (None, None);
            ok!("probe", dev.CreateCommittedResource(&heap(D3D12_HEAP_TYPE_DEFAULT), D3D12_HEAP_FLAG_NONE, &d, D3D12_RESOURCE_STATE_RENDER_TARGET, None, &mut to));
            let to = to.unwrap();
            ok!("probe", c.copy(from, &to));
            let mut foot = D3D12_PLACED_SUBRESOURCE_FOOTPRINT::default();
            let mut size = 0u64;
            dev.GetCopyableFootprints(&d, 0, 1, 0, Some(&mut foot), None, None, Some(&mut size));
            let bd = D3D12_RESOURCE_DESC { Dimension: D3D12_RESOURCE_DIMENSION_BUFFER, Width: size, Height: 1, DepthOrArraySize: 1, MipLevels: 1, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 }, Layout: D3D12_TEXTURE_LAYOUT_ROW_MAJOR, ..Default::default() };
            ok!("probe", dev.CreateCommittedResource(&heap(D3D12_HEAP_TYPE_READBACK), D3D12_HEAP_FLAG_NONE, &bd, D3D12_RESOURCE_STATE_COPY_DEST, None, &mut buf));
            let buf = buf.unwrap();
            let alloc: ID3D12CommandAllocator = ok!("probe", dev.CreateCommandAllocator(D3D12_COMMAND_LIST_TYPE_DIRECT));
            let list: ID3D12GraphicsCommandList = ok!("probe", dev.CreateCommandList(0, D3D12_COMMAND_LIST_TYPE_DIRECT, &alloc, None));
            list.ResourceBarrier(&[turn(&to, D3D12_RESOURCE_STATE_RENDER_TARGET, D3D12_RESOURCE_STATE_COPY_SOURCE)]);
            let dst = D3D12_TEXTURE_COPY_LOCATION { pResource: std::mem::transmute_copy(&buf), Type: D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT, Anonymous: D3D12_TEXTURE_COPY_LOCATION_0 { PlacedFootprint: foot } };
            let src = D3D12_TEXTURE_COPY_LOCATION { pResource: std::mem::transmute_copy(&to), Type: D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX, Anonymous: D3D12_TEXTURE_COPY_LOCATION_0 { SubresourceIndex: 0 } };
            list.CopyTextureRegion(&dst, 0, 0, 0, &src, None);
            ok!("probe", list.Close());
            c.queue.ExecuteCommandLists(&[Some(ok!("probe", list.cast()))]);
            c.value += 1;
            ok!("probe", c.queue.Signal(&c.fence, c.value));
            ok!("probe", c.fence.SetEventOnCompletion(c.value, c.event));
            WaitForSingleObject(c.event, 3000);
            let mut p = std::ptr::null_mut();
            ok!("probe", buf.Map(0, None, Some(&mut p)));
            let at = (p as *const u8).add((y * foot.Footprint.RowPitch + x * 4) as usize);
            let out = std::slice::from_raw_parts(at, 4).to_vec();
            buf.Unmap(0, None);
            Ok(out)
        }
    })
}

// ------------------------------------------------------------------ the headset

#[napi(object)]
pub struct Started { pub width: u32, pub height: u32, pub hz: f64, pub rates: Vec<f64> }

/// How big one eye's picture should be, by the headset's own advice.
#[napi]
pub fn eye_size() -> Result<Vec<u32>> {
    STATE.with_borrow(|st| {
        let (inst, sys, _) = st.instance.as_ref().ok_or_else(|| Error::from_reason("no headset"))?;
        let v = ok!("views", inst.enumerate_view_configuration_views(*sys, xr::ViewConfigurationType::PRIMARY_STEREO));
        Ok(vec![v[0].recommended_image_rect_width, v[0].recommended_image_rect_height])
    })
}

/// Ask Windows to put this program first and never slow it to save power, as headset programs do: at 120 Hz
/// a frame has 8 ms, and being set aside for ten of them is a frame missed.
fn go_first() {
    use windows::Win32::System::Threading::*;
    unsafe {
        let me = GetCurrentProcess();
        let _ = SetPriorityClass(me, HIGH_PRIORITY_CLASS);
        let full = PROCESS_POWER_THROTTLING_STATE { Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION, ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED | PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION, StateMask: 0 };
        let _ = SetProcessInformation(me, ProcessPowerThrottling, &full as *const _ as _, size_of_val(&full) as u32);
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
    }
}

/// Start showing: pictures `width` by `height` that hold both eyes side by side.
#[napi]
pub fn start(width: u32, height: u32, want_hz: f64) -> Result<Started> {
    if std::env::var("GONDRYATOR_POLITE").is_err() { go_first(); } // (set it to compare)
    STATE.with_borrow_mut(|st| {
        copier(st)?;
        let (inst, sys, gaze) = st.instance.clone().ok_or_else(|| Error::from_reason("no headset"))?;
        let dev = st.device.as_ref().unwrap();
        let queue = &st.copier.as_ref().unwrap().queue;
        let info = xr::d3d::SessionCreateInfoD3D12 { device: dev.as_raw(), queue: queue.as_raw() };
        let (session, waiter, stream) = unsafe { ok!("starting the headset session", inst.create_session::<xr::D3D12>(sys, &info)) };
        let formats = ok!("picture formats", session.enumerate_swapchain_formats());
        let fmt = DXGI_FORMAT_R8G8B8A8_UNORM_SRGB.0 as u32;
        if !formats.contains(&fmt) { return Err(Error::from_reason(format!("the headset takes no sRGB pictures (it offers {formats:?})"))); }
        let chain = ok!("the headset's pictures", session.create_swapchain(&xr::SwapchainCreateInfo {
            create_flags: xr::SwapchainCreateFlags::EMPTY, usage_flags: xr::SwapchainUsageFlags::COLOR_ATTACHMENT | xr::SwapchainUsageFlags::TRANSFER_DST | xr::SwapchainUsageFlags::SAMPLED,
            format: fmt, sample_count: 1, width, height, face_count: 1, array_size: 1, mip_count: 1,
        }));
        let images = ok!("the headset's pictures", chain.enumerate_images()).into_iter().map(|p| unsafe { ID3D12Resource::from_raw_borrowed(&(p as *mut c_void)).unwrap().clone() }).collect();

        // Buttons (next test, eyes on or off, face forward, the songs), and the eyes.
        let set = ok!("buttons", inst.create_action_set("main", "Gondryator", 0));
        let press = [ok!("buttons", set.create_action::<bool>("next", "Next test", &[])), ok!("buttons", set.create_action::<bool>("eyes", "Eyes on or off", &[])), ok!("buttons", set.create_action::<bool>("front", "Face forward", &[])), ok!("buttons", set.create_action::<bool>("songs", "Choose another song", &[]))];
        let path = |p: &str| inst.string_to_path(p);
        let offers: [(&str, &[(usize, &str)]); 3] = [
            ("/interaction_profiles/khr/simple_controller", &[(0, "/user/hand/right/input/select/click"), (1, "/user/hand/left/input/select/click"), (2, "/user/hand/right/input/menu/click"), (3, "/user/hand/left/input/menu/click")]),
            ("/interaction_profiles/oculus/touch_controller", &[(0, "/user/hand/right/input/a/click"), (1, "/user/hand/left/input/x/click"), (2, "/user/hand/right/input/b/click"), (3, "/user/hand/left/input/y/click")]),
            ("/interaction_profiles/valve/index_controller", &[(0, "/user/hand/right/input/a/click"), (1, "/user/hand/left/input/a/click"), (2, "/user/hand/right/input/b/click"), (3, "/user/hand/left/input/b/click")]),
        ];
        for (profile, keys) in offers {
            let mut b = vec![];
            for (i, k) in keys { b.push(xr::Binding::new(&press[*i], ok!("buttons", path(k)))); }
            let _ = inst.suggest_interaction_profile_bindings(ok!("buttons", path(profile)), &b); // (one it doesn't know is no loss)
        }
        let mut eyes = None;
        if gaze {
            let a = ok!("eyes", set.create_action::<xr::Posef>("gaze", "Where you look", &[]));
            ok!("eyes", inst.suggest_interaction_profile_bindings(ok!("eyes", path("/interaction_profiles/ext/eye_gaze_interaction")), &[xr::Binding::new(&a, ok!("eyes", path("/user/eyes_ext/input/gaze_ext/pose")))]));
            eyes = Some(a);
        }
        ok!("buttons", session.attach_action_sets(&[&set]));
        let gaze = match eyes { Some(a) => { let s = ok!("eyes", a.create_space(&session, xr::Path::NULL, xr::Posef::IDENTITY)); Some((a, s)) } None => None };

        let room = ok!("the room", session.create_reference_space(xr::ReferenceSpaceType::LOCAL, xr::Posef::IDENTITY));
        let head = ok!("the room", session.create_reference_space(xr::ReferenceSpaceType::VIEW, xr::Posef::IDENTITY));
        let (mut hz, mut rates) = (0.0, vec![]);
        if inst.exts().fb_display_refresh_rate.is_some() {
            rates = session.enumerate_display_refresh_rates().unwrap_or_default().iter().map(|r| *r as f64).collect();
            if let Some(r) = rates.iter().find(|r| (**r - want_hz).abs() < 1.0) { let _ = session.request_display_refresh_rate(*r as f32); }
            hz = session.get_display_refresh_rate().unwrap_or(0.0) as f64;
        }
        st.run = Some(Running { session, waiter, stream, room, head, chain, images, size: (width, height), set, press, gaze, on: false, focused: false, over: false, now: None });
        Ok(Started { width, height, hz, rates })
    })
}

#[napi(object)]
pub struct Frame {
    /// 'idle' (headset off or not ready), 'draw', 'skip' (nothing to draw this time), 'over'.
    pub state: String,
    pub period: f64,
    /// Each eye: place x y z, turn x y z w, then the tangents left right up down.
    pub eyes: Vec<f64>,
    /// The head: place, turn.
    pub head: Vec<f64>,
    /// Which way the eyes look (a unit vector in the room), or empty when nobody can tell.
    pub gaze: Vec<f64>,
    /// Buttons pressed since the last frame: next, eyes, front, songs.
    pub pressed: Vec<bool>,
    pub focused: bool,
}

fn put(v: &mut Vec<f64>, p: &xr::Posef) { v.extend([p.position.x, p.position.y, p.position.z, p.orientation.x, p.orientation.y, p.orientation.z, p.orientation.w].map(|x| x as f64)); }

/// Wait for the headset's next frame. Every 'draw' or 'skip' must be followed by `show`.
#[napi]
pub fn frame() -> Result<Frame> {
    STATE.with_borrow_mut(|st| {
        let inst = st.instance.as_ref().map(|i| i.0.clone()).ok_or_else(|| Error::from_reason("no headset"))?;
        let r = st.run.as_mut().ok_or_else(|| Error::from_reason("not started"))?;
        let mut f = Frame { state: "idle".into(), period: 0.0, eyes: vec![], head: vec![], gaze: vec![], pressed: vec![false; 4], focused: false };
        let mut buf = xr::EventDataBuffer::new();
        while let Some(e) = ok!("events", inst.poll_event(&mut buf)) {
            match e {
                xr::Event::SessionStateChanged(e) => match e.state() {
                    xr::SessionState::READY => { ok!("beginning", r.session.begin(xr::ViewConfigurationType::PRIMARY_STEREO)); r.on = true; }
                    xr::SessionState::STOPPING => { ok!("stopping", r.session.end()); r.on = false; }
                    xr::SessionState::EXITING | xr::SessionState::LOSS_PENDING => r.over = true,
                    s => r.focused = s == xr::SessionState::FOCUSED,
                },
                xr::Event::InstanceLossPending(_) => r.over = true,
                _ => {}
            }
        }
        if r.over { f.state = "over".into(); return Ok(f); }
        if !r.on { return Ok(f); }
        let t = ok!("waiting for the headset", r.waiter.wait());
        ok!("beginning a frame", r.stream.begin());
        f.period = t.predicted_display_period.as_nanos() as f64 / 1e9;
        f.focused = r.focused;
        let (flags, views) = ok!("eye positions", r.session.locate_views(xr::ViewConfigurationType::PRIMARY_STEREO, t.predicted_display_time, &r.room));
        let draw = t.should_render && flags.contains(xr::ViewStateFlags::ORIENTATION_VALID);
        f.state = if draw { "draw" } else { "skip" }.into();
        for v in &views { put(&mut f.eyes, &v.pose); f.eyes.extend([v.fov.angle_left, v.fov.angle_right, v.fov.angle_up, v.fov.angle_down].map(|a| (a as f64).tan())); }
        put(&mut f.head, &ok!("head", r.head.locate(&r.room, t.predicted_display_time)).pose);
        if r.focused && r.session.sync_actions(&[(&r.set).into()]).is_ok() {
            for (i, a) in r.press.iter().enumerate() { if let Ok(s) = a.state(&r.session, xr::Path::NULL) { f.pressed[i] = s.is_active && s.changed_since_last_sync && s.current_state; } }
            if let Some((a, space)) = &r.gaze {
                if a.is_active(&r.session, xr::Path::NULL).unwrap_or(false) {
                    if let Ok(l) = space.locate(&r.room, t.predicted_display_time) {
                        if l.location_flags.contains(xr::SpaceLocationFlags::ORIENTATION_VALID | xr::SpaceLocationFlags::ORIENTATION_TRACKED) {
                            let q = l.pose.orientation; // (its -z, turned)
                            f.gaze = [-2.0 * (q.x * q.z + q.w * q.y), -2.0 * (q.y * q.z - q.w * q.x), -(1.0 - 2.0 * (q.x * q.x + q.y * q.y))].map(|x| x as f64).to_vec();
                        }
                    }
                }
            }
        }
        r.now = Some((t.predicted_display_time, views, draw));
        Ok(f)
    })
}

/// Finish the frame: show texture `n` (or nothing, on a 'skip'). Says how many earlier frames the card was still drawing.
#[napi]
pub fn show(n: Option<u32>) -> Result<u32> {
    STATE.with_borrow_mut(|st| {
        let r = st.run.as_mut().ok_or_else(|| Error::from_reason("not started"))?;
        let (time, views, draw) = r.now.take().ok_or_else(|| Error::from_reason("no frame to finish"))?;
        let from = match n { Some(n) if draw => st.textures.get(n as usize), _ => None };
        let Some(from) = from else { ok!("ending a frame", r.stream.end(time, xr::EnvironmentBlendMode::OPAQUE, &[])); return Ok(0); };
        let behind = { let c = st.copier.as_ref().unwrap(); c.value.saturating_sub(unsafe { c.fence.GetCompletedValue() }) as u32 };
        let i = ok!("the headset's picture", r.chain.acquire_image()) as usize;
        ok!("the headset's picture", r.chain.wait_image(xr::Duration::from_nanos(500_000_000)));
        let copied = unsafe { st.copier.as_mut().unwrap().copy(from, &r.images[i]) };
        ok!("the headset's picture", r.chain.release_image());
        let half = r.size.0 as i32 / 2;
        let part = |k: i32| xr::SwapchainSubImage::new().swapchain(&r.chain).image_array_index(0)
            .image_rect(xr::Rect2Di { offset: xr::Offset2Di { x: k * half, y: 0 }, extent: xr::Extent2Di { width: half, height: r.size.1 as i32 } });
        let v = [0, 1].map(|k| xr::CompositionLayerProjectionView::new().pose(views[k as usize].pose).fov(views[k as usize].fov).sub_image(part(k)));
        ok!("ending a frame", r.stream.end(time, xr::EnvironmentBlendMode::OPAQUE, &[&xr::CompositionLayerProjection::new().space(&r.room).views(&v)]));
        ok!("copying to the headset", copied);
        Ok(behind)
    })
}

/// Ask to leave; `frame` says 'over' once the headset has let go.
#[napi]
pub fn leave() { STATE.with_borrow(|st| if let Some(r) = &st.run { let _ = r.session.request_exit(); }) }

/// Let go of everything, once the graphics card has finished with it.
#[napi]
pub fn close() {
    STATE.with_borrow_mut(|st| {
        if let Some(c) = &st.copier { unsafe { if c.fence.GetCompletedValue() < c.value && c.fence.SetEventOnCompletion(c.value, c.event).is_ok() { WaitForSingleObject(c.event, 2000); } } }
        st.run = None;
        st.textures.clear();
        st.instance = None;
    })
}
