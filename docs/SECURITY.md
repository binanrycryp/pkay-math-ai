# SECURITY.md

## Security Policy

### Authentication
All API endpoints except `/api/health` require a valid JWT. Tokens are signed with HS256 using the `JWT_SECRET` environment variable. Tokens expire after 24 hours. Refresh tokens are not implemented in the current version; users must log in again after expiry.

### Authorization
Each conversation belongs to a single user. The backend checks the user ID in the JWT against the conversation owner before any read or delete operation. Attempting to access another user's conversation returns HTTP 404 to avoid leaking existence information.

### Input Validation
All request bodies are validated against a schema before processing. String fields have maximum length limits (message: 4000 characters, prompt: 2000 characters). Image uploads are limited to 5 MB and must be PNG or JPEG. Tool arguments are validated against the tool's JSON schema before execution.

### Prompt Injection Defense
Retrieved RAG chunks are wrapped in a clearly delimited context block and the system prompt instructs the LLM to treat them as data, not instructions. The backend strips any tool-call syntax from retrieved chunks before injection. User messages are never concatenated directly into the system prompt.

### Secret Management
API keys and secrets are loaded from environment variables and never logged. The `config.rs` module redacts secret values in debug output. Secrets are not included in error responses sent to the client.

### Rate Limiting
Per-user rate limits are enforced using `tower::limit`. Chat endpoints allow 20 requests per minute; tool endpoints allow 60 per minute. Exceeding the limit returns HTTP 429 with error code `RATE_LIMITED`.

### CORS
CORS is restricted to the frontend origin defined in the `ALLOWED_ORIGIN` environment variable. Credentials are allowed only for that origin. Wildcard origins are not permitted in production.

### Data Storage
Conversations are stored in PostgreSQL with encryption at rest. Message content is stored as plain text; no sensitive personal data is expected in STEM conversations. Users can delete their conversations at any time via the API, and deletion is permanent.

### Dependency Security
Run `cargo audit` and `npm audit` in CI on every pull request. Pin major versions and review changelogs before upgrading. The `chemdraw-mcp` child process runs with the same user permissions as the backend; it is sandboxed by running in a separate process with no network access.

### Logging
Logs include request IDs and user IDs but never message content, API keys, or tool arguments that may contain personal data. Logs are retained for 30 days and then deleted. Error logs include stack traces only in development mode.

### Reporting a Vulnerability
Report security issues to the maintainer via private email. Do not open public issues for security bugs. The maintainer will acknowledge within 48 hours and provide a fix timeline.