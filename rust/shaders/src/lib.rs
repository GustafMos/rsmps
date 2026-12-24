//! WGSL to GLSL ES 3.00 for the live web page export: one entry point at a time, with the reflection the WebGL2 device needs
//! to bind things. A plain C interface like rust/core: the caller copies a JSON request into `rs_alloc`ed memory and gets
//! back a pointer to `[u32 length][JSON]`, which it frees with `rs_free(ptr, 4 + length)`.
//! Used only while exporting; never part of the app's main bundle or of an exported page.

mod split;

use naga::back::glsl;
use naga::valid::{Capabilities, ValidationFlags, Validator};
use serde::{Deserialize, Serialize};
use std::alloc::{alloc_zeroed, dealloc, Layout};
use std::collections::HashMap;

#[no_mangle]
pub extern "C" fn rs_alloc(len: usize) -> *mut u8 {
    let len = len.max(8);
    unsafe { alloc_zeroed(Layout::from_size_align_unchecked(len, 8)) }
}

/// # Safety
/// `ptr` and `len` must come from `rs_alloc` (or from `rs_translate`, with `4 + length`).
#[no_mangle]
pub unsafe extern "C" fn rs_free(ptr: *mut u8, len: usize) {
    let len = len.max(8);
    dealloc(ptr, Layout::from_size_align_unchecked(len, 8));
}

#[derive(Deserialize)]
struct Request {
    wgsl: String,
    entry: String,
    stage: String,
    #[serde(default)]
    constants: HashMap<String, f64>,
}

#[derive(Serialize, Clone, Copy)]
struct Slot {
    group: u32,
    binding: u32,
}

#[derive(Serialize)]
struct Uniform {
    name: String,
    group: u32,
    binding: u32,
}

#[derive(Serialize)]
struct Texture {
    name: String,
    texture: Slot,
    sampler: Option<Slot>,
}

#[derive(Serialize, Default)]
struct Response {
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "String::is_empty")]
    glsl: String,
    uniforms: Vec<Uniform>,
    textures: Vec<Texture>,
}

fn translate(req: &Request) -> Result<Response, String> {
    let stage = match req.stage.as_str() {
        "vertex" => naga::ShaderStage::Vertex,
        "fragment" => naga::ShaderStage::Fragment,
        "compute" => return Err("uses a compute shader, which WebGL2 does not have".into()),
        other => return Err(format!("unknown stage {other}")),
    };
    let mut module = naga::front::wgsl::parse_str(&req.wgsl).map_err(|e| format!("WGSL: {}", e.emit_to_string(&req.wgsl)))?;
    // WGSL lets one texture be read through several samplers; GLSL ties one sampler to each texture uniform: make copies.
    let copies = split::split_samplers(&mut module);
    let info = Validator::new(ValidationFlags::all(), Capabilities::all())
        .validate(&module)
        .map_err(|e| format!("WGSL validation: {}", e.emit_to_string(&req.wgsl)))?;
    let mut constants = naga::back::PipelineConstants::default();
    for (k, v) in &req.constants {
        constants.insert(k.clone(), *v);
    }
    let (module, info) = naga::back::pipeline_constants::process_overrides(&module, &info, Some((stage, &req.entry)), &constants)
        .map_err(|e| format!("override: {e}"))?;

    let ep_index = module
        .entry_points
        .iter()
        .position(|e| e.stage == stage && e.name == req.entry)
        .ok_or_else(|| format!("no entry point {}", req.entry))?;
    let ep_info = info.get_entry_point(ep_index);
    for (handle, var) in module.global_variables.iter() {
        if !ep_info[handle].is_empty() && matches!(var.space, naga::AddressSpace::Storage { .. }) {
            return Err("uses a storage buffer or storage texture, which WebGL2 does not have".into());
        }
    }

    let mut flags = glsl::WriterFlags::ADJUST_COORDINATE_SPACE;
    if stage == naga::ShaderStage::Vertex {
        flags |= glsl::WriterFlags::FORCE_POINT_SIZE;
    }
    let options = glsl::Options {
        version: glsl::Version::Embedded { version: 300, is_webgl: true },
        writer_flags: flags,
        binding_map: Default::default(),
        zero_initialize_workgroup_memory: false,
    };
    let pipeline = glsl::PipelineOptions { shader_stage: stage, entry_point: req.entry.clone(), multiview: None };
    let mut out = String::new();
    let mut writer = glsl::Writer::new(&mut out, &module, &info, &options, &pipeline, naga::proc::BoundsCheckPolicies::default())
        .map_err(|e| format!("GLSL ES 3.00 cannot do this shader: {e}"))?;
    let reflection = writer.write().map_err(|e| format!("GLSL ES 3.00 cannot do this shader: {e}"))?;

    let slot = |h: naga::Handle<naga::GlobalVariable>| -> Slot {
        let b = module.global_variables[h].binding.as_ref().expect("bound global");
        let binding = copies.get(&(b.group, b.binding)).copied().unwrap_or(b.binding);
        Slot { group: b.group, binding }
    };
    let mut uniforms: Vec<Uniform> = reflection
        .uniforms
        .iter()
        .map(|(h, name)| {
            let s = slot(*h);
            Uniform { name: name.clone(), group: s.group, binding: s.binding }
        })
        .collect();
    uniforms.sort_by(|a, b| (a.group, a.binding).cmp(&(b.group, b.binding)));
    let mut textures: Vec<Texture> = reflection
        .texture_mapping
        .iter()
        .map(|(name, m)| Texture { name: name.clone(), texture: slot(m.texture), sampler: m.sampler.map(slot) })
        .collect();
    textures.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(Response { error: None, glsl: out, uniforms, textures })
}

/// # Safety
/// `ptr` must point to `len` readable bytes (the JSON request).
#[no_mangle]
pub unsafe extern "C" fn rs_translate(ptr: *const u8, len: usize) -> *mut u8 {
    let bytes = std::slice::from_raw_parts(ptr, len);
    let result = serde_json::from_slice::<Request>(bytes).map_err(|e| format!("bad request: {e}")).and_then(|r| translate(&r));
    let response = result.unwrap_or_else(|e| Response { error: Some(e), ..Default::default() });
    let json = serde_json::to_vec(&response).unwrap_or_default();
    let out = rs_alloc(4 + json.len());
    std::ptr::copy_nonoverlapping((json.len() as u32).to_le_bytes().as_ptr(), out, 4);
    std::ptr::copy_nonoverlapping(json.as_ptr(), out.add(4), json.len());
    out
}
