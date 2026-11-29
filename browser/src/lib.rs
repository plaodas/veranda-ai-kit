mod ops;

use ops::{add, attention, attention_grad, gelu, gelu_slope, layer_norm, linear, linear_grad,
          norm_grad, softmax, Norm, HIDDEN, WIDTH};
use std::{cell::RefCell, ops::Range};

const MAX_CONTEXT: usize = 64;
const MAX_BATCH: usize = 8;

struct Layout {
    tokens: Range<usize>,
    positions: Range<usize>,
    attention_norm: Range<usize>,
    qkv: Range<usize>,
    attention_output: Range<usize>,
    mlp_norm: Range<usize>,
    up: Range<usize>,
    down: Range<usize>,
    final_norm: Range<usize>,
}

impl Layout {
    fn new(vocabulary: usize, context: usize) -> Self {
        let mut offset = 0;
        let mut next = |size| {
            let start = offset;
            offset += size;
            start..offset
        };
        Self {
            tokens: next(vocabulary * WIDTH),
            positions: next(context * WIDTH),
            attention_norm: next(2 * WIDTH),
            qkv: next(3 * WIDTH * WIDTH),
            attention_output: next(WIDTH * WIDTH),
            mlp_norm: next(2 * WIDTH),
            up: next(HIDDEN * WIDTH),
            down: next(WIDTH * HIDDEN),
            final_norm: next(2 * WIDTH),
        }
    }
}

struct Tape {
    first: Norm,
    qkv: Vec<f32>,
    attended: Vec<f32>,
    attention_weights: Vec<f32>,
    second: Norm,
    mlp_input: Vec<f32>,
    mlp_hidden: Vec<f32>,
    last: Norm,
    logits: Vec<f32>,
}

struct Engine {
    vocabulary: usize,
    context: usize,
    layout: Layout,
    params: Vec<f32>,
    gradients: Vec<f32>,
    first_moment: Vec<f32>,
    second_moment: Vec<f32>,
    input: Vec<u32>,
    targets: Vec<u32>,
    logits: Vec<f32>,
    step: u32,
    has_gradient: bool,
}

impl Engine {
    fn new(vocabulary: usize, context: usize) -> Self {
        let layout = Layout::new(vocabulary, context);
        let count = layout.final_norm.end;
        let rows = MAX_BATCH * context;
        Self {
            vocabulary, context, layout,
            params: vec![0.; count],
            gradients: vec![0.; count],
            first_moment: vec![0.; count],
            second_moment: vec![0.; count],
            input: vec![0; rows],
            targets: vec![0; rows],
            logits: vec![0.; rows * vocabulary],
            step: 0,
            has_gradient: false,
        }
    }

    fn initialize(&mut self, mut state: u32) {
        if state == 0 { state = 1; }
        let mut uniform = || {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            (state as f64 + 0.5) / 4294967296.0
        };
        for pair in self.params.chunks_exact_mut(2) {
            let radius = (-2. * uniform().ln()).sqrt() * 0.02;
            let angle = std::f64::consts::TAU * uniform();
            pair[0] = (radius * angle.cos()) as f32;
            pair[1] = (radius * angle.sin()) as f32;
        }
        for norm in [&self.layout.attention_norm, &self.layout.mlp_norm, &self.layout.final_norm] {
            self.params[norm.start..][..WIDTH].fill(1.);
            self.params[norm.start + WIDTH..norm.end].fill(0.);
        }
        self.first_moment.fill(0.);
        self.second_moment.fill(0.);
        self.step = 0;
        self.has_gradient = false;
    }

    fn norm(&self, x: &[f32], span: &Range<usize>) -> Norm {
        let (scale, bias) = self.params[span.clone()].split_at(WIDTH);
        layer_norm(x, scale, bias)
    }

