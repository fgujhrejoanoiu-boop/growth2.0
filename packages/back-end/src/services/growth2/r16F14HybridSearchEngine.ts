import { createHash, createHmac } from "node:crypto";

export interface HybridSearchDocument {
  id: string;
  tenantId: string;
  text: string;
  vector: ReadonlyArray<number>;
}

export interface HybridSearchInput {
  tenantId: string;
  indexKey: string;
  queryText: string;
  queryVector: ReadonlyArray<number>;
  topK?: number;
  rrfK?: number;
  documents: ReadonlyArray<HybridSearchDocument>;
}

export interface HybridSearchHit {
  id: string;
  lexicalScore: number;
  vectorScore: number;
  rrfScore: number;
  rank: number;
}

export interface HybridSearchOutput {
  hits: HybridSearchHit[];
  crossTenantDocsFiltered: number;
  degradedFallback: boolean;
  auditChecksum: string;
  searchSignature: string;
}

interface ScoredDocument {
  id: string;
  lexicalScore: number;
  vectorScore: number;
  rrfScore: number;
}

const DEFAULT_TOP_K = 5;
const DEFAULT_RRF_K = 60;
const BM25_K1 = 1.5;
const BM25_B = 0.75;

function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(/[a-z0-9]+/g);
  return matches ?? [];
}

function computeBm25Scores(
  queryText: string,
  documents: ReadonlyArray<HybridSearchDocument>,
): Map<string, number> {
  const scores = new Map<string, number>();
  const docCount = documents.length;
  if (docCount === 0) {
    return scores;
  }

  const queryTokens = Array.from(new Set(tokenize(queryText)));
  if (queryTokens.length === 0) {
    for (const doc of documents) {
      scores.set(doc.id, 0);
    }
    return scores;
  }

  const docTokenCounts = new Map<string, Map<string, number>>();
  const docLengths = new Map<string, number>();
  const docFrequencies = new Map<string, number>();

  let totalLength = 0;

  for (const doc of documents) {
    const tokens = tokenize(doc.text);
    docLengths.set(doc.id, tokens.length);
    totalLength += tokens.length;

    const counts = new Map<string, number>();
    for (const token of tokens) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
    docTokenCounts.set(doc.id, counts);

    for (const term of queryTokens) {
      if ((counts.get(term) ?? 0) > 0) {
        docFrequencies.set(term, (docFrequencies.get(term) ?? 0) + 1);
      }
    }
  }

  const avgDocLength = totalLength / docCount;

  for (const doc of documents) {
    const counts = docTokenCounts.get(doc.id) ?? new Map<string, number>();
    const docLength = docLengths.get(doc.id) ?? 0;
    const lengthNorm =
      avgDocLength > 0
        ? BM25_K1 * (1 - BM25_B + BM25_B * (docLength / avgDocLength))
        : BM25_K1;

    let score = 0;
    for (const term of queryTokens) {
      const tf = counts.get(term) ?? 0;
      if (tf === 0) {
        continue;
      }
      const df = docFrequencies.get(term) ?? 0;
      const idf = Math.log(1 + (docCount - df + 0.5) / (df + 0.5));
      const numerator = tf * (BM25_K1 + 1);
      const denominator = tf + lengthNorm;
      score += idf * (numerator / denominator);
    }

    scores.set(doc.id, score);
  }

  return scores;
}

function computeCosineSimilarity(
  a: ReadonlyArray<number>,
  b: ReadonlyArray<number>,
): number {
  if (a.length === 0 || b.length === 0) {
    return 0;
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const valA = a[i];
    const valB = b[i];
    dotProduct += valA * valB;
    normA += valA * valA;
    normB += valB * valB;
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  if (denominator === 0) {
    return 0;
  }

  return dotProduct / denominator;
}

function buildRanks(
  items: ReadonlyArray<{ id: string; score: number }>,
): Map<string, number> {
  const sorted = [...items].sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.id.localeCompare(b.id);
  });

  const ranks = new Map<string, number>();
  for (let i = 0; i < sorted.length; i++) {
    ranks.set(sorted[i].id, i + 1);
  }
  return ranks;
}

