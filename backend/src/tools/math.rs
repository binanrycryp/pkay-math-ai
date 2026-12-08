//! Math tools: `symplex` (symbolic ops), `scioxide-rootfind` (numeric roots),
//! `thales` (step-by-step LaTeX), `plot_function` (plot spec for the UI).

use serde_json::{json, Value};

use super::ToolOutput;
use crate::error::{AppError, AppResult};
use crate::expr::{eval_at_x, parse, round12, Expr};

fn arg_str<'a>(args: &'a Value, key: &str) -> AppResult<&'a str> {
    args.get(key)
        .and_then(|v| v.as_str())
        .ok_or_else(|| AppError::BadRequest(format!("`{key}` must be a string")))
}

fn arg_f64(args: &Value, key: &str, default: f64) -> f64 {
    args.get(key).and_then(|v| v.as_f64()).unwrap_or(default)
}

fn parse_expr(src: &str) -> AppResult<Expr> {
    parse(src).map_err(|e| AppError::BadRequest(format!("cannot parse `{src}`: {e}")))
}

fn fmt(x: f64) -> String {
    let r = round12(x);
    if (r.fract()).abs() < 1e-12 {
        format!("{}", r as i64)
    } else {
        format!("{r:.6}")
    }
}

/// Analytic roots for degree 1 and 2, numeric scan otherwise.
fn solve_roots(expr: &Expr, var: &str) -> Vec<f64> {
    if let Some(c) = expr.poly_coeffs(var) {
        let degree = c
            .iter()
            .rposition(|x| x.abs() > 1e-12)
            .map(|i| i + 1)
            .unwrap_or(0);
        match degree {
            0 => vec![],
            1 => vec![-c[0] / c[1]],
            2 => {
                let (a, b, cc) = (c[2], c[1], c[0]);
                let disc = b * b - 4.0 * a * cc;
                if disc < 0.0 {
                    vec![]
                } else if disc.abs() < 1e-12 {
                    vec![-b / (2.0 * a)]
                } else {
                    let s = disc.sqrt();
                    vec![(-b - s) / (2.0 * a), (-b + s) / (2.0 * a)]
                }
            }
            _ => numeric_roots(expr, -50.0, 50.0, 2000),
        }
    } else {
        numeric_roots(expr, -50.0, 50.0, 2000)
    }
}

fn numeric_roots(expr: &Expr, a: f64, b: f64, steps: usize) -> Vec<f64> {
    let mut roots = Vec::new();
    let mut prev_x = a;
    let mut prev = match eval_at_x(expr, a) {
        Ok(v) => v,
        Err(_) => return roots,
    };
    for i in 1..=steps {
        let x = a + (b - a) * (i as f64) / (steps as f64);
        let Ok(y) = eval_at_x(expr, x) else {
            prev_x = x;
            prev = f64::NAN;
            continue;
        };
        if prev.is_finite() && y.is_finite() {
            if prev == 0.0 {
                roots.push(prev_x);
            } else if prev * y < 0.0 {
                if let Some((r, _)) = bisect(expr, prev_x, x, 1e-12, 200) {
                    roots.push(r);
                }
            }
        }
        prev_x = x;
        prev = y;
    }
    roots.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    roots.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
    roots
}

fn bisect(expr: &Expr, mut a: f64, mut b: f64, tol: f64, max_iter: usize) -> Option<(f64, usize)> {
    let mut fa = eval_at_x(expr, a).ok()?;
    let fb = eval_at_x(expr, b).ok()?;
    if fa == 0.0 {
        return Some((a, 0));
    }
    if fb == 0.0 {
        return Some((b, 0));
    }
    if fa * fb > 0.0 {
        return None;
    }
    for iter in 0..max_iter {
        let mid = 0.5 * (a + b);
        let fm = eval_at_x(expr, mid).ok()?;
        if fm.abs() < tol || (b - a).abs() < tol {
            return Some((mid, iter + 1));
        }
        if fa * fm < 0.0 {
            b = mid;
        } else {
            a = mid;
            fa = fm;
        }
    }
    Some((0.5 * (a + b), max_iter))
}

// ------------------------------------------------------------------- symplex ---

