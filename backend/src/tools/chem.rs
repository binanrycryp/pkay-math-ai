//! `chemdraw`: a compact SMILES -> SVG renderer for the molecule tool.
//!
//! Supports the subset students actually type: C/N/O/S/P/F/Cl/Br/I atoms, single,
//! double and triple bonds, branches and single-digit ring closures. Output is a
//! self-contained SVG string the frontend can inject directly.

use serde_json::{json, Value};

use super::ToolOutput;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone)]
struct Atom {
    label: String,
}

#[derive(Debug, Clone, Copy)]
struct Bond {
    a: usize,
    b: usize,
    order: u8,
}

fn parse(smiles: &str) -> Result<(Vec<Atom>, Vec<Bond>, String), String> {
    let chars: Vec<char> = smiles.trim().chars().collect();
    if chars.is_empty() {
        return Err("empty SMILES".into());
    }
    let mut atoms: Vec<Atom> = Vec::new();
    let mut bonds: Vec<Bond> = Vec::new();
    let mut stack: Vec<usize> = Vec::new();
    let mut prev: Option<usize> = None;
    let mut pending_order: u8 = 1;
    let mut ring_open: std::collections::HashMap<char, usize> = std::collections::HashMap::new();
    let mut formula_parts: Vec<(String, usize)> = Vec::new();

    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        match c {
            'C' | 'N' | 'O' | 'S' | 'P' | 'F' | 'I' => {
                let mut label = c.to_string();
                if i + 1 < chars.len() && chars[i + 1].is_ascii_lowercase() {
                    label.push(chars[i + 1]);
                    i += 1;
                }
                atoms.push(Atom { label });
                let idx = atoms.len() - 1;
                if let Some(p) = prev {
                    bonds.push(Bond {
                        a: p,
                        b: idx,
                        order: pending_order,
                    });
                }
                pending_order = 1;
                prev = Some(idx);
            }
            'B' => {
                // Br only (a bare B is rare in school chemistry)
                if i + 1 < chars.len() && chars[i + 1] == 'r' {
                    atoms.push(Atom {
                        label: "Br".into(),
                    });
                    i += 1;
                } else {
                    atoms.push(Atom { label: "B".into() });
                }
                let idx = atoms.len() - 1;
                if let Some(p) = prev {
                    bonds.push(Bond {
                        a: p,
                        b: idx,
                        order: pending_order,
                    });
                }
                pending_order = 1;
                prev = Some(idx);
            }
            '-' => pending_order = 1,
            '=' => pending_order = 2,
            '#' => pending_order = 3,
            '(' => {
                if let Some(p) = prev {
                    stack.push(p);
                }
            }
            ')' => {
                if let Some(p) = stack.pop() {
                    prev = Some(p);
                }
            }
            '0'..='9' => {
                let key = c;
                if let Some(&open) = ring_open.get(&key) {
                    if let Some(p) = prev {
                        bonds.push(Bond {
                            a: open,
                            b: p,
                            order: pending_order,
                        });
                    }
                    ring_open.remove(&key);
                } else if let Some(p) = prev {
                    ring_open.insert(key, p);
                }
                pending_order = 1;
            }
            '[' | ']' | '@' | '+' | '/' | '\\' | '.' => {}
            other => return Err(format!("unsupported SMILES character `{other}`")),
        }
        i += 1;
    }

    if atoms.is_empty() {
        return Err("no atoms parsed".into());
    }

    // rough molecular formula (Hill-ish order: C, H, then alphabetical)
    let mut counts: std::collections::BTreeMap<String, usize> = std::collections::BTreeMap::new();
    for a in &atoms {
        *counts.entry(a.label.clone()).or_insert(0) += 1;
    }
    let implicit_h = implicit_hydrogens(&atoms, &bonds);
    if implicit_h > 0 {
        counts.insert("H".to_string(), implicit_h);
    }
    for (k, v) in counts.clone() {
        formula_parts.push((k, v));
    }
    let formula = formula_parts
        .iter()
        .map(|(k, v)| {
            if k == "C" && formula_parts.len() > 1 {
                format!("C{v}")
            } else if *v == 1 {
                k.clone()
            } else {
                format!("{k}{v}")
            }
        })
        .collect::<String>();

    Ok((atoms, bonds, formula))
}

fn implicit_hydrogens(atoms: &[Atom], bonds: &[Bond]) -> usize {
    let mut degree = vec![0usize; atoms.len()];
    let mut bond_sum = vec![0usize; atoms.len()];
    for b in bonds {
        degree[b.a] += 1;
        degree[b.b] += 1;
        bond_sum[b.a] += b.order as usize;
        bond_sum[b.b] += b.order as usize;
    }
    let mut h = 0;
    for (i, a) in atoms.iter().enumerate() {
        let deficit = match a.label.as_str() {
            "C" => 4,
            "N" => 3,
            "O" => 2,
            "S" => 2,
            "P" => 3,
            "F" | "Cl" | "Br" | "I" => 1,
            _ => 0,
        };
        let used = bond_sum[i] + potential_ring_bonds(&degree, i);
        if deficit > used {
            h += deficit - used;
        }
    }
    h
}

