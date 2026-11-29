pub const WIDTH: usize = 40;
pub const HEADS: usize = 4;
pub const HIDDEN: usize = 4 * WIDTH;

pub fn dot(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(&x, &y)| x * y).sum()
}

pub fn linear(x: &[f32], w: &[f32], input: usize) -> Vec<f32> {
    let mut y = Vec::with_capacity(x.len() / input * (w.len() / input));
    for row in x.chunks_exact(input) {
        for weights in w.chunks_exact(input) {
            y.push(dot(row, weights));
        }
    }
    y
}

pub fn linear_grad(x: &[f32], w: &[f32], dy: &[f32], dw: &mut [f32], input: usize) -> Vec<f32> {
    let mut dx = vec![0.; x.len()];
    for ((row, dx), dy) in x
        .chunks_exact(input)
        .zip(dx.chunks_exact_mut(input))
        .zip(dy.chunks_exact(w.len() / input))
    {
        for ((&delta, w), dw) in dy
            .iter()
            .zip(w.chunks_exact(input))
            .zip(dw.chunks_exact_mut(input))
        {
            for i in 0..input {
                dx[i] += delta * w[i];
                dw[i] += delta * row[i];
            }
        }
    }
    dx
}

pub struct Norm {
    pub y: Vec<f32>,
    normalized: Vec<f32>,
    inverse_std: Vec<f32>,
}

pub fn layer_norm(x: &[f32], scale: &[f32], bias: &[f32]) -> Norm {
    let mut normalized = Vec::with_capacity(x.len());
    let mut y = Vec::with_capacity(x.len());
    let mut inverse_std = Vec::with_capacity(x.len() / WIDTH);
    for row in x.chunks_exact(WIDTH) {
        let mean = row.iter().sum::<f32>() / WIDTH as f32;
        let var = row.iter().map(|v| (v - mean).powi(2)).sum::<f32>() / WIDTH as f32;
        let inverse = (var + 1e-5).sqrt().recip();
        inverse_std.push(inverse);
        for i in 0..WIDTH {
            let n = (row[i] - mean) * inverse;
            normalized.push(n);
            y.push(n * scale[i] + bias[i]);
        }
    }
    Norm { y, normalized, inverse_std }
}

pub fn norm_grad(norm: &Norm, scale: &[f32], dy: &[f32], dp: &mut [f32]) -> Vec<f32> {
    let (dw, db) = dp.split_at_mut(WIDTH);
    let mut dx = vec![0.; dy.len()];
    for (r, dy) in dy.chunks_exact(WIDTH).enumerate() {
        let n = &norm.normalized[r * WIDTH..][..WIDTH];
        let mut a = 0.;
        let mut b = 0.;
        for i in 0..WIDTH {
            let d = dy[i] * scale[i];
            a += d;
            b += d * n[i];
            dw[i] += dy[i] * n[i];
            db[i] += dy[i];
        }
        for i in 0..WIDTH {
            dx[r * WIDTH + i] =
                norm.inverse_std[r] * (dy[i] * scale[i] - (a + n[i] * b) / WIDTH as f32);
        }
    }
    dx
}

pub fn add(x: &[f32], y: &[f32]) -> Vec<f32> {
    x.iter().zip(y).map(|(a, b)| a + b).collect()
}

fn normal_cdf(x: f32) -> f32 {
    // Abramowitz & Stegun 7.1.26 for erf; its absolute error is about 1.5e-7.
    let z = (x as f64).abs() * std::f64::consts::FRAC_1_SQRT_2;
    let t = (1.0 + 0.3275911 * z).recip();
    let tail = (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t
        - 0.284496736) * t + 0.254829592) * t) * (-z * z).exp() * 0.5;
    if x < 0. { tail as f32 } else { (1.0 - tail) as f32 }
}

pub fn gelu(x: f32) -> f32 {
    x * normal_cdf(x)
}

pub fn gelu_slope(x: f32) -> f32 {
    normal_cdf(x) + x * 0.3989422804 * (-0.5 * x * x).exp()
}

pub fn attention(qkv: &[f32], batch: usize, length: usize) -> (Vec<f32>, Vec<f32>) {
    let depth = WIDTH / HEADS;
    let scale = (depth as f32).sqrt().recip();
    let mut weights = vec![0.; batch * HEADS * length * length];
    let mut output = vec![0.; batch * length * WIDTH];
    for b in 0..batch {
        for h in 0..HEADS {
            let channel = h * depth;
            for t in 0..length {
                let q = (b * length + t) * 3 * WIDTH + channel;
                let row = ((b * HEADS + h) * length + t) * length;
                let p = &mut weights[row..][..t + 1];
                for (s, value) in p.iter_mut().enumerate() {
                    let k = (b * length + s) * 3 * WIDTH + WIDTH + channel;
                    *value = scale * dot(&qkv[q..][..depth], &qkv[k..][..depth]);
                }
                softmax(p);
                for (s, &p) in p.iter().enumerate() {
                    let v = (b * length + s) * 3 * WIDTH + 2 * WIDTH + channel;
                    let out = (b * length + t) * WIDTH + channel;
                    for i in 0..depth {
                        output[out + i] += p * qkv[v + i];
                    }
                }
            }
        }
    }
    (output, weights)
}

pub fn attention_grad(
    qkv: &[f32], weights: &[f32], dy: &[f32], batch: usize, length: usize,
) -> Vec<f32> {
    let depth = WIDTH / HEADS;
    let scale = (depth as f32).sqrt().recip();
    let mut dx = vec![0.; qkv.len()];
    let mut dp = vec![0.; length];
    for b in 0..batch {
        for h in 0..HEADS {
            let channel = h * depth;
            for t in 0..length {
                let q = (b * length + t) * 3 * WIDTH + channel;
                let out = (b * length + t) * WIDTH + channel;
                let row = ((b * HEADS + h) * length + t) * length;
                let p = &weights[row..][..t + 1];
                for (s, &p) in p.iter().enumerate() {
                    let v = (b * length + s) * 3 * WIDTH + 2 * WIDTH + channel;
                    dp[s] = dot(&dy[out..][..depth], &qkv[v..][..depth]);
                    for i in 0..depth {
                        dx[v + i] += p * dy[out + i];
                    }
                }
                let weighted = dot(p, &dp[..t + 1]);
                for (s, &p) in p.iter().enumerate() {
                    let k = (b * length + s) * 3 * WIDTH + WIDTH + channel;
                    let delta = scale * p * (dp[s] - weighted);
                    for i in 0..depth {
                        dx[q + i] += delta * qkv[k + i];
                        dx[k + i] += delta * qkv[q + i];
                    }
                }
            }
        }
    }
    dx
}

pub fn softmax(row: &mut [f32]) -> (f32, f32) {
    let max = row.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let mut total = 0.;
    for value in row.iter_mut() {
        *value = (*value - max).exp();
        total += *value;
    }
    for value in row {
        *value /= total;
    }
    (max, total)
}
