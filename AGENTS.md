# AGENTS.md For Agents

## Agent Architecture

### Overview
The system uses a single LLM agent with tool-calling capability. The agent receives the user message, retrieves relevant context from RAG, decides whether to call tools, and streams the final response. There is no multi-agent orchestration in the current version.

### Project documentation is kept in 'docs'
### Documentation regarding the UI can be found at .agents/skills 

### Agent Loop
1. Receive user message and conversation history.
2. Retrieve top-k relevant chunks from the RAG index using BGE-M3 embeddings.
3. Build a system prompt that includes the retrieved context, the available tool list, and the chill-style instruction.
4. Call the LLM with streaming enabled.
5. If the LLM returns a tool call, execute the tool, append the result to the conversation, and call the LLM again.
6. Stream all tokens and tool events to the frontend via SSE.
7. When the LLM returns a final message, emit a `done` event.

### System Prompt Guidelines
The system prompt must instruct the LLM to: respond in Khmer, break explanations into numbered Task blocks, use simple and friendly language, prefer tools over guessing for math and chemistry, and include a LaTeX formula for every mathematical claim. The prompt also includes the retrieved RAG chunks wrapped in a context block with source citations.

### RAG Context Injection
Retrieved chunks are injected into the system prompt as a numbered list. Each chunk includes the source book title, page number, and the text content. The LLM is instructed to cite the source when using a chunk. If no relevant chunks are found, the prompt instructs the LLM to say so rather than hallucinate.

### Tool Selection Policy
The LLM decides which tool to call based on the user's intent. The system prompt includes a short decision guide: use `symplex` for symbolic math, `scioxide-rootfind` for numerical roots, `chemdraw-mcp` for molecular structures, and plot tools for visualizations. The LLM may call multiple tools in sequence for complex questions.

### Conversation Memory
The backend keeps the last 10 messages in the conversation context. Older messages are summarized by a lightweight model and stored as a single summary message. This keeps the context window bounded while preserving long-term context.

### Failure Handling
If the LLM returns an invalid tool call, the backend rejects it and asks the LLM to retry with a corrected call. If a tool fails three times, the backend returns a `tool_error` event and the LLM produces a text-only answer. If the LLM stream fails mid-way, the backend emits an `error` event and the frontend offers a retry button.

---