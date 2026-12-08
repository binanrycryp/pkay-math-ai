//! A small symbolic expression engine: parse, evaluate, differentiate, simplify,
//! expand polynomials and render LaTeX. Used by the math tools so the agent can do
//! real work instead of guessing.

use std::collections::HashMap;
use std::fmt::Write as _;

#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Num(f64),
    Var(String),
    Neg(Box<Expr>),
    Add(Box<Expr>, Box<Expr>),
    Sub(Box<Expr>, Box<Expr>),
    Mul(Box<Expr>, Box<Expr>),
    Div(Box<Expr>, Box<Expr>),
    Pow(Box<Expr>, Box<Expr>),
    Call(String, Vec<Expr>),
}

impl Expr {
    pub fn num(v: f64) -> Expr {
        Expr::Num(v)
    }
    pub fn var(name: &str) -> Expr {
        Expr::Var(name.to_string())
    }
    pub fn neg(self) -> Expr {
        Expr::Neg(Box::new(self))
    }
    pub fn add(self, other: Expr) -> Expr {
        Expr::Add(Box::new(self), Box::new(other))
    }
    pub fn sub(self, other: Expr) -> Expr {
        Expr::Sub(Box::new(self), Box::new(other))
    }
    pub fn mul(self, other: Expr) -> Expr {
        Expr::Mul(Box::new(self), Box::new(other))
    }
    pub fn div(self, other: Expr) -> Expr {
        Expr::Div(Box::new(self), Box::new(other))
    }
    pub fn pow(self, other: Expr) -> Expr {
        Expr::Pow(Box::new(self), Box::new(other))
    }

    pub fn eval(&self, vars: &HashMap<String, f64>) -> Result<f64, String> {
        let v = match self {
            Expr::Num(n) => *n,
            Expr::Var(name) => *vars
                .get(name)
                .ok_or_else(|| format!("unknown variable `{name}`"))?,
            Expr::Neg(a) => -a.eval(vars)?,
            Expr::Add(a, b) => a.eval(vars)? + b.eval(vars)?,
            Expr::Sub(a, b) => a.eval(vars)? - b.eval(vars)?,
            Expr::Mul(a, b) => a.eval(vars)? * b.eval(vars)?,
            Expr::Div(a, b) => {
                let d = b.eval(vars)?;
                if d == 0.0 {
                    return Err("division by zero".into());
                }
                a.eval(vars)? / d
            }
            Expr::Pow(a, b) => a.eval(vars)?.powf(b.eval(vars)?),
            Expr::Call(name, args) => {
                let x = args
                    .first()
                    .ok_or_else(|| format!("{name} needs one argument"))?
                    .eval(vars)?;
                match name.as_str() {
                    "sin" => x.sin(),
                    "cos" => x.cos(),
                    "tan" => x.tan(),
                    "ln" => x.ln(),
                    "log" => x.log10(),
                    "exp" => x.exp(),
                    "sqrt" => x.sqrt(),
                    "abs" => x.abs(),
                    other => return Err(format!("unknown function `{other}`")),
                }
            }
        };
        if v.is_finite() {
            Ok(v)
        } else {
            Err("result is not finite".into())
        }
    }

