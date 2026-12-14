# University AI Assistant — Backend

Express + MongoDB backend for the University AI Assistant, with the Groq provider.

## Quick start

```bash
cd backend
npm install
cp .env.example .env     # Windows: copy .env.example .env
# edit .env and add GROQ_API_KEY
npm run seed
npm run dev
```

Run backend tests with `npm test`.

The API runs on `http://localhost:5000`.

## Deploy on Render

This repository includes a Render Blueprint (`render.yaml`) for the Express
service. In Render, create a new Blueprint from this GitHub repository and set
the required `MONGO_URI` to a MongoDB Atlas connection string. The Blueprint
generates a `JWT_SECRET`; add any AI provider keys and university integration
credentials in the Render environment settings as needed. Set `CLIENT_ORIGIN`
to the deployed frontend's origin before using browser-based requests.

The free web service may spin down when idle, and its filesystem is ephemeral.
The local upload directory is only used for temporary processing; original
documents are stored in MongoDB GridFS, while extracted document content and
chat memories are stored in MongoDB.
Production requests are rejected with HTTP 503 when MongoDB is unavailable,
instead of reporting success while saving data only in temporary memory. Make
sure `MONGO_URI` points to a persistent MongoDB deployment. Do not run
`npm run seed` in production with the development account defaults; configure
unique seed credentials first.

### Seed accounts

`npm run seed` creates:

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@university.edu` | `Admin@12345` |
| Student | `student@university.edu` | `Student@12345` |

It also indexes two development-only sample documents (the student handbook
and CSE guide) so RAG can be demonstrated immediately.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | Express port (default `5000`) |
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | Token signing |
| `GROQ_API_KEY` / `GROQ_MODEL` | Groq access (model defaults to `openai/gpt-oss-120b`) |
| `RAG_TOP_K`, `RAG_CHUNK_SIZE`, `RAG_CHUNK_OVERLAP` | Retrieval tuning |
| `UNIVERSITY_API_BASE_URL` / `UNIVERSITY_API_TOKEN` | University Admin Panel |
| `UPLOAD_DIR` / `MAX_UPLOAD_MB` | File uploads |
| `MCP_ENABLED` | Enable/disable the `/mcp` endpoint | `true` |
| `REQUIRE_AUTH` | Require JWT on every MCP tool call | `false` |

**Why MongoDB is not running:** this project expects a local MongoDB on
`mongodb://127.0.0.1:27017` or an Atlas URI. Start `mongod` before the backend,
or set `MONGO_URI` to your Atlas cluster.

## What works without an AI key?

Everything except real model answers:

- registration, login and JWT auth
- conversations, history, rename and delete
- PDF/DOCX/TXT upload and chunk indexing
- RAG retrieval (local hashing embeddings)
- memory and suggestions
- admin dashboard and manually managed university knowledge

Without a Groq API key the assistant returns a clearly-labelled offline
message. Add `GROQ_API_KEY` to `.env` and restart to enable real model answers.

## University Admin Panel integration

The backend never bypasses the university's own authentication. Instead:

1. Set `UNIVERSITY_API_BASE_URL` and `UNIVERSITY_API_TOKEN` to a **service
   account** token issued by your admin panel.
2. The backend calls read-only endpoints `/notices`, `/courses`, `/schedules`,
   `/results` and `/registration`, using a verified university student-ID
   mapping and never an ID supplied by the browser.
3. If an account has no confirmed university ID mapping, the backend does not
   call the Admin Panel for student data.

In development only, an unconfigured integration can return clearly-labelled
sample data from `src/data/sampleUniversityData.js`. Production returns an
explicit unavailable response instead of sample records.

The adapter requires a verified `universityStudentId` on the authenticated
user. This project does not yet include a confirmed mapping source or admin
workflow for assigning it, so live student-data requests remain unavailable
until those details are supplied. A MongoDB user ID must not be assumed to
equal a university student ID.

Admins can also add verified text directly from **Admin → Documents**. The
optional HTTPS source URL is stored as citation metadata and is never fetched.

## Project structure

```
backend/
  server.js
  src/
    config/db.js
    controllers/        auth, chat, document, memory, admin, settings, university
    data/               demo university records
    middleware/         auth/RBAC, upload, errors
    mcp/                MCP (Model Context Protocol) server
    models/             User, Conversation, Document, DocumentChunk, Memory, Setting
    routes/             /api/auth, /chat, /documents, /memory, /settings, /admin, /university
    services/           ai (Groq), rag, university
    utils/              token, text extraction, seed
  uploads/              uploaded source files (gitignored)
```

