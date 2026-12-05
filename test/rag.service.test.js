const assert = require("node:assert/strict");
const { test, after } = require("node:test");

process.env.NODE_ENV = "production";

const Document = require("../src/models/Document");
const DocumentChunk = require("../src/models/DocumentChunk");
const originalFind = Document.find;
const originalChunkFind = DocumentChunk.find;
const originalNodeEnv = process.env.NODE_ENV;
const { formatContext, retrieveContext } = require("../src/services/rag.service");
const { createLocalEmbedding } = require("../src/services/ai.service");

after(() => {
  Document.find = originalFind;
  DocumentChunk.find = originalChunkFind;
  process.env.NODE_ENV = originalNodeEnv;
});

test("production retrieval excludes development sample documents", async () => {
  const filters = [];
  Document.find = (filter) => {
    filters.push(filter);
    return { select: async () => [] };
  };

  const context = await retrieveContext({
    userId: "student-id",
    query: "How do I register?",
  });

  assert.deepEqual(context, []);
  assert.equal(filters.length, 2);
  assert.equal(filters[0].status, "ready");
  assert.equal(filters[0].isDemo.$ne, true);
  assert.deepEqual(filters[0].$or[1].name.$nin, [
    "University Student Handbook 2026",
    "CSE Department Student Guide 2026",
  ]);
  assert.equal(filters[1].source, "university");
  assert.equal(filters[1].status, "ready");
  assert.equal(filters[1].isDemo.$ne, true);
});

test("formatted citations label demo material and include real page numbers", () => {
  const formatted = formatContext([
    {
      documentName: "Handbook",
      content: "Registration information",
      pageNumber: 4,
      isDemo: true,
    },
  ]);

  assert.match(formatted, /DEVELOPMENT SAMPLE — NOT OFFICIAL/);
  assert.match(formatted, /Handbook, page 4/);
});

test("legacy seeded sample sources remain visibly labeled in development", async () => {
  process.env.NODE_ENV = "development";
  const documentId = "legacy-demo-id";
  const document = {
    _id: { toString: () => documentId },
    name: "University Student Handbook 2026",
    source: "university",
    sourceUrl: "",
    isDemo: false,
  };
  const query = "registration schedule";
  Document.find = (filter) => ({
    select: async () => (filter.source ? [document] : []),
  });
  DocumentChunk.find = () => ({
    limit: async () => [
      {
        documentId,
        content: "Demo registration details",
        embedding: createLocalEmbedding(query),
        embeddingModel: "local-hash-256-v1",
        pageNumber: 5,
      },
    ],
  });

  const context = await retrieveContext({ userId: "student-id", query });

  assert.equal(context[0].isDemo, true);
  assert.equal(context[0].pageNumber, 5);
  assert.match(formatContext(context), /DEVELOPMENT SAMPLE — NOT OFFICIAL/);
});