    pub fn diff(&self, var: &str) -> Expr {
        match self {
            Expr::Num(_) => Expr::num(0.0),
            Expr::Var(v) => {
                if v == var {
                    Expr::num(1.0)
                } else {
                    Expr::num(0.0)
                }
            }
            Expr::Neg(a) => a.diff(var).neg(),
            Expr::Add(a, b) => a.diff(var).add(b.diff(var)),
            Expr::Sub(a, b) => a.diff(var).sub(b.diff(var)),
            Expr::Mul(a, b) => {
                let (u, v): (Expr, Expr) = ((**a).clone(), (**b).clone());
                u.diff(var).mul(v.clone()).add(u.mul(v.diff(var)))
            }
            Expr::Div(a, b) => {
                let (u, v): (Expr, Expr) = ((**a).clone(), (**b).clone());
                u.diff(var)
                    .mul(v.clone())
                    .sub(u.mul(v.diff(var)))
                    .div(v.pow(Expr::num(2.0)))
            }
            Expr::Pow(a, b) => {
                // d/dx u^v = u^v (v' ln u + v u'/u)  when v depends on x
                let (u, v): (Expr, Expr) = ((**a).clone(), (**b).clone());
                if v.depends_on(var) {
                    u.clone().pow(v.clone()).mul(
                        v.clone()
                            .diff(var)
                            .mul(Expr::Call("ln".into(), vec![u.clone()]))
                            .add(v.mul(u.diff(var)).div(u)),
                    )
                } else {
                    v.clone().mul(u.clone().pow(v.sub(Expr::num(1.0)))).mul(u.diff(var))
                }
            }
            Expr::Call(name, args) => {
                let inner = args[0].clone();
                let d = inner.diff(var);
                match name.as_str() {
                    "sin" => Expr::Call("cos".into(), vec![inner]).mul(d),
                    "cos" => Expr::Call("sin".into(), vec![inner]).mul(d).neg(),
                    "tan" => {
                        Expr::Call("cos".into(), vec![inner.clone()])
                            .pow(Expr::num(2.0))
                            .div(d)
                    }
                    "ln" => d.div(inner),
                    "exp" => Expr::Call("exp".into(), vec![inner]).mul(d),
                    "sqrt" => d.div(
                        Expr::num(2.0).mul(Expr::Call("sqrt".into(), vec![inner])),
                    ),
                    "abs" => Expr::Call("abs".into(), vec![inner.clone()]).div(inner).mul(d),
                    _ => Expr::num(0.0),
                }
            }
        }
    }

    pub fn depends_on(&self, var: &str) -> bool {
        match self {
            Expr::Num(_) => false,
            Expr::Var(v) => v == var,
            Expr::Neg(a) => a.depends_on(var),
            Expr::Add(a, b) | Expr::Sub(a, b) | Expr::Mul(a, b) | Expr::Div(a, b)
            | Expr::Pow(a, b) => a.depends_on(var) || b.depends_on(var),
            Expr::Call(_, args) => args.iter().any(|a| a.depends_on(var)),
        }
    }

    /// Constant folding + identity removal. Not a full CAS simplifier.
    pub fn simplify(&self) -> Expr {
        fn is_num(e: &Expr, v: f64) -> bool {
            matches!(e, Expr::Num(n) if (n - v).abs() < f64::EPSILON)
        }
        match self {
            Expr::Num(n) => Expr::Num(round12(*n)),
            Expr::Var(v) => Expr::Var(v.clone()),
            Expr::Neg(a) => {
                let a = a.simplify();
                match a {
                    Expr::Num(n) => Expr::Num(round12(-n)),
                    Expr::Neg(inner) => *inner,
                    other => Expr::Neg(Box::new(other)),
                }
            }
            Expr::Add(a, b) => {
                let (a, b) = (a.simplify(), b.simplify());
                match (&a, &b) {
                    (Expr::Num(x), Expr::Num(y)) => Expr::Num(round12(x + y)),
                    _ if is_num(&b, 0.0) => a,
                    _ if is_num(&a, 0.0) => b,
                    _ => Expr::Add(Box::new(a), Box::new(b)),
                }
            }
            Expr::Sub(a, b) => {
                let (a, b) = (a.simplify(), b.simplify());
                match (&a, &b) {
                    (Expr::Num(x), Expr::Num(y)) => Expr::Num(round12(x - y)),
                    _ if is_num(&b, 0.0) => a,
                    _ => Expr::Sub(Box::new(a), Box::new(b)),
                }
            }
            Expr::Mul(a, b) => {
                let (a, b) = (a.simplify(), b.simplify());
                match (&a, &b) {
                    (Expr::Num(x), Expr::Num(y)) => Expr::Num(round12(x * y)),
                    _ if is_num(&a, 0.0) || is_num(&b, 0.0) => Expr::Num(0.0),
                    _ if is_num(&a, 1.0) => b,
                    _ if is_num(&b, 1.0) => a,
                    _ if is_num(&a, -1.0) => b.neg(),
                    _ if is_num(&b, -1.0) => a.neg(),
                    _ => Expr::Mul(Box::new(a), Box::new(b)),
                }
            }
            Expr::Div(a, b) => {
                let (a, b) = (a.simplify(), b.simplify());
                match (&a, &b) {
                    (Expr::Num(x), Expr::Num(y)) if *y != 0.0 => Expr::Num(round12(x / y)),
                    _ if is_num(&b, 1.0) => a,
                    _ if is_num(&a, 0.0) => Expr::Num(0.0),
                    _ => Expr::Div(Box::new(a), Box::new(b)),
                }
            }
            Expr::Pow(a, b) => {
                let (a, b) = (a.simplify(), b.simplify());
                match (&a, &b) {
                    (Expr::Num(x), Expr::Num(y)) => Expr::Num(round12(x.powf(*y))),
                    _ if is_num(&b, 1.0) => a,
                    _ if is_num(&b, 0.0) => Expr::Num(1.0),
                    _ => Expr::Pow(Box::new(a), Box::new(b)),
                }
            }
            Expr::Call(name, args) => {
                let args: Vec<Expr> = args.iter().map(|a| a.simplify()).collect();
                if args.len() == 1 {
                    if let Expr::Num(x) = args[0] {
                        let v = match name.as_str() {
                            "sin" => x.sin(),
                            "cos" => x.cos(),
                            "tan" => x.tan(),
                            "ln" => x.ln(),
                            "exp" => x.exp(),
                            "sqrt" => x.sqrt(),
                            "abs" => x.abs(),
                            _ => f64::NAN,
                        };
                        if v.is_finite() {
                            return Expr::Num(round12(v));
                        }
                    }
                }
                Expr::Call(name.clone(), args)
            }
        }
    }