## API overview

```
POST   /api/auth/register
POST   /api/auth/login
GET    /api/auth/me
PATCH  /api/auth/me
POST   /api/auth/password

GET    /api/chat/history
POST   /api/chat                 (message or new conversation)
POST   /api/chat/stream          (SSE)
GET    /api/chat/:id
PATCH  /api/chat/:id/rename
DELETE /api/chat/:id
POST   /api/chat/:id/regenerate
GET    /api/chat/models

GET    /api/documents
POST   /api/documents/upload
GET    /api/documents/:id
DELETE /api/documents/:id
POST   /api/documents/:id/ask

GET    /api/memory
POST   /api/memory
PATCH  /api/memory/:id
DELETE /api/memory/:id
PATCH  /api/memory/:id/toggle
GET    /api/memory/suggestions
POST   /api/memory/suggestions/:id/approve
POST   /api/memory/suggestions/:id/reject
GET    /api/memory/settings
PATCH  /api/memory/settings

GET    /api/settings/personality
PUT    /api/settings/personality

GET    /api/university/notices
GET    /api/university/courses
GET    /api/university/schedule
GET    /api/university/results
GET    /api/university/registration

GET    /api/admin/dashboard        (admin only)
GET    /api/admin/users
PATCH  /api/admin/users/:id
DELETE /api/admin/users/:id
GET    /api/admin/models
PATCH  /api/admin/models/:id
GET    /api/admin/documents
POST   /api/admin/knowledge        (admin only)
DELETE /api/admin/documents/:id
GET    /api/admin/settings
PUT    /api/admin/settings
GET    /api/admin/analytics

POST   /mcp                        (MCP StreamableHTTP endpoint, stateless)
```

## MCP (Model Context Protocol)

The backend exposes a Model Context Protocol server at `http://<host>:<port>/mcp`
(stateless StreamableHTTP transport with JSON responses). AI assistants such as
Claude Desktop, Cursor, or any MCP-compatible client can connect and use the
University AI Assistant's capabilities as tools. Stateless means each request
is independent, so it works on serverless deployments (Vercel/Netlify) as well
as long-lived servers, and supports any number of concurrent clients.

### Connect an MCP client

Add this to your MCP client's server configuration (e.g. Claude Desktop's
`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "university-ai": {
      "command": "npx",
      "args": ["mcp-remote", "http://localhost:5000/mcp"],
      "env": {}
    }
  }
}
```

Or, if your client supports StreamableHTTP directly, point it at
`http://localhost:5000/mcp`.

### Authentication

By default MCP tools run in guest mode (no login required), matching the
existing `/api` behaviour. To require a valid JWT on every tool call, set:

```
REQUIRE_AUTH=true
```

When auth is required, obtain a token from `POST /api/auth/login` and pass it
either as the `token` argument on each tool call, or as an
`Authorization: Bearer <token>` header. To continue an existing conversation,
pass its id as `conversationId` to `send_message` (full multi-turn history is
used).

### Available MCP tools

| Tool | Description |
| --- | --- |
| `send_message` | Send a message to the AI assistant; returns an AI reply with RAG sources. |
| `list_conversations` | List the current user's conversations (most recent first). |
| `get_conversation` | Get a specific conversation with all its messages. |
| `create_conversation` | Create a new empty conversation. |
| `search_documents` | Search uploaded + shared university documents via RAG. |
| `get_university_data` | Get notices, courses, schedule, results, or registration data. |
| `get_memories` | Get memories saved about the current student. |
| `list_models` | List available AI models and whether they are enabled. |

### MCP environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `MCP_ENABLED` | Set to `false` to disable the `/mcp` endpoint. | `true` |
| `REQUIRE_AUTH` | Require a JWT on every MCP tool call when `true`. | `false` |

### Example: ask the assistant via MCP

Using any MCP client, call `send_message`:

```json
{
  "name": "send_message",
  "arguments": {
    "content": "When is the CSE midterm exam schedule?",
    "token": "<your-jwt-token>"
  }
}
```

The assistant replies using RAG over your uploaded documents and verified
university data, citing sources where available.

## Security

- Passwords hashed with bcrypt (10 rounds).
- JWTs signed server-side; role checked by `adminMiddleware`.
- AI, embedding and university admin keys live only in `.env` on the server.
- Uploads limited by MIME type and size.
- Rate limiting on the whole API.
- Conversations, memories and documents are filtered by `userId` on every query.
