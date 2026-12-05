const Document = require("../models/Document");
const DocumentChunk = require("../models/DocumentChunk");
const {
  createEmbedding,
  getEmbeddingModel,
  getLocalEmbeddingModel,
} = require("./ai.service");
const { chunkText } = require("../utils/textExtract");

const LEGACY_DEMO_DOCUMENT_NAMES = [
  "University Student Handbook 2026",
  "CSE Department Student Guide 2026",
];

/** Split, embed and store a document's text so it can be retrieved later. */
async function indexDocument(documentId, text, pages = []) {
  const chunks = pages.length
    ? pages.flatMap((page) =>
        chunkText(page.text).map((content) => ({
          content,
          pageNumber: page.pageNumber,
        }))
      )
    : chunkText(text).map((content) => ({ content }));
  if (!chunks.length) return 0;

  const docs = [];
  const embeddingModel = getEmbeddingModel();
  for (let i = 0; i < chunks.length; i++) {
    const embedding = await createEmbedding(
      chunks[i].content,
      "RETRIEVAL_DOCUMENT",
      embeddingModel
    );
    docs.push({
      documentId,
      content: chunks[i].content,
      embedding,
      embeddingModel,
      chunkIndex: i,
      pageNumber: chunks[i].pageNumber,
    });
  }

  await DocumentChunk.deleteMany({ documentId });
  await DocumentChunk.insertMany(docs);
  return docs.length;
}

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Retrieve the most relevant chunks for a query.
 * Only documents owned by the user (or shared university documents) are searched.
 */
async function retrieveContext({ userId, query, topK }) {
  const limit = topK || parseInt(process.env.RAG_TOP_K || "5", 10);
  const isProduction = process.env.NODE_ENV === "production";
  const ownedFilter = isProduction
    ? {
        userId,
        isDemo: { $ne: true },
        $or: [
          { source: { $ne: "university" } },
          { name: { $nin: LEGACY_DEMO_DOCUMENT_NAMES } },
        ],
      }
    : { userId };
  const universityFilter = isProduction
    ? {
        source: "university",
        isDemo: { $ne: true },
        name: { $nin: LEGACY_DEMO_DOCUMENT_NAMES },
      }
    : { source: "university" };

  const ownedDocs = await Document.find(ownedFilter)
    .select("_id name source sourceUrl isDemo");
  const universityDocs = await Document.find(universityFilter).select(
    "_id name source sourceUrl isDemo"
  );

  const allowed = [...ownedDocs, ...universityDocs].map((d) => d._id.toString());
  if (!allowed.length) return [];

  const chunks = await DocumentChunk.find({ documentId: { $in: allowed } }).limit(500);
  if (!chunks.length) return [];

  const localModel = getLocalEmbeddingModel();
  const embeddingModels = new Set(
    chunks.map((chunk) => chunk.embeddingModel || localModel)
  );
  const queryEmbeddings = new Map();
  for (const model of embeddingModels) {
    if (model !== localModel && !process.env.GEMINI_API_KEY) continue;
    queryEmbeddings.set(
      model,
      await createEmbedding(query, "RETRIEVAL_QUERY", model)
    );
  }

  const documentsById = new Map(
    [...ownedDocs, ...universityDocs].map((document) => [
      document._id.toString(),
      document,
    ])
  );

  const scored = chunks
    .map((chunk) => {
      const document = documentsById.get(chunk.documentId.toString());
      return {
        content: chunk.content,
        documentId: chunk.documentId,
        pageNumber: chunk.pageNumber,
        isDemo: Boolean(
          document?.isDemo ||
            LEGACY_DEMO_DOCUMENT_NAMES.includes(document?.name)
        ),
        score: cosineSimilarity(
          queryEmbeddings.get(chunk.embeddingModel || localModel),
          chunk.embedding
        ),
      };
    })
    .filter((item) => item.score > 0.01)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map((item) => ({
    content: item.content,
    documentId: item.documentId,
    documentName: documentsById.get(item.documentId)?.name || "Document",
    sourceType: documentsById.get(item.documentId)?.source || "personal",
    sourceUrl: documentsById.get(item.documentId)?.sourceUrl || "",
    pageNumber: item.pageNumber,
    isDemo: item.isDemo,
    score: item.score,
  }));
}

/** Turn retrieved chunks into a compact block for the system prompt. */
function formatContext(contextItems) {
  if (!contextItems || !contextItems.length) return "";
  return contextItems
    .map(
      (item, index) =>
        `[${item.isDemo ? "DEVELOPMENT SAMPLE — NOT OFFICIAL · " : ""}Source ${
          index + 1
        }: ${item.documentName}${
          item.pageNumber ? `, page ${item.pageNumber}` : ""
        }]\n${item.content}`
    )
    .join("\n\n");
}

module.exports = { indexDocument, retrieveContext, formatContext };
