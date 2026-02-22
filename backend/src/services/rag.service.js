import { createEmbedding } from "./embedding.service.js";
import { index } from "./pinecone.service.js";
import { openai } from "../config/openai.js";

const KNOWN_CATEGORIES = new Set([
  "Technique",
  "Ingredient",
  "Style",
  "Recipe",
  "General",
]);

const COOKING_KEYWORDS = [
  "recipe",
  "breakfast",
  "lunch",
  "dinner",
  "snack",
  "menu",
  "plan",
  "cook",
  "cooking",
  "dish",
  "ingredient",
  "ingredients",
  "substitute",
  "substitution",
  "step",
  "steps",
  "method",
  "bake",
  "boil",
  "fry",
  "grill",
  "saute",
  "steam",
  "roast",
  "seasoning",
  "sauce",
  "marinate",
  "ceviche",
  "sushi",
  "nikkei",
  "meal",
  "food",
];

const CASUAL_PATTERNS = [
  /^(hi|hello|hey|yo)\b/i,
  /^(good morning|good afternoon|good evening)\b/i,
  /^my name is\b/i,
  /^who are you\b/i,
  /^thanks?\b/i,
];

const getIntEnv = (name, fallback, { min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY } = {}) => {
  const raw = Number.parseInt(process.env[name] || "", 10);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
};

const getFloatEnv = (name, fallback, { min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY } = {}) => {
  const raw = Number.parseFloat(process.env[name] || "");
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
};

const getMaxContextChars = () => {
  return getIntEnv("RAG_MAX_CONTEXT_CHARS", 12000, { min: 1000, max: 40000 });
};

const getMinScore = () => {
  return getFloatEnv("RAG_MIN_SCORE", 0.2, { min: 0, max: 1 });
};

const getMinMatches = () => {
  return getIntEnv("RAG_MIN_MATCHES", 1, { min: 1, max: 10 });
};

const getModel = () => process.env.RAG_MODEL?.trim() || "gpt-4o-mini";

const getTemperature = (queryType) => {
  const defaultTemp = queryType === "recipe_generation" ? 0.55 : 0.25;
  return getFloatEnv("RAG_TEMPERATURE", defaultTemp, { min: 0, max: 1.2 });
};

const normalizeCategory = (category) => {
  if (typeof category !== "string") return "General";
  const trimmed = category.trim();
  if (!trimmed) return "General";
  if (KNOWN_CATEGORIES.has(trimmed)) return trimmed;
  return "General";
};

const normalizeSource = (sourceFile) => {
  if (typeof sourceFile !== "string") return "unknown";
  const value = sourceFile.trim();
  return value || "unknown";
};

const normalizeText = (text) => {
  if (typeof text !== "string") return "";
  return text.replace(/\s+/g, " ").trim();
};

const isLikelyCookingQuestion = (text) => {
  const normalized = normalizeText(text).toLowerCase();
  if (!normalized) return false;
  return COOKING_KEYWORDS.some((keyword) => normalized.includes(keyword));
};

const isCasualMessage = (text) => {
  const normalized = normalizeText(text);
  if (!normalized) return false;
  return CASUAL_PATTERNS.some((pattern) => pattern.test(normalized));
};

const classifyQueryType = (text) => {
  const normalized = normalizeText(text).toLowerCase();
  if (!normalized) return "casual";
  if (isCasualMessage(normalized)) return "casual";

  const recipeSignals = [
    "recipe",
    "how to make",
    "step by step",
    "ingredients",
    "dinner plan",
    "meal plan",
  ];

  if (recipeSignals.some((signal) => normalized.includes(signal))) {
    return "recipe_generation";
  }

  if (isLikelyCookingQuestion(normalized)) {
    return "cooking_qa";
  }

  return "casual";
};

const getNonCookingReply = (text) => {
  const normalized = normalizeText(text);
  const match = normalized.match(/^my name is\s+(.+)$/i);
  if (match?.[1]) {
    const name = match[1].trim().replace(/[.!?]+$/, "");
    if (name) {
      return `Nice to meet you, ${name}. I can help with recipes, ingredients, and cooking methods from your uploaded files.`;
    }
  }

  return "I can help with recipe and cooking questions from your uploaded files. Try asking for a dish, ingredient substitution, or step-by-step method.";
};

const sanitizeModelAnswer = (text) => {
  if (typeof text !== "string") return "";

  return text
    .replace(/\r/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/`{1,3}/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

const dedupeMatches = (items) => {
  const seen = new Set();
  const out = [];

  for (const item of items) {
    const source = normalizeSource(item.sourceFile);
    const chunkIndex = Number.isFinite(item.chunkIndex) ? item.chunkIndex : "na";
    const textSig = item.text.slice(0, 180);
    const key = `${source}:${chunkIndex}:${textSig}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }

  return out;
};

