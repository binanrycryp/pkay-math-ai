//! Tool registry: JSON schemas handed to the LLM, Khmer progress labels for the
//! frontend, and one dispatch point so the agent loop stays small.

pub mod chem;
pub mod math;

use serde_json::{json, Value};

use crate::error::{AppError, AppResult};

pub struct ToolOutput {
    pub ok: bool,
    /// Text handed back to the model.
    pub content: String,
    /// Optional structured payload streamed to the frontend (svg, plot spec, steps).
    pub display: Option<Value>,
}

impl ToolOutput {
    pub fn text(content: impl Into<String>) -> Self {
        Self {
            ok: true,
            content: content.into(),
            display: None,
        }
    }
    pub fn with_display(mut self, display: Value) -> Self {
        self.display = Some(display);
        self
    }
}

pub struct ToolSpec {
    pub name: &'static str,
    pub description: &'static str,
    pub label_km: &'static str,
    pub parameters: Value,
}

pub struct ToolRegistry;

impl ToolRegistry {
    pub fn new() -> Self {
        Self
    }

    pub fn specs(&self) -> Vec<ToolSpec> {
        vec![
            ToolSpec {
                name: "symplex",
                description: "Symbolic math: differentiate, integrate, simplify or solve an expression in x.",
                label_km: "កំពុងគណនានិមិត្តសញ្ញា…",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "op": { "type": "string", "enum": ["derivative", "integrate", "simplify", "solve"] },
                        "expr": { "type": "string", "description": "Expression, e.g. x^2+3*x-5" },
                        "var": { "type": "string", "default": "x" }
                    },
                    "required": ["op", "expr"]
                }),
            },
            ToolSpec {
                name: "scioxide-rootfind",
                description: "Find numerical roots of f(x)=0 on an interval.",
                label_km: "កំពុងរកឫស…",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "expr": { "type": "string" },
                        "a": { "type": "number" },
                        "b": { "type": "number" },
                        "method": { "type": "string", "enum": ["bisection", "newton"], "default": "bisection" }
                    },
                    "required": ["expr", "a", "b"]
                }),
            },
            ToolSpec {
                name: "thales",
                description: "Step-by-step worked solution with LaTeX for each step.",
                label_km: "កំពុងដោះស្រាយជំហានៗ…",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "op": { "type": "string", "enum": ["derivative", "solve"] },
                        "expr": { "type": "string" }
                    },
                    "required": ["op", "expr"]
                }),
            },
            ToolSpec {
                name: "chemdraw",
                description: "Draw a molecule from a SMILES string and return SVG.",
                label_km: "កំពុងគូរម៉ូលេគុល…",
                parameters: json!({
                    "type": "object",
                    "properties": { "smiles": { "type": "string" } },
                    "required": ["smiles"]
                }),
            },
            ToolSpec {
                name: "plot_function",
                description: "Sample f(x) on an interval and return a plot specification for the UI.",
                label_km: "កំពុងគូរក្រាប…",
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "expr": { "type": "string" },
                        "xmin": { "type": "number", "default": -10 },
                        "xmax": { "type": "number", "default": 10 },
                        "samples": { "type": "integer", "default": 200 }
                    },
                    "required": ["expr"]
                }),
            },
        ]
    }

    /// OpenAI `tools` array.
    pub fn openai_tools(&self) -> Vec<Value> {
        self.specs()
            .iter()
            .map(|s| {
                json!({
                    "type": "function",
                    "function": {
                        "name": s.name,
                        "description": s.description,
                        "parameters": s.parameters,
                    }
                })
            })
            .collect()
    }

    pub fn label(&self, name: &str) -> String {
        self.specs()
            .iter()
            .find(|s| s.name == name)
            .map(|s| s.label_km.to_string())
            .unwrap_or_else(|| "កំពុងដំណើរការ…".to_string())
    }

    pub fn is_known(&self, name: &str) -> bool {
        self.specs().iter().any(|s| s.name == name)
    }

    /// Validate arguments against the schema's required list + primitive types.
    pub fn validate(&self, name: &str, args: &Value) -> AppResult<()> {
        let spec = self
            .specs()
            .into_iter()
            .find(|s| s.name == name)
            .ok_or_else(|| AppError::BadRequest(format!("unknown tool `{name}`")))?;
        let obj = args
            .as_object()
            .ok_or_else(|| AppError::BadRequest("tool arguments must be an object".into()))?;
        let props = spec
            .parameters
            .get("properties")
            .and_then(|p| p.as_object())
            .cloned()
            .unwrap_or_default();
        if let Some(required) = spec.parameters.get("required").and_then(|r| r.as_array()) {
            for key in required {
                let key = key.as_str().unwrap_or_default();
                if !obj.contains_key(key) {
                    return Err(AppError::BadRequest(format!(
                        "missing required argument `{key}` for `{name}`"
                    )));
                }
            }
        }
        for (key, value) in obj {
            let Some(kind) = props.get(key).and_then(|p| p.get("type")).and_then(|t| t.as_str())
            else {
                continue;
            };
            let ok = match kind {
                "string" => value.is_string(),
                "number" => value.is_number(),
                "integer" => value.is_i64() || value.is_u64(),
                "boolean" => value.is_boolean(),
                _ => true,
            };
            if !ok {
                return Err(AppError::BadRequest(format!(
                    "argument `{key}` of `{name}` must be {kind}"
                )));
            }
        }
        if let Some(enum_vals) = spec
            .parameters
            .get("properties")
            .and_then(|p| p.get("op"))
            .and_then(|p| p.get("enum"))
            .and_then(|e| e.as_array())
        {
            if let Some(op) = obj.get("op").and_then(|o| o.as_str()) {
                if !enum_vals.iter().any(|v| v.as_str() == Some(op)) {
                    return Err(AppError::BadRequest(format!("unsupported op `{op}`")));
                }
            }
        }
        Ok(())
    }

    pub fn execute(&self, name: &str, args: &Value) -> AppResult<ToolOutput> {
        self.validate(name, args)?;
        match name {
            "symplex" => math::symplex(args),
            "scioxide-rootfind" => math::rootfind(args),
            "thales" => math::thales(args),
            "plot_function" => math::plot_function(args),
            "chemdraw" => chem::chemdraw(args),
            other => Err(AppError::BadRequest(format!("unknown tool `{other}`"))),
        }
    }
}

impl Default for ToolRegistry {
    fn default() -> Self {
        Self::new()
    }
}