export function executeHybridLexicalVectorSearch(
  input: HybridSearchInput,
  signingSecret: string,
  degraded = false,
): HybridSearchOutput {
  if (!signingSecret || signingSecret.trim().length === 0) {
    throw new Error("signingSecret must be a non-empty string");
  }

  const topK = input.topK ?? DEFAULT_TOP_K;
  const rrfK = input.rrfK ?? DEFAULT_RRF_K;

  if (!Number.isInteger(topK) || topK < 0) {
    throw new Error("topK must be a non-negative integer");
  }
  if (!Number.isFinite(rrfK) || rrfK <= 0) {
    throw new Error("rrfK must be a positive finite number");
  }

  const sameTenantDocs: HybridSearchDocument[] = [];
  let crossTenantDocsFiltered = 0;

  for (const doc of input.documents) {
    if (doc.tenantId !== input.tenantId) {
      crossTenantDocsFiltered += 1;
      continue;
    }
    sameTenantDocs.push(doc);
  }

  if (!degraded) {
    const expectedDimension = input.queryVector.length;
    for (const doc of sameTenantDocs) {
      if (doc.vector.length !== expectedDimension) {
        throw new Error(
          `Vector dimension mismatch for document "${doc.id}": expected ${expectedDimension}, received ${doc.vector.length}`,
        );
      }
    }
  }

  const lexicalScores = computeBm25Scores(input.queryText, sameTenantDocs);
  const lexicalRanks = buildRanks(
    sameTenantDocs.map((doc) => ({
      id: doc.id,
      score: lexicalScores.get(doc.id) ?? 0,
    })),
  );

  let scoredDocuments: ScoredDocument[];

  if (degraded) {
    scoredDocuments = sameTenantDocs.map((doc) => {
      const lexicalScore = lexicalScores.get(doc.id) ?? 0;
      const lexicalRank = lexicalRanks.get(doc.id) ?? sameTenantDocs.length;
      return {
        id: doc.id,
        lexicalScore,
        vectorScore: 0,
        rrfScore: 1 / (rrfK + lexicalRank),
      };
    });

    scoredDocuments.sort((a, b) => {
      if (b.lexicalScore !== a.lexicalScore) {
        return b.lexicalScore - a.lexicalScore;
      }
      return a.id.localeCompare(b.id);
    });
  } else {
    const vectorScores = new Map<string, number>();
    for (const doc of sameTenantDocs) {
      vectorScores.set(
        doc.id,
        computeCosineSimilarity(input.queryVector, doc.vector),
      );
    }

    const vectorRanks = buildRanks(
      sameTenantDocs.map((doc) => ({
        id: doc.id,
        score: vectorScores.get(doc.id) ?? 0,
      })),
    );

    scoredDocuments = sameTenantDocs.map((doc) => {
      const lexicalScore = lexicalScores.get(doc.id) ?? 0;
      const vectorScore = vectorScores.get(doc.id) ?? 0;
      const lexicalRank = lexicalRanks.get(doc.id) ?? sameTenantDocs.length;
      const vectorRank = vectorRanks.get(doc.id) ?? sameTenantDocs.length;
      const rrfScore = 1 / (rrfK + lexicalRank) + 1 / (rrfK + vectorRank);

      return {
        id: doc.id,
        lexicalScore,
        vectorScore,
        rrfScore,
      };
    });

    scoredDocuments.sort((a, b) => {
      if (b.rrfScore !== a.rrfScore) {
        return b.rrfScore - a.rrfScore;
      }
      if (b.lexicalScore !== a.lexicalScore) {
        return b.lexicalScore - a.lexicalScore;
      }
      if (b.vectorScore !== a.vectorScore) {
        return b.vectorScore - a.vectorScore;
      }
      return a.id.localeCompare(b.id);
    });
  }

  const hits: HybridSearchHit[] = scoredDocuments
    .slice(0, topK)
    .map((item, index) => ({
      id: item.id,
      lexicalScore: item.lexicalScore,
      vectorScore: item.vectorScore,
      rrfScore: item.rrfScore,
      rank: index + 1,
    }));

  const canonicalPayload = JSON.stringify({
    tenantId: input.tenantId,
    indexKey: input.indexKey,
    queryText: input.queryText,
    topK,
    rrfK,
    crossTenantDocsFiltered,
    degradedFallback: degraded,
    hits,
  });

  const auditChecksum = createHash("sha256")
    .update(canonicalPayload, "utf8")
    .digest("hex");

  const searchSignature = createHmac("sha256", signingSecret)
    .update(auditChecksum, "utf8")
    .digest("hex");

  return {
    hits,
    crossTenantDocsFiltered,
    degradedFallback: degraded,
    auditChecksum,
    searchSignature,
  };
}