    pub fn to_latex(&self) -> String {
        fn wrap(e: &Expr) -> String {
            match e {
                Expr::Add(..) | Expr::Sub(..) => format!("\\left({}\\right)", e.to_latex()),
                _ => e.to_latex(),
            }
        }
        match self {
            Expr::Num(n) => {
                if (n.fract()).abs() < 1e-12 {
                    format!("{}", *n as i64)
                } else {
                    format!("{}", round12(*n))
                }
            }
            Expr::Var(v) => v.clone(),
            Expr::Neg(a) => format!("-{}", wrap(a)),
            Expr::Add(a, b) => format!("{} + {}", a.to_latex(), b.to_latex()),
            Expr::Sub(a, b) => format!("{} - {}", a.to_latex(), wrap(b)),
            Expr::Mul(a, b) => format!("{}\\cdot {}", wrap(a), wrap(b)),
            Expr::Div(a, b) => format!("\\frac{{{}}}{{{}}}", a.to_latex(), b.to_latex()),
            Expr::Pow(a, b) => format!("{}^{{{}}}", wrap(a), b.to_latex()),
            Expr::Call(name, args) => {
                let inner = args
                    .iter()
                    .map(|a| a.to_latex())
                    .collect::<Vec<_>>()
                    .join(", ");
                let fname = match name.as_str() {
                    "ln" => "\\ln",
                    "log" => "\\log",
                    "sqrt" => "\\sqrt",
                    "abs" => "\\left|",
                    "sin" | "cos" | "tan" | "exp" => return format!("\\{name}\\left({inner}\\right)"),
                    other => other,
                };
                if name == "abs" {
                    format!("\\left|{inner}\\right|")
                } else if name == "sqrt" {
                    format!("\\sqrt{{{inner}}}")
                } else {
                    format!("{fname}\\left({inner}\\right)")
                }
            }
        }
    }

