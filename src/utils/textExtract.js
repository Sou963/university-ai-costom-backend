const fs = require("fs/promises");
const path = require("path");

/**
 * Extract plain text from an uploaded file.
 * Supports PDF, DOCX and TXT (the formats accepted by the uploader).
 */
async function extractDocument(filePath, mimeType) {
  const buffer = await fs.readFile(filePath);
  const ext = path.extname(filePath).toLowerCase();

  if (ext === ".txt" || mimeType === "text/plain") {
    return { text: buffer.toString("utf8"), pageCount: null, pages: [] };
  }

  if (ext === ".pdf" || mimeType === "application/pdf") {
    const pdfParse = require("pdf-parse");
    const pages = [];
    const data = await pdfParse(buffer, {
      pagerender: async (pageData) => {
        const textContent = await pageData.getTextContent({
          normalizeWhitespace: false,
          disableCombineTextItems: false,
        });
        let lastY;
        let text = "";
        for (const item of textContent.items) {
          if (lastY === item.transform[5] || !lastY) text += item.str;
          else text += `\n${item.str}`;
          lastY = item.transform[5];
        }
        pages.push({ pageNumber: pages.length + 1, text });
        return text;
      },
    });

    if (pages.length !== data.numpages) {
      throw new Error("Could not extract text from every PDF page.");
    }

    return { text: data.text || "", pageCount: data.numpages, pages };
  }

  if (ext === ".docx") {
    const mammoth = require("mammoth");
    const result = await mammoth.extractRawText({ buffer });
    return { text: result.value || "", pageCount: null, pages: [] };
  }

  throw new Error("Unsupported file type. Please upload a PDF, DOCX or TXT file.");
}

async function extractText(filePath, mimeType) {
  const document = await extractDocument(filePath, mimeType);
  return document.text;
}

/** Split text into overlapping chunks for embedding / retrieval. */
function chunkText(text, chunkSize, overlap) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];

  const size = chunkSize || parseInt(process.env.RAG_CHUNK_SIZE || "900", 10);
  const step = size - (overlap || parseInt(process.env.RAG_CHUNK_OVERLAP || "150", 10));
  const chunks = [];

  for (let start = 0; start < clean.length; start += Math.max(step, 1)) {
    const piece = clean.slice(start, start + size).trim();
    if (piece.length > 30) chunks.push(piece);
    if (start + size >= clean.length) break;
  }
  return chunks;
}

module.exports = { extractText, extractDocument, chunkText };