pub fn symplex(args: &Value) -> AppResult<ToolOutput> {
    let op = arg_str(args, "op")?;
    let src = arg_str(args, "expr")?;
    let var = args.get("var").and_then(|v| v.as_str()).unwrap_or("x");
    let expr = parse_expr(src)?;

    match op {
        "derivative" => {
            let d = expr.diff(var).simplify();
            Ok(ToolOutput::text(format!(
                "symplex derivative\nexpr: {src}\nvar: {var}\nresult: {}\nLaTeX: {}",
                d.to_string_pretty(),
                d.to_latex()
            ))
            .with_display(json!({ "kind": "latex", "latex": d.to_latex() })))
        }
        "simplify" => {
            let s = expr.simplify();
            Ok(ToolOutput::text(format!(
                "symplex simplify\nexpr: {src}\nresult: {}\nLaTeX: {}",
                s.to_string_pretty(),
                s.to_latex()
            ))
            .with_display(json!({ "kind": "latex", "latex": s.to_latex() })))
        }
        "solve" => {
            let roots = solve_roots(&expr, var);
            let latex = if roots.is_empty() {
                format!("{}{} \\in \\varnothing", var, "")
            } else {
                roots
                    .iter()
                    .map(|r| format!("{var} = {}", fmt(*r)))
                    .collect::<Vec<_>>()
                    .join(", \\; ")
            };
            Ok(ToolOutput::text(format!(
                "symplex solve\nexpr: {src}\nroots: {:?}\nLaTeX: {}",
                roots.iter().map(|r| round12(*r)).collect::<Vec<_>>(),
                latex
            ))
            .with_display(json!({ "kind": "roots", "roots": roots, "latex": latex })))
        }
        "integrate" => {
            // polynomial -> antiderivative; otherwise definite integral if bounds given
            if let Some(c) = expr.poly_coeffs(var) {
                let anti: Vec<String> = c
                    .iter()
                    .enumerate()
                    .map(|(i, k)| format!("{}x^{{{}}}", fmt(k / ((i + 1) as f64)), i + 1))
                    .collect();
                let latex = format!("\\int {} \\, d{} = {} + C", expr.to_latex(), var, anti.join(" + "));
                Ok(ToolOutput::text(format!(
                    "symplex integrate (polynomial)\nexpr: {src}\nLaTeX: {latex}"
                ))
                .with_display(json!({ "kind": "latex", "latex": latex })))
            } else {
                let (a, b) = (arg_f64(args, "a", 0.0), arg_f64(args, "b", 1.0));
                let n = 2000;
                let h = (b - a) / n as f64;
                let mut sum = 0.0;
                for i in 1..n {
                    let x = a + h * i as f64;
                    let y = eval_at_x(&expr, x).unwrap_or(0.0);
                    sum += if i % 2 == 1 { 4.0 * y } else { 2.0 * y };
                }
                let fa = eval_at_x(&expr, a).unwrap_or(0.0);
                let fb = eval_at_x(&expr, b).unwrap_or(0.0);
                let value = h / 3.0 * (fa + sum + fb);
                let latex = format!(
                    "\\int_{{{}}}^{{{}}} {} \\, dx \\approx {}",
                    fmt(a),
                    fmt(b),
                    expr.to_latex(),
                    fmt(round12(value))
                );
                Ok(ToolOutput::text(format!(
                    "symplex integrate (numeric Simpson, n={n})\nexpr: {src}\n[a,b]=[{},{}]\nvalue: {}\nLaTeX: {latex}",
                    fmt(a),
                    fmt(b),
                    fmt(round12(value))
                ))
                .with_display(json!({ "kind": "value", "value": round12(value), "latex": latex })))
            }
        }
        other => Err(AppError::BadRequest(format!("unsupported op `{other}`"))),
    }
}

// ------------------------------------------------------------ scioxide-rootfind ---

pub fn rootfind(args: &Value) -> AppResult<ToolOutput> {
    let src = arg_str(args, "expr")?;
    let a = args
        .get("a")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| AppError::BadRequest("`a` must be a number".into()))?;
    let b = args
        .get("b")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| AppError::BadRequest("`b` must be a number".into()))?;
    if !(a < b) {
        return Err(AppError::BadRequest("require a < b".into()));
    }
    let method = args
        .get("method")
        .and_then(|v| v.as_str())
        .unwrap_or("bisection");
    let expr = parse_expr(src)?;

    let (root, iters) = match method {
        "newton" => {
            let d = expr.diff("x").simplify();
            let mut x = 0.5 * (a + b);
            let mut it = 0usize;
            for i in 0..100 {
                it = i + 1;
                let fx = eval_at_x(&expr, x).map_err(|e| AppError::BadRequest(e))?;
                let dfx = eval_at_x(&d, x).map_err(|e| AppError::BadRequest(e))?;
                if dfx.abs() < 1e-14 {
                    break;
                }
                let next = x - fx / dfx;
                if !(a - 1.0..=b + 1.0).contains(&next) {
                    break;
                }
                if (next - x).abs() < 1e-12 {
                    x = next;
                    break;
                }
                x = next;
            }
            (x, it)
        }
        _ => bisect(&expr, a, b, 1e-12, 200)
            .ok_or_else(|| AppError::BadRequest("no sign change on [a,b]".into()))?,
    };

    Ok(ToolOutput::text(format!(
        "scioxide-rootfind ({method})\nexpr: {src}\ninterval: [{},{}]\nroot: {}\niterations: {iters}\nLaTeX: x \\approx {}",
        fmt(a),
        fmt(b),
        fmt(round12(root)),
        fmt(round12(root))
    ))
    .with_display(json!({
        "kind": "roots",
        "roots": [root],
        "method": method,
        "iterations": iters,
        "latex": format!("x \\approx {}", fmt(round12(root)))
    })))
}