    /// Polynomial coefficients `c[0] + c[1]x + c[2]x^2 + ...`, if the expression is one.
    pub fn poly_coeffs(&self, var: &str) -> Option<Vec<f64>> {
        fn add(a: &[f64], b: &[f64]) -> Vec<f64> {
            let n = a.len().max(b.len());
            (0..n).map(|i| a.get(i).copied().unwrap_or(0.0) + b.get(i).copied().unwrap_or(0.0)).collect()
        }
        fn mul(a: &[f64], b: &[f64]) -> Vec<f64> {
            let mut out = vec![0.0; a.len() + b.len() - 1];
            for (i, x) in a.iter().enumerate() {
                for (j, y) in b.iter().enumerate() {
                    out[i + j] += x * y;
                }
            }
            out
        }
        match self {
            Expr::Num(n) => Some(vec![*n]),
            Expr::Var(v) if v == var => Some(vec![0.0, 1.0]),
            Expr::Var(_) => None,
            Expr::Neg(a) => a.poly_coeffs(var).map(|c| c.iter().map(|x| -x).collect()),
            Expr::Add(a, b) => Some(add(&a.poly_coeffs(var)?, &b.poly_coeffs(var)?)),
            Expr::Sub(a, b) => {
                let bc = b.poly_coeffs(var)?;
                Some(add(&a.poly_coeffs(var)?, &bc.iter().map(|x| -x).collect::<Vec<_>>()))
            }
            Expr::Mul(a, b) => Some(mul(&a.poly_coeffs(var)?, &b.poly_coeffs(var)?)),
            Expr::Div(a, b) => {
                let bc = b.poly_coeffs(var)?;
                if bc.len() == 1 && bc[0] != 0.0 {
                    Some(a.poly_coeffs(var)?.iter().map(|x| x / bc[0]).collect())
                } else {
                    None
                }
            }
            Expr::Pow(a, b) => {
                let exp = match b.as_ref() {
                    Expr::Num(n) if *n >= 0.0 && (n.fract()).abs() < 1e-12 => *n as u32,
                    _ => return None,
                };
                let base = a.poly_coeffs(var)?;
                let mut acc = vec![1.0];
                for _ in 0..exp {
                    acc = mul(&acc, &base);
                }
                Some(acc)
            }
            Expr::Call(..) => None,
        }
    }

    pub fn to_string_pretty(&self) -> String {
        let mut s = String::new();
        let _ = write!(s, "{:?}", self);
        s
    }
}

pub fn round12(x: f64) -> f64 {
    (x * 1e12).round() / 1e12
}

// ---------------------------------------------------------------- tokenizer ---

#[derive(Debug, Clone, PartialEq)]
enum Tok {
    Num(f64),
    Ident(String),
    Plus,
    Minus,
    Star,
    Slash,
    Caret,
    LParen,
    RParen,
    Comma,
}

fn lex(src: &str) -> Result<Vec<Tok>, String> {
    let chars: Vec<char> = src.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        match c {
            ' ' | '\t' | '\n' | '\r' => i += 1,
            '0'..='9' | '.' => {
                let start = i;
                while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                    i += 1;
                }
                let text: String = chars[start..i].iter().collect();
                let v: f64 = text
                    .parse()
                    .map_err(|_| format!("invalid number `{text}`"))?;
                out.push(Tok::Num(v));
            }
            c if c.is_alphabetic() || c == '_' => {
                let start = i;
                while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_') {
                    i += 1;
                }
                out.push(Tok::Ident(chars[start..i].iter().collect()));
            }
            '+' => {
                out.push(Tok::Plus);
                i += 1;
            }
            '-' | '−' => {
                out.push(Tok::Minus);
                i += 1;
            }
            '*' | '×' | '·' => {
                out.push(Tok::Star);
                i += 1;
            }
            '/' | '÷' => {
                out.push(Tok::Slash);
                i += 1;
            }
            '^' => {
                out.push(Tok::Caret);
                i += 1;
            }
            '(' | '[' | '{' => {
                out.push(Tok::LParen);
                i += 1;
            }
            ')' | ']' | '}' => {
                out.push(Tok::RParen);
                i += 1;
            }
            ',' => {
                out.push(Tok::Comma);
                i += 1;
            }
            other => return Err(format!("unexpected character `{other}`")),
        }
    }
    Ok(out)
}

pub struct Parser {
    toks: Vec<Tok>,
    pos: usize,
}

impl Parser {
    pub fn new(src: &str) -> Result<Self, String> {
        Ok(Self {
            toks: lex(src)?,
            pos: 0,
        })
    }

    fn peek(&self) -> Option<&Tok> {
        self.toks.get(self.pos)
    }