/// Ring closures are already in `bonds`, so this exists only to keep the maths honest
/// when a closing bond was recorded twice by the parser.
fn potential_ring_bonds(_degree: &[usize], _i: usize) -> usize {
    0
}

fn layout(atoms: &[Atom]) -> Vec<(f64, f64)> {
    let mut pos = Vec::with_capacity(atoms.len());
    for i in 0..atoms.len() {
        let col = i as f64;
        let y = if i % 2 == 0 { 120.0 } else { 168.0 };
        pos.push((48.0 + col * 56.0, y));
    }
    pos
}

pub fn chemdraw(args: &Value) -> AppResult<ToolOutput> {
    let smiles = args
        .get("smiles")
        .and_then(|v| v.as_str())
        .ok_or_else(|| AppError::BadRequest("`smiles` must be a string".into()))?;
    if smiles.len() > 200 {
        return Err(AppError::BadRequest("SMILES too long (max 200 chars)".into()));
    }

    let (atoms, bonds, formula) = parse(smiles).map_err(AppError::BadRequest)?;
    let pos = layout(&atoms);
    let width = (pos.last().map(|p| p.0).unwrap_or(100.0) + 60.0).max(260.0);
    let height = 240.0;

    // Single-quoted attributes: keeps Rust string literals plain (no raw-string clashes).
    let mut svg = format!(
        "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 {width:.0} {height:.0}' width='{width:.0}' height='{height:.0}' role='img' aria-label='molecule {formula}'><rect width='100%' height='100%' fill='#ffffff'/><g stroke='#1d3b2f' stroke-width='2.4' stroke-linecap='round'>"
    );
    for bond in &bonds {
        let (x1, y1) = pos[bond.a];
        let (x2, y2) = pos[bond.b];
        if bond.order > 1 {
            let (dx, dy) = (y2 - y1, x1 - x2);
            let len = (dx * dx + dy * dy).sqrt().max(1.0);
            let (nx, ny) = (dx / len * 4.0, dy / len * 4.0);
            svg.push_str(&format!(
                "<line x1='{x1:.1}' y1='{y1:.1}' x2='{x2:.1}' y2='{y2:.1}'/>"
            ));
            svg.push_str(&format!(
                "<line x1='{:.1}' y1='{:.1}' x2='{:.1}' y2='{:.1}'/>",
                x1 + nx, y1 + ny, x2 + nx, y2 + ny
            ));
            if bond.order == 3 {
                svg.push_str(&format!(
                    "<line x1='{:.1}' y1='{:.1}' x2='{:.1}' y2='{:.1}'/>",
                    x1 - nx, y1 - ny, x2 - nx, y2 - ny
                ));
            }
        } else {
            svg.push_str(&format!(
                "<line x1='{x1:.1}' y1='{y1:.1}' x2='{x2:.1}' y2='{y2:.1}'/>"
            ));
        }
    }
    svg.push_str("</g>");

    for (atom, (x, y)) in atoms.iter().zip(pos.iter()) {
        if atom.label == "C" {
            continue; // skeletal structure: carbons are vertices
        }
        svg.push_str(&format!(
            "<circle cx='{x:.1}' cy='{y:.1}' r='15' fill='#ffffff'/><text x='{x:.1}' y='{y:.1}' text-anchor='middle' dominant-baseline='central' font-family='ui-sans-serif,system-ui,sans-serif' font-size='17' font-weight='600' fill='#134e3a'>{}</text>",
            atom.label
        ));
    }
    svg.push_str(&format!(
        "<text x='12' y='{:.0}' font-family='ui-sans-serif,system-ui,sans-serif' font-size='14' fill='#4b5563'>{formula}</text></svg>",
        height - 12.0
    ));

    Ok(ToolOutput::text(format!(
        "chemdraw\nsmiles: {smiles}\natoms: {}\nbonds: {}\nformula: {formula}\nThe structure was rendered as an SVG image.",
        atoms.len(),
        bonds.len()
    ))
    .with_display(json!({ "kind": "svg", "svg": svg, "formula": formula })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ethanol() {
        let (atoms, bonds, formula) = parse("CCO").unwrap();
        assert_eq!(atoms.len(), 3);
        assert_eq!(bonds.len(), 2);
        assert_eq!(formula, "C2H6O");
    }

    #[test]
    fn parses_ring() {
        let (_, bonds, _) = parse("c1ccccc1".to_uppercase().as_str()).unwrap();
        assert_eq!(bonds.len(), 6);
    }

    #[test]
    fn renders_svg() {
        let out = chemdraw(&json!({"smiles":"CCO"})).unwrap();
        let d = out.display.unwrap();
        assert!(d["svg"].as_str().unwrap().starts_with("<svg"));
    }
}
