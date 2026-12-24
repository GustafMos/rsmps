//! WGSL keeps textures and samplers apart; GLSL ES 3.00 has one uniform for the pair. A texture that is sampled through two
//! samplers gets a copy of its declaration per extra sampler (with a made-up binding that maps back to the real one).
//! Also follows textures handed to functions.

use naga::{Expression, Function, GlobalVariable, Handle, Module, ResourceBinding, Statement};
use std::collections::{HashMap, HashSet};

/// Made-up bindings start here: real projects never come near.
const FAKE: u32 = 10_000;

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Ref {
    Global(Handle<GlobalVariable>),
    Arg(u32),
}

/// Where a texture and a sampler meet: in function `f`, expression `at` names the texture (only for global textures).
#[derive(Clone, Copy)]
struct Site {
    function: usize,
    at: Handle<Expression>,
    image: Handle<GlobalVariable>,
    sampler: Handle<GlobalVariable>,
}

fn resolve(f: &Function, h: Handle<Expression>) -> Option<Ref> {
    match f.expressions[h] {
        Expression::GlobalVariable(g) => Some(Ref::Global(g)),
        Expression::FunctionArgument(i) => Some(Ref::Arg(i)),
        _ => None,
    }
}

fn calls<'a>(block: &'a naga::Block, out: &mut Vec<(Handle<Function>, &'a [Handle<Expression>])>) {
    for s in block.iter() {
        match s {
            Statement::Call { function, arguments, .. } => out.push((*function, arguments)),
            Statement::Block(b) => calls(b, out),
            Statement::If { accept, reject, .. } => {
                calls(accept, out);
                calls(reject, out);
            }
            Statement::Switch { cases, .. } => cases.iter().for_each(|c| calls(&c.body, out)),
            Statement::Loop { body, continuing, .. } => {
                calls(body, out);
                calls(continuing, out);
            }
            _ => {}
        }
    }
}

/// Returns (group, made-up binding) -> the real binding.
pub fn split_samplers(module: &mut Module) -> HashMap<(u32, u32), u32> {
    // Callees come before callers in the arena; entry points come last.
    let count = module.functions.len();
    let total = count + module.entry_points.len();
    // per function: (image ref, sampler ref) pairs that involve an argument, for its callers
    let mut open: Vec<HashSet<(Ref, Ref)>> = vec![HashSet::new(); total];
    let mut sites: Vec<Site> = Vec::new();
    let handles: Vec<Handle<Function>> = module.functions.iter().map(|(h, _)| h).collect();
    for i in 0..total {
        let f = if i < count { &module.functions[handles[i]] } else { &module.entry_points[i - count].function };
        let mut found = HashSet::new();
        for (_, e) in f.expressions.iter() {
            if let Expression::ImageSample { image, sampler, .. } = *e {
                match (resolve(f, image), resolve(f, sampler)) {
                    (Some(Ref::Global(g)), Some(Ref::Global(s))) => sites.push(Site { function: i, at: image, image: g, sampler: s }),
                    (Some(a), Some(b)) => {
                        found.insert((a, b));
                    }
                    _ => {}
                }
            }
        }
        let mut list = Vec::new();
        calls(&f.body, &mut list);
        for (callee, args) in list {
            let ci = callee.index();
            for &(img, smp) in open[ci].iter() {
                let through = |r: Ref| match r {
                    Ref::Global(g) => Some((Ref::Global(g), None)),
                    Ref::Arg(a) => args.get(a as usize).and_then(|&x| resolve(f, x).map(|r| (r, Some(x)))),
                };
                let (Some((a, at)), Some((b, _))) = (through(img), through(smp)) else { continue };
                match (a, b, at) {
                    (Ref::Global(g), Ref::Global(s), Some(at)) => sites.push(Site { function: i, at, image: g, sampler: s }),
                    (Ref::Global(_), Ref::Global(_), None) => {}
                    _ => {
                        found.insert((a, b));
                    }
                }
            }
        }
        open[i] = found;
    }

    let mut first: HashMap<Handle<GlobalVariable>, Handle<GlobalVariable>> = HashMap::new();
    let mut copy: HashMap<(Handle<GlobalVariable>, Handle<GlobalVariable>), Handle<GlobalVariable>> = HashMap::new();
    let mut fake = HashMap::new();
    let mut next = FAKE;
    for site in sites {
        let keep = *first.entry(site.image).or_insert(site.sampler);
        if keep == site.sampler {
            continue;
        }
        let target = match copy.get(&(site.image, site.sampler)) {
            Some(t) => *t,
            None => {
                let mut var = module.global_variables[site.image].clone();
                let Some(binding) = var.binding else { continue };
                next += 1;
                fake.insert((binding.group, next), binding.binding);
                var.binding = Some(ResourceBinding { group: binding.group, binding: next });
                var.name = var.name.map(|n| format!("{n}_s{}", next - FAKE));
                let span = module.global_variables.get_span(site.image);
                let t = module.global_variables.append(var, span);
                copy.insert((site.image, site.sampler), t);
                t
            }
        };
        let f = if site.function < count { &mut module.functions[handles[site.function]] } else { &mut module.entry_points[site.function - count].function };
        f.expressions[site.at] = Expression::GlobalVariable(target);
    }
    fake
}
