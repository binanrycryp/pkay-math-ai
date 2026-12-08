# TOOLS-AI.md

## AI Tools Reference

### Math Tools (Rust Backend)
- **Symbolic CAS** (`symplex`) — Differentiation, integration, equation solving
- **Root Finding** (`scioxide-rootfind`) — Brent, Newton, Halley, polynomial roots
- **ODE Solver** (`diffsol`) — BDF, SDIRK, ERK methods
- **Arbitrary Precision** (`malachite`) — Large integers, rationals
- **Step-by-step Solver** (`thales`) — LaTeX input, shows solving steps

**When the LLM uses them**: The user asks to solve an equation, compute a derivative, find roots, or integrate a function. The LLM should prefer `symplex` for symbolic work and `scioxide-rootfind` for numerical root finding.

**Output format**: A LaTeX string for the final answer plus an array of step objects, each containing a description and a LaTeX expression. The frontend renders these as sequential Task Cards.

### Chemistry Tools
- **`chemdraw-mcp`** (MCP server) — Draw molecule from SMILES or name to SVG
- **`sci-form-rs`** (Rust crate) — SMILES to 3D coordinates plus chemical properties

**Integration**: The backend spawns `chemdraw-mcp` as a child process using stdio MCP transport. The LLM calls the `generate_molecule` tool with a SMILES string or molecule name, and the MCP server returns an SVG image. For 3D structures, the backend calls `sci-form-rs` directly to generate coordinates and renders them with `dataviz` or `poincare-lib`.

### Plotting Tools
- **`poincare-lib`** — 3D surface plots, vector fields, streamlines, isosurfaces
- **`runmat-plot`** — 2D/3D interactive plots from function expressions
- **`react-math-viz`** — React component for 3D math visualization
- **`uvte-3d`** — Lightweight SVG-based 3D renderer for simple shapes

**When the LLM uses them**: The user asks to visualize a function, surface, vector field, or geometric shape. The LLM generates a plot specification (function expression, domain, plot type), and the frontend renders it interactively.

### Tool Calling Convention
Each tool has a name, a description, and a JSON schema for parameters. The LLM receives the full tool list in the system prompt and returns a tool call with the name and arguments. The backend validates the arguments against the schema, executes the tool, and streams the result back to the frontend as a `tool_result` SSE event.

### Tool Progress Events
Before executing a tool, the backend emits a `tool_start` event with the tool name and a human-readable label (in Khmer). After execution, it emits a `tool_result` event with the output. If the tool fails, it emits a `tool_error` event with a message. The frontend uses these events to show a progress indicator inside the chat.

---