    fn tape(&self, batch: usize, length: usize) -> Tape {
        let p = &self.params;
        let l = &self.layout;
        let mut x = Vec::with_capacity(batch * length * WIDTH);
        for (row, &token) in self.input[..batch * length].iter().enumerate() {
            let t = l.tokens.start + token as usize * WIDTH;
            let pos = l.positions.start + row % length * WIDTH;
            for i in 0..WIDTH {
                x.push(p[t + i] + p[pos + i]);
            }
        }
        let first = self.norm(&x, &l.attention_norm);
        let qkv = linear(&first.y, &p[l.qkv.clone()], WIDTH);
        let (attended, attention_weights) = attention(&qkv, batch, length);
        let after_attention = add(&x, &linear(&attended, &p[l.attention_output.clone()], WIDTH));
        let second = self.norm(&after_attention, &l.mlp_norm);
        let mlp_input = linear(&second.y, &p[l.up.clone()], WIDTH);
        let mlp_hidden: Vec<f32> = mlp_input.iter().copied().map(gelu).collect();
        let after_mlp = add(&after_attention, &linear(&mlp_hidden, &p[l.down.clone()], HIDDEN));
        let last = self.norm(&after_mlp, &l.final_norm);
        let logits = linear(&last.y, &p[l.tokens.clone()], WIDTH);
        Tape { first, qkv, attended, attention_weights, second, mlp_input, mlp_hidden, last, logits }
    }

    fn valid(&self, batch: usize, length: usize) -> bool {
        batch > 0 && batch <= MAX_BATCH && length > 0 && length <= self.context
            && self.input[..batch * length].iter().all(|&t| (t as usize) < self.vocabulary)
    }

    fn forward(&mut self, b: usize, t: usize) -> bool {
        if !self.valid(b, t) { return false; }
        let tape = self.tape(b, t);
        self.logits[..tape.logits.len()].copy_from_slice(&tape.logits);
        true
    }

    fn backward(&mut self, b: usize, t: usize) -> f32 {
        self.has_gradient = false;
        if !self.valid(b, t) || self.targets[..b * t].iter().any(|&y| y as usize >= self.vocabulary) {
            return f32::NAN;
        }
        let tape = self.tape(b, t);
        self.logits[..tape.logits.len()].copy_from_slice(&tape.logits);
        let mut delta = tape.logits;
        let mut loss = 0.0;
        let scale = ((b * t) as f32).recip();
        for ((row, raw), &target) in delta.chunks_exact_mut(self.vocabulary)
            .zip(self.logits.chunks_exact(self.vocabulary)).zip(&self.targets[..b * t]) {
            let target = target as usize;
            let (max, total) = softmax(row);
            loss += (max - raw[target] + total.ln()) as f64;
            row[target] -= 1.;
            row.iter_mut().for_each(|x| *x *= scale);
        }

        let p = &self.params;
        let l = &self.layout;
        let g = &mut self.gradients;
        g.fill(0.);
        let dl = linear_grad(&tape.last.y, &p[l.tokens.clone()], &delta, &mut g[l.tokens.clone()], WIDTH);
        let d2 = norm_grad(&tape.last, &p[l.final_norm.clone()], &dl, &mut g[l.final_norm.clone()]);
        let mut d_mlp = linear_grad(&tape.mlp_hidden, &p[l.down.clone()], &d2, &mut g[l.down.clone()], HIDDEN);
        for (delta, &x) in d_mlp.iter_mut().zip(&tape.mlp_input) {
            *delta *= gelu_slope(x);
        }
        let d_norm2 = linear_grad(&tape.second.y, &p[l.up.clone()], &d_mlp, &mut g[l.up.clone()], WIDTH);
        let d1 = add(&d2, &norm_grad(&tape.second, &p[l.mlp_norm.clone()], &d_norm2, &mut g[l.mlp_norm.clone()]));
        let d_attention = linear_grad(&tape.attended, &p[l.attention_output.clone()], &d1,
                                      &mut g[l.attention_output.clone()], WIDTH);
        let d_qkv = attention_grad(&tape.qkv, &tape.attention_weights, &d_attention, b, t);
        let d_norm1 = linear_grad(&tape.first.y, &p[l.qkv.clone()], &d_qkv, &mut g[l.qkv.clone()], WIDTH);
        let dx = add(&d1, &norm_grad(&tape.first, &p[l.attention_norm.clone()], &d_norm1,
                                    &mut g[l.attention_norm.clone()]));
        for (row, (&token, dx)) in self.input[..b * t].iter().zip(dx.chunks_exact(WIDTH)).enumerate() {
            let token = l.tokens.start + token as usize * WIDTH;
            let pos = l.positions.start + row % t * WIDTH;
            for i in 0..WIDTH {
                g[token + i] += dx[i];
                g[pos + i] += dx[i];
            }
        }

        let result = (loss / (b * t) as f64) as f32;
        self.has_gradient = result.is_finite() && g.iter().all(|x| x.is_finite());
        result
    }