// --------------------------------------------------------------------- thales ---

pub fn thales(args: &Value) -> AppResult<ToolOutput> {
    let op = arg_str(args, "op")?;
    let src = arg_str(args, "expr")?;
    let expr = parse_expr(src)?;

    let mut steps: Vec<Value> = Vec::new();
    match op {
        "derivative" => {
            let d = expr.diff("x");
            let simple = d.clone().simplify();
            steps.push(json!({
                "description": "សរសេរអនុគមន៍ដែលត្រូវដេរីវេ",
                "latex": format!("f(x) = {}", expr.to_latex())
            }));
            steps.push(json!({
                "description": "អនុវត្តវិធានដេរីវេ (ផលបូក ផលគុណ ចតុភាគ)",
                "latex": format!("f'(x) = {}", d.to_latex())
            }));
            steps.push(json!({
                "description": "សម្រួលលទ្ធផល",
                "latex": format!("f'(x) = {}", simple.to_latex())
            }));
            Ok(ToolOutput::text(format!(
                "thales derivative\nexpr: {src}\nfinal: {}\nLaTeX: {}",
                simple.to_string_pretty(),
                simple.to_latex()
            ))
            .with_display(json!({ "kind": "steps", "steps": steps })))
        }
        "solve" => {
            let roots = solve_roots(&expr, "x");
            steps.push(json!({
                "description": "សរសេរសមីការក្នុងទម្រង់ស្តង់ដារ",
                "latex": format!("{} = 0", expr.to_latex())
            }));
            if let Some(c) = expr.poly_coeffs("x") {
                steps.push(json!({
                    "description": "កំណត់មេគុណ",
                    "latex": format!("a = {}, \\; b = {}, \\; c = {}",
                        c.get(2).copied().unwrap_or(0.0),
                        c.get(1).copied().unwrap_or(0.0),
                        c.first().copied().unwrap_or(0.0))
                }));
            }
            if roots.is_empty() {
                steps.push(json!({
                    "description": "មិនមានឫសពិត",
                    "latex": "x \\in \\varnothing"
                }));
            } else {
                steps.push(json!({
                    "description": "ដោះស្រាយ និងទទួលបានឫស",
                    "latex": roots.iter().map(|r| format!("x = {}", fmt(*r))).collect::<Vec<_>>().join(", \\; ")
                }));
            }
            Ok(ToolOutput::text(format!(
                "thales solve\nexpr: {src}\nroots: {:?}",
                roots.iter().map(|r| round12(*r)).collect::<Vec<_>>()
            ))
            .with_display(json!({ "kind": "steps", "steps": steps })))
        }
        other => Err(AppError::BadRequest(format!("unsupported op `{other}`"))),
    }
}

// -------------------------------------------------------------- plot_function ---

pub fn plot_function(args: &Value) -> AppResult<ToolOutput> {
    let src = arg_str(args, "expr")?;
    let xmin = arg_f64(args, "xmin", -10.0);
    let xmax = arg_f64(args, "xmax", 10.0);
    if !(xmin < xmax) {
        return Err(AppError::BadRequest("require xmin < xmax".into()));
    }
    let samples = args
        .get("samples")
        .and_then(|v| v.as_u64())
        .unwrap_or(200)
        .clamp(20, 1000) as usize;

    let expr = parse_expr(src)?;
    let mut points: Vec<[f64; 2]> = Vec::with_capacity(samples);
    for i in 0..samples {
        let x = xmin + (xmax - xmin) * (i as f64) / ((samples - 1) as f64);
        if let Ok(y) = eval_at_x(&expr, x) {
            if y.abs() < 1e6 {
                points.push([round12(x), round12(y)]);
            }
        }
    }

    Ok(ToolOutput::text(format!(
        "plot_function\nexpr: {src}\ndomain: [{},{}]\nsamples: {}",
        fmt(xmin),
        fmt(xmax),
        points.len()
    ))
    .with_display(json!({
        "kind": "plot",
        "spec": { "expr": src, "xmin": xmin, "xmax": xmax, "points": points }
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derivative_tool() {
        let out = super::symplex(&json!({"op":"derivative","expr":"x^2+3*x"})).unwrap();
        let latex = out.display.unwrap()["latex"].as_str().unwrap().to_string();
        assert_eq!(latex, r"2\cdot x + 3");
    }

    #[test]
    fn solve_quadratic() {
        let out = super::symplex(&json!({"op":"solve","expr":"x^2-4"})).unwrap();
        assert!(out.content.contains("2"));
    }

    #[test]
    fn rootfind_brackets() {
        let out = super::rootfind(&json!({"expr":"x^2-2","a":0,"b":2})).unwrap();
        assert!(out.content.contains("1.41"));
    }

    #[test]
    fn plot_returns_points() {
        let out = super::plot_function(&json!({"expr":"sin(x)","xmin":0,"xmax":6.283})).unwrap();
        let d = out.display.unwrap();
        assert!(d["spec"]["points"].as_array().unwrap().len() > 100);
    }
}