const buildContext = (items, maxChars) => {
  const grouped = {
    Technique: [],
    Ingredient: [],
    Style: [],
    Recipe: [],
    General: [],
  };

  for (const item of items) {
    const source = normalizeSource(item.sourceFile);
    const section = normalizeCategory(item.category);
    grouped[section].push(`[Source: ${source} | Score: ${item.score.toFixed(3)}] ${item.text}`);
  }

  let context = "";
  for (const [section, sectionItems] of Object.entries(grouped)) {
    if (sectionItems.length === 0) continue;
    const sectionBlock = `\n### ${section}\n${sectionItems.join("\n\n")}\n`;
    if (context.length + sectionBlock.length > maxChars) break;
    context += sectionBlock;
  }

  return context.trim();
};

const getMetadataText = (metadata) => {
  return normalizeText(
    metadata?.text ||
      metadata?.content ||
      metadata?.chunk ||
      metadata?.pageContent ||
      ""
  );
};

const getAdaptiveMinScore = (matches) => {
  const hardMin = getMinScore();
  const top = matches[0]?.score ?? 0;
  if (!top) return hardMin;
  const adaptive = top * 0.55;
  return Math.max(hardMin, adaptive);
};

const buildPrompt = ({ queryType, queryText, context, sourceList }) => {
  const base = [
    "You are a culinary RAG assistant.",
    "Ground answers in provided context first.",
    "If context is insufficient, clearly say what is missing.",
    "Do not use Markdown symbols such as *, **, #, or backticks.",
  ];

  if (queryType === "recipe_generation") {
    return [
      ...base,
      "",
      "Output format:",
      "Recipe Name: ...",
      "Description: ...",
      "Ingredients:",
      "- ...",
      "Steps:",
      "1. ...",
      "Techniques Used: ...",
      "Sources Combined: ...",
      "",
      `Retrieved Sources: ${sourceList}`,
      "",
      "Context:",
      context,
      "",
      `User Request: ${queryText}`,
    ].join("\n");
  }

  return [
    ...base,
    "",
    "Provide a concise cooking answer with practical steps.",
    "End with: Sources Combined: ...",
    "",
    `Retrieved Sources: ${sourceList}`,
    "",
    "Context:",
    context,
    "",
    `User Request: ${queryText}`,
  ].join("\n");
};

export const generateAnswerDetailed = async (question, { topK = 10 } = {}) => {
  const queryText = typeof question === "string" ? question.trim() : "";
  if (!queryText) {
    return {
      answer: "Please provide a cooking question so I can help.",
      sources: [],
    };
  }

  const queryType = classifyQueryType(queryText);

  if (queryType === "casual") {
    return {
      answer: getNonCookingReply(queryText),
      sources: [],
    };
  }

  const queryEmbedding = await createEmbedding(queryText);
  const safeTopK = Number.isFinite(topK) ? Math.min(20, Math.max(1, Math.trunc(topK))) : 10;

  const namespace = process.env.PINECONE_NAMESPACE?.trim();
  const results = await index.query({
    vector: queryEmbedding,
    topK: safeTopK,
    includeMetadata: true,
    ...(namespace ? { namespace } : {}),
  });

  const rawMatches = (results?.matches ?? [])
    .map((match) => {
      const metadata = match?.metadata || {};
      return {
        score: typeof match?.score === "number" ? match.score : 0,
        text: getMetadataText(metadata),
        sourceFile: normalizeSource(metadata.sourceFile),
        chunkIndex:
          typeof metadata.chunkIndex === "number" ? metadata.chunkIndex : Number.NaN,
        category: normalizeCategory(metadata.category),
      };
    })
    .filter((item) => item.text.length >= 20)
    .sort((a, b) => b.score - a.score);

  const adaptiveMinScore = getAdaptiveMinScore(rawMatches);
  const matches = dedupeMatches(rawMatches.filter((item) => item.score >= adaptiveMinScore));
  const maxContextChars = getMaxContextChars();
  const context = buildContext(matches, maxContextChars);

  const sources = [...new Set(matches.map((m) => m.sourceFile).filter((s) => s !== "unknown"))];

  if (!context || matches.length < getMinMatches()) {
    return {
      answer:
        "I could not find enough relevant information in your uploaded files. Try a more specific question or upload more documents.",
      sources: [],
    };
  }

  const sourceList = sources.length ? sources.join(", ") : "No explicit sources found";
  const userPrompt = buildPrompt({ queryType, queryText, context, sourceList });

  let answer = "I could not generate a complete answer at the moment.";
  try {
    const completion = await openai.chat.completions.create({
      model: getModel(),
      messages: [
        {
          role: "user",
          content: userPrompt,
        },
      ],
      temperature: getTemperature(queryType),
    });

    answer = sanitizeModelAnswer(completion.choices?.[0]?.message?.content?.trim() || answer);
  } catch (error) {
    answer = "I could not generate a complete answer at the moment. Please try again.";
  }

  return { answer, sources };
};

export const generateAnswer = async (question) => {
  const { answer } = await generateAnswerDetailed(question);
  return answer;
};
