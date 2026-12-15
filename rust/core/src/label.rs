//! Connected-component labelling, a straight port of `labelComponentsEx` in src/engine/lib/track-core.ts.
//! Same raster order, same union rule (the smaller root wins), same f64 sums, so the output is bit-identical.

fn find(parent: &mut [u32], mut a: u32) -> u32 {
    while parent[a as usize] != a {
        let p = parent[a as usize];
        parent[a as usize] = parent[p as usize];
        a = parent[a as usize];
    }
    a
}

fn union(parent: &mut [u32], a: u32, b: u32) {
    let ra = find(parent, a);
    let rb = find(parent, b);
    if ra != rb {
        if ra < rb {
            parent[rb as usize] = ra;
        } else {
            parent[ra as usize] = rb;
        }
    }
}

/// Most components an 8-connected grid can hold: isolated pixels need a gap of one in both directions.
#[no_mangle]
pub extern "C" fn rs_label_max_comps(w: u32, h: u32) -> u32 {
    ((w + 1) / 2) * ((h + 1) / 2) + 1
}

/// Writes the label map (`w*h` i32, root numbers, 0 = none) and one record of 7 f64 per component, in order of
/// first pixel: root, x0, y0, x1, y1, area, sum. `comps_out` must hold at least `max_comps(w, h) * 7` f64.
/// Returns the number of components.
#[no_mangle]
pub unsafe extern "C" fn rs_label_components(rgba: *const u8, w: u32, h: u32, thr: i32, labels_out: *mut i32, comps_out: *mut f64) -> u32 {
    let (w, h) = (w as usize, h as usize);
    let n = w * h;
    let px = std::slice::from_raw_parts(rgba, n * 4);
    let labels = std::slice::from_raw_parts_mut(labels_out, n);
    for l in labels.iter_mut() {
        *l = 0;
    }
    let mut parent: Vec<u32> = Vec::with_capacity(rs_label_max_comps(w as u32, h as u32) as usize + 1);
    parent.push(0);
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            if (px[i * 4] as i32) < thr {
                continue;
            }
            let mut lab: u32 = 0;
            let consider = |j: usize, parent: &mut Vec<u32>, lab: &mut u32| {
                let l = labels[j] as u32;
                if l == 0 {
                    return;
                }
                if *lab == 0 {
                    *lab = l;
                } else if l != *lab {
                    union(parent, *lab, l);
                }
            };
            if x > 0 {
                consider(i - 1, &mut parent, &mut lab);
            }
            if y > 0 {
                consider(i - w, &mut parent, &mut lab);
                if x > 0 {
                    consider(i - w - 1, &mut parent, &mut lab);
                }
                if x < w - 1 {
                    consider(i - w + 1, &mut parent, &mut lab);
                }
            }
            if lab == 0 {
                lab = parent.len() as u32;
                parent.push(lab);
            }
            labels[i] = lab as i32;
        }
    }
    // root -> record index + 1
    let mut slot: Vec<u32> = vec![0; parent.len()];
    let mut count: usize = 0;
    let out = std::slice::from_raw_parts_mut(comps_out, rs_label_max_comps(w as u32, h as u32) as usize * 7);
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            let l = labels[i] as u32;
            if l == 0 {
                continue;
            }
            let r = find(&mut parent, l);
            labels[i] = r as i32;
            let s = slot[r as usize];
            let k;
            if s == 0 {
                count += 1;
                slot[r as usize] = count as u32;
                k = (count - 1) * 7;
                out[k] = r as f64;
                out[k + 1] = x as f64;
                out[k + 2] = y as f64;
                out[k + 3] = x as f64;
                out[k + 4] = y as f64;
                out[k + 5] = 0.0;
                out[k + 6] = 0.0;
            } else {
                k = (s as usize - 1) * 7;
            }
            let xf = x as f64;
            if xf < out[k + 1] {
                out[k + 1] = xf;
            }
            if xf > out[k + 3] {
                out[k + 3] = xf;
            }
            // y only grows in raster order: y0 is the first row seen, y1 the latest
            out[k + 4] = y as f64;
            out[k + 5] += 1.0;
            out[k + 6] += px[i * 4] as f64 / 255.0;
        }
    }
    count as u32
}
