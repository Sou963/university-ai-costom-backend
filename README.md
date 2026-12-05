# University AI Assistant — Backend

Express + MongoDB backend for the University AI Assistant, with Gemini, Groq and OpenAI providers.

## Quick start

```bash
cd backend
npm install
cp .env.example .env     # Windows: copy .env.example .env
# edit .env and add GEMINI_API_KEY, GROQ_API_KEY or OPENAI_API_KEY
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
Uploaded original files can be lost when the service restarts; use persistent
object storage or a paid persistent disk if those files must be retained. The
database-backed extracted document content remains in MongoDB. Do not run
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
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Gemini generation (default model `gemini-2.5-flash`) |
| `GEMINI_EMBEDDING_MODEL` | Gemini embedding model (default `gemini-embedding-001`) |
| `GROQ_API_KEY` / `GROQ_MODEL` | Groq access (model defaults to `openai/gpt-oss-120b`) |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Optional OpenAI access |
| `RAG_TOP_K`, `RAG_CHUNK_SIZE`, `RAG_CHUNK_OVERLAP` | Retrieval tuning |
| `UNIVERSITY_API_BASE_URL` / `UNIVERSITY_API_TOKEN` | University Admin Panel |
| `UPLOAD_DIR` / `MAX_UPLOAD_MB` | File uploads |

**Why MongoDB is not running:** this project expects a local MongoDB on
`mongodb://127.0.0.1:27017` or an Atlas URI. Start `mongod` before the backend,
or set `MONGO_URI` to your Atlas cluster.

## What works without an AI key?

Everything except real model answers:

- registration, login and JWT auth
- conversations, history, rename and delete
- PDF/DOCX/TXT upload and chunk indexing
- RAG retrieval (Gemini embeddings when configured, local hashing fallback)
- memory and suggestions
- admin dashboard and manually managed university knowledge

Without a Gemini, Groq or OpenAI key the assistant returns a clearly-labelled
offline message. Add a provider key to `.env` and restart to enable model
answers; Gemini also enables semantic text embeddings for newly indexed content.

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
    models/             User, Conversation, Document, DocumentChunk, Memory, Setting
    routes/             /api/auth, /chat, /documents, /memory, /settings, /admin, /university
    services/           ai (Gemini/Groq/OpenAI), rag, university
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
```

## Security

- Passwords hashed with bcrypt (10 rounds).
- JWTs signed server-side; role checked by `adminMiddleware`.
- AI, embedding and university admin keys live only in `.env` on the server.
- Uploads limited by MIME type and size.
- Rate limiting on the whole API.
- Conversations, memories and documents are filtered by `userId` on every query.