    fn update(&mut self) -> bool {
        if !self.has_gradient || self.step >= 1_000_000 { return false; }
        self.has_gradient = false;
        self.step += 1;
        let norm = self.gradients.iter().map(|&v| (v as f64).powi(2)).sum::<f64>().sqrt();
        let clip = (1.0 / (norm + 1e-6)).min(1.) as f32;
        let m_bias = (1. - 0.9_f64.powi(self.step as i32)) as f32;
        let v_bias = (1. - 0.95_f64.powi(self.step as i32)).sqrt() as f32;
        let lr = 3e-4_f32;
        for i in 0..self.params.len() {
            let g = self.gradients[i] * clip;
            let m = &mut self.first_moment[i];
            let v = &mut self.second_moment[i];
            *m += (g - *m) * 0.1_f32;
            *v = *v * 0.95_f32 + 0.05_f32 * g * g;
            self.params[i] *= 1. - lr * 0.01;
            self.params[i] -= (lr / m_bias) * *m / (v.sqrt() / v_bias + 1e-8);
        }
        true
    }
}

thread_local! {
    static ENGINE: RefCell<Option<Engine>> = const { RefCell::new(None) };
}

fn with_engine<T: Default>(f: impl FnOnce(&mut Engine) -> T) -> T {
    ENGINE.with(|slot| slot.borrow_mut().as_mut().map(f).unwrap_or_default())
}

#[no_mangle]
pub extern "C" fn configure(vocabulary: usize, context: usize) -> bool {
    if !(3..=4096).contains(&vocabulary) || !(1..=MAX_CONTEXT).contains(&context) { return false; }
    ENGINE.with(|slot| *slot.borrow_mut() = Some(Engine::new(vocabulary, context)));
    true
}

#[no_mangle] pub extern "C" fn initialize(seed: u32) { with_engine(|e| e.initialize(seed)); }
#[no_mangle] pub extern "C" fn parameter_count() -> usize { with_engine(|e| e.params.len()) }
#[no_mangle] pub extern "C" fn params_ptr() -> usize { with_engine(|e| e.params.as_mut_ptr() as usize) }
#[no_mangle] pub extern "C" fn gradients_ptr() -> usize { with_engine(|e| e.gradients.as_ptr() as usize) }
#[no_mangle] pub extern "C" fn first_ptr() -> usize { with_engine(|e| e.first_moment.as_mut_ptr() as usize) }
#[no_mangle] pub extern "C" fn second_ptr() -> usize { with_engine(|e| e.second_moment.as_mut_ptr() as usize) }
#[no_mangle] pub extern "C" fn input_ptr() -> usize { with_engine(|e| e.input.as_mut_ptr() as usize) }
#[no_mangle] pub extern "C" fn targets_ptr() -> usize { with_engine(|e| e.targets.as_mut_ptr() as usize) }
#[no_mangle] pub extern "C" fn logits_ptr() -> usize { with_engine(|e| e.logits.as_ptr() as usize) }
#[no_mangle] pub extern "C" fn step_count() -> u32 { with_engine(|e| e.step) }
#[no_mangle] pub extern "C" fn set_step(step: u32) -> bool {
    if step > 1_000_000 { return false; }
    with_engine(|e| { e.step = step; e.has_gradient = false; true })
}
#[no_mangle] pub extern "C" fn forward(b: usize, t: usize) -> bool { with_engine(|e| e.forward(b, t)) }
#[no_mangle] pub extern "C" fn backward(b: usize, t: usize) -> f32 {
    ENGINE.with(|slot| slot.borrow_mut().as_mut().map(|e| e.backward(b, t)).unwrap_or(f32::NAN))
}
#[no_mangle] pub extern "C" fn update() -> bool { with_engine(Engine::update) }