    fn eat(&mut self, t: &Tok) -> bool {
        if self.peek() == Some(t) {
            self.pos += 1;
            true
        } else {
            false
        }
    }

    pub fn parse(src: &str) -> Result<Expr, String> {
        let mut p = Parser::new(src)?;
        let e = p.expr(0)?;
        if p.pos != p.toks.len() {
            return Err("trailing input after expression".into());
        }
        Ok(e)
    }

    fn expr(&mut self, min_bp: u8) -> Result<Expr, String> {
        let mut lhs = match self.peek().cloned() {
            Some(Tok::Minus) => {
                self.pos += 1;
                Expr::Neg(Box::new(self.expr(7)?))
            }
            Some(Tok::Plus) => {
                self.pos += 1;
                self.expr(7)?
            }
            Some(Tok::Num(n)) => {
                self.pos += 1;
                Expr::Num(n)
            }
            Some(Tok::Ident(name)) => {
                self.pos += 1;
                if self.eat(&Tok::LParen) {
                    let mut args = Vec::new();
                    if !self.eat(&Tok::RParen) {
                        loop {
                            args.push(self.expr(0)?);
                            if self.eat(&Tok::Comma) {
                                continue;
                            }
                            if self.eat(&Tok::RParen) {
                                break;
                            }
                            return Err("expected `,` or `)` in call".into());
                        }
                    }
                    Expr::Call(name, args)
                } else {
                    Expr::Var(name)
                }
            }
            Some(Tok::LParen) => {
                self.pos += 1;
                let e = self.expr(0)?;
                if !self.eat(&Tok::RParen) {
                    return Err("unbalanced parentheses".into());
                }
                e
            }
            other => return Err(format!("unexpected token {other:?}")),
        };

        loop {
            let (op, lbp, rbp) = match self.peek() {
                Some(Tok::Plus) => (Tok::Plus, 1, 2),
                Some(Tok::Minus) => (Tok::Minus, 1, 2),
                Some(Tok::Star) => (Tok::Star, 3, 4),
                Some(Tok::Slash) => (Tok::Slash, 3, 4),
                Some(Tok::Caret) => (Tok::Caret, 6, 5), // right associative
                _ => break,
            };
            if lbp < min_bp {
                break;
            }
            self.pos += 1;
            let rhs = self.expr(rbp)?;
            lhs = match op {
                Tok::Plus => lhs.add(rhs),
                Tok::Minus => lhs.sub(rhs),
                Tok::Star => lhs.mul(rhs),
                Tok::Slash => lhs.div(rhs),
                Tok::Caret => lhs.pow(rhs),
                _ => unreachable!(),
            };
        }
        Ok(lhs)
    }
}

pub fn parse(src: &str) -> Result<Expr, String> {
    Parser::parse(src)
}

/// Convenience: evaluate `expr` at `x = value`.
pub fn eval_at_x(expr: &Expr, value: f64) -> Result<f64, String> {
    let mut vars = HashMap::new();
    vars.insert("x".to_string(), value);
    expr.eval(&vars)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_differentiates() {
        let e = parse("x^2 + 3*x - 5").unwrap();
        let d = e.diff("x").simplify();
        assert!((eval_at_x(&d, 2.0).unwrap() - 7.0).abs() < 1e-6);
    }

    #[test]
    fn chain_rule() {
        let e = parse("sin(x^2)").unwrap();
        let d = e.diff("x").simplify();
        // d/dx sin(x^2) = cos(x^2) * 2x  ->  at x=0.5: cos(0.25) * 1.0
        assert!((eval_at_x(&d, 0.5).unwrap() - 0.25f64.cos()).abs() < 1e-9);
    }

    #[test]
    fn polynomial_coefficients() {
        let e = parse("(x+1)*(x-2)").unwrap();
        assert_eq!(e.poly_coeffs("x").unwrap(), vec![-2.0, -1.0, 1.0]);
    }

    #[test]
    fn latex_output() {
        assert_eq!(parse("x^2/2").unwrap().to_latex(), "\\frac{x^{2}}{2}");
    }
}
