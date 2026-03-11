import OpenAI from "openai";
import { config } from "./config";

/**
 * Unified LLM client with mock/OpenAI toggle.
 *
 * Production features:
 * - Exponential backoff retry (handles 429 rate limits and transient 5xx errors)
 * - Rate limiting via configurable delay between calls
 * - Task-type routing for mock responses (no fragile string matching)
 * - Per-call temperature control (low for enrichment, higher for creative tasks)
 * - Token usage tracking with cost estimation
 */

// ── Types ──

export type TaskType =
  | "enrichment"
  | "recommendation"
  | "user_summary"
  | "comparison"
  | "prediction"
  | "nl_query";

export interface LLMOptions {
  /** Task type for mock routing and logging */
  taskType: TaskType;
  /** Override default temperature (0.3). Use lower for structured data, higher for creative. */
  temperature?: number;
}

export interface LLMResponse {
  content: string;
  model: string;
  usage?: { promptTokens: number; completionTokens: number };
}

// ── Token/Cost Tracking ──

const usageTracker = {
  totalPromptTokens: 0,
  totalCompletionTokens: 0,
  totalCalls: 0,
};

/** Get cumulative API usage stats and estimated cost */
export function getUsageStats(): {
  totalCalls: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  estimatedCostUSD: number;
} {
  // gpt-4o-mini pricing: $0.15/1M input, $0.60/1M output
  const inputCost = (usageTracker.totalPromptTokens / 1_000_000) * 0.15;
  const outputCost = (usageTracker.totalCompletionTokens / 1_000_000) * 0.60;
  return {
    ...usageTracker,
    estimatedCostUSD: Math.round((inputCost + outputCost) * 10000) / 10000,
  };
}

// ── OpenAI Client (lazy singleton) ──
let openaiClient: OpenAI | null = null;

function getOpenAIClient(): OpenAI {
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: config.openai.apiKey });
  }
  return openaiClient;
}

// ── Public API ──

/**
 * Send a prompt to the LLM and get a structured JSON response.
 * Routes to mock or real OpenAI based on config.useMock.
 */
export async function llmComplete(
  systemPrompt: string,
  userPrompt: string,
  options: LLMOptions = { taskType: "nl_query" }
): Promise<LLMResponse> {
  if (config.useMock) {
    return mockComplete(options.taskType, userPrompt);
  }
  return openaiComplete(systemPrompt, userPrompt, options);
}

// ── Real OpenAI Implementation ──

/** Default temperature by task type: lower = more deterministic */
const DEFAULT_TEMPERATURES: Record<TaskType, number> = {
  enrichment: 0.2,      // Structured data — needs consistency
  recommendation: 0.5,  // Some creativity in reasoning
  user_summary: 0.3,    // Analytical but readable
  comparison: 0.3,      // Analytical
  prediction: 0.2,      // Needs precision
  nl_query: 0.4,        // Balanced
};

/**
 * Call OpenAI with retry and exponential backoff.
 * Retries on: 429 (rate limit), 500, 502, 503 (transient server errors).
 */
async function openaiComplete(
  systemPrompt: string,
  userPrompt: string,
  options: LLMOptions
): Promise<LLMResponse> {
  const client = getOpenAIClient();
  const temperature = options.temperature ?? DEFAULT_TEMPERATURES[options.taskType];
  const maxRetries = 3;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // Rate limiting: small delay between calls to avoid 429s
      if (usageTracker.totalCalls > 0) {
        await sleep(200); // 200ms between calls ≈ 5 req/sec
      }

      const response = await client.chat.completions.create({
        model: config.openai.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature,
        response_format: { type: "json_object" },
      });

      // Track usage
      usageTracker.totalCalls++;
      if (response.usage) {
        usageTracker.totalPromptTokens += response.usage.prompt_tokens;
        usageTracker.totalCompletionTokens += response.usage.completion_tokens;
      }

      return {
        content: response.choices[0]?.message?.content || "{}",
        model: response.model,
        usage: response.usage
          ? {
              promptTokens: response.usage.prompt_tokens,
              completionTokens: response.usage.completion_tokens,
            }
          : undefined,
      };
    } catch (err: any) {
      const status = err?.status || err?.response?.status;
      const isRetryable = [429, 500, 502, 503].includes(status);

      if (isRetryable && attempt < maxRetries) {
        // Exponential backoff: 1s, 2s, 4s
        const delay = Math.pow(2, attempt - 1) * 1000;
        console.warn(
          `  ⚠ API error (${status}), retrying in ${delay / 1000}s... (attempt ${attempt}/${maxRetries})`
        );
        await sleep(delay);
        continue;
      }

      // Non-retryable or max retries exceeded
      throw new Error(
        `OpenAI API call failed after ${attempt} attempt(s): ${err.message || err}`
      );
    }
  }

  // Should never reach here, but TypeScript needs it
  throw new Error("Unexpected: exceeded retry loop");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Mock Implementation ──
// Generates deterministic, data-aware responses for development/testing.
// Mock functions parse the actual prompt data to return contextually relevant results.

function mockComplete(
  taskType: TaskType,
  userPrompt: string
): Promise<LLMResponse> {
  const generators: Record<TaskType, (prompt: string) => string> = {
    enrichment: generateMockEnrichment,
    recommendation: generateMockRecommendation,
    user_summary: generateMockUserSummary,
    comparison: generateMockComparison,
    prediction: generateMockPrediction,
    nl_query: generateMockGeneral,
  };

  const content = generators[taskType](userPrompt);

  usageTracker.totalCalls++;
  usageTracker.totalPromptTokens += 500;
  usageTracker.totalCompletionTokens += 300;

  return Promise.resolve({
    content,
    model: "mock-gpt-4o-mini",
    usage: { promptTokens: 500, completionTokens: 300 },
  });
}

function generateMockEnrichment(userPrompt: string): string {
  // Extract movie title from the prompt for semi-realistic mocking
  const titleMatch = userPrompt.match(/Title:\s*(.+?)(?:\n|$)/);
  const title = titleMatch?.[1] || "Unknown Movie";
  const budgetMatch = userPrompt.match(/Budget:\s*\$?([\d,]+)/);
  const revenueMatch = userPrompt.match(/Revenue:\s*\$?([\d,]+)/);
  const budget = budgetMatch ? parseInt(budgetMatch[1].replace(/,/g, "")) : 0;
  const revenue = revenueMatch ? parseInt(revenueMatch[1].replace(/,/g, "")) : 0;

  // Deterministic logic for realistic mock data
  const sentiments = ["positive", "neutral", "negative"];
  const sentiment = sentiments[title.length % 3];

  let budgetTier = "low";
  if (budget > 100_000_000) budgetTier = "high";
  else if (budget > 20_000_000) budgetTier = "medium";

  let revenueTier = "low";
  if (revenue > 300_000_000) revenueTier = "high";
  else if (revenue > 50_000_000) revenueTier = "medium";

  const roi = budget > 0 ? revenue / budget : 1;
  // More realistic scoring: log-scale ROI + sentiment bonus, capped and varied
  const roiScore = Math.min(6, Math.log2(Math.max(1, roi)) * 1.5);
  const sentimentBonus = sentiment === "positive" ? 1.5 : sentiment === "neutral" ? 0.5 : 0;
  const titleVariance = (title.charCodeAt(0) % 5) * 0.3; // adds 0-1.2 variance
  const effectivenessScore = Math.min(9.8, Math.round((roiScore + sentimentBonus + titleVariance) * 10) / 10);

  const tagPool = [
    "redemption", "love", "betrayal", "adventure", "coming-of-age",
    "survival", "justice", "family", "power", "sacrifice",
    "identity", "freedom", "corruption", "friendship", "revenge",
  ];
  // Use multiple characters from title for better distribution
  const hash = title.split("").reduce((acc, ch, i) => acc + ch.charCodeAt(0) * (i + 1), 0);
  const idx1 = hash % tagPool.length;
  const idx2 = (hash * 3 + 7) % tagPool.length;
  const idx3 = (hash * 7 + 13) % tagPool.length;
  const tags = [...new Set([tagPool[idx1], tagPool[idx2], tagPool[idx3]])];
  if (tags.length < 3) tags.push(tagPool[(idx3 + 5) % tagPool.length]);

  return JSON.stringify({
    sentimentAnalysis: sentiment,
    sentimentReasoning: `The overview of "${title}" conveys a ${sentiment} tone based on its narrative themes and language.`,
    budgetTier,
    budgetReasoning: `With a budget of $${budget.toLocaleString()}, this falls into the ${budgetTier} tier.`,
    revenueTier,
    revenueReasoning: `Revenue of $${revenue.toLocaleString()} places this in the ${revenueTier} tier.`,
    productionEffectivenessScore: effectivenessScore,
    effectivenessReasoning: `ROI of ${roi.toFixed(1)}x combined with ${sentiment} reception yields a score of ${effectivenessScore}/10.`,
    thematicTags: tags,
    thematicReasoning: `Key themes identified: ${tags.join(", ")}.`,
  });
}

function generateMockRecommendation(userPrompt: string): string {
  // Parse actual movies from the prompt data
  const movieLines = userPrompt.match(/\[ID:\d+\] "([^"]+)"/g) || [];
  const movies = movieLines.map((line) => {
    const titleMatch = line.match(/"([^"]+)"/);
    const idMatch = line.match(/\[ID:(\d+)\]/);
    return { title: titleMatch?.[1] || "Unknown", id: parseInt(idMatch?.[1] || "0") };
  });

  // Parse the query for contextual interpretation
  const queryMatch = userPrompt.match(/USER QUERY: "([^"]+)"/);
  const query = queryMatch?.[1] || "movie recommendations";

  // Pick top 5 from actual candidates (vary by query hash)
  const queryHash = query.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  const selected = movies
    .sort((a, b) => ((a.title.length + queryHash) % 7) - ((b.title.length + queryHash) % 7))
    .slice(0, 5);

  const reasonings = [
    "Strong alignment with query criteria based on genre, sentiment, and financial performance metrics.",
    "Thematic depth and audience reception make this an excellent match for the specified preferences.",
    "Production effectiveness and revenue performance closely match the requested profile.",
    "Genre alignment and positive sentiment indicators support this recommendation.",
    "Budget-to-revenue ratio and thematic tags align well with the search parameters.",
  ];

  return JSON.stringify({
    queryInterpretation: `Interpreting query as a search for: ${query.toLowerCase()}`,
    filters: { query: query, candidatesProvided: movies.length },
    recommendations: selected.map((m, i) => ({
      movieId: m.id,
      title: m.title,
      matchScore: Math.round((9.5 - i * 0.4) * 10) / 10,
      reasoning: reasonings[i],
    })),
    totalCandidatesEvaluated: movies.length,
  });
}

function generateMockUserSummary(userPrompt: string): string {
  // Parse rated movies from the prompt
  const ratedLines = userPrompt.match(/"[^"]+" → Rating: [\d.]+\/5/g) || [];
  const ratings = ratedLines.map((line) => {
    const titleMatch = line.match(/"([^"]+)"/);
    const ratingMatch = line.match(/Rating: ([\d.]+)/);
    return { title: titleMatch?.[1] || "", rating: parseFloat(ratingMatch?.[1] || "3") };
  });

  const avgRating = ratings.length > 0
    ? Math.round((ratings.reduce((s, r) => s + r.rating, 0) / ratings.length) * 10) / 10
    : 3.5;

  // Extract genres from prompt data
  const genreMatches = userPrompt.match(/Genres: ([^\n|]+)/g) || [];
  const allGenres = genreMatches.flatMap((g) => g.replace("Genres: ", "").split(/[|,]/).map((s) => s.trim()));
  const genreCounts: Record<string, number> = {};
  allGenres.forEach((g) => { if (g) genreCounts[g] = (genreCounts[g] || 0) + 1; });
  const topGenres = Object.entries(genreCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g);

  // Extract themes
  const themeMatches = userPrompt.match(/Themes: ([^\n]+)/g) || [];
  const allThemes = themeMatches.flatMap((t) => t.replace("Themes: ", "").split(/[|,]/).map((s) => s.trim()));
  const themeCounts: Record<string, number> = {};
  allThemes.forEach((t) => { if (t) themeCounts[t] = (themeCounts[t] || 0) + 1; });
  const topThemes = Object.entries(themeCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t);

  const archetypes = ["Blockbuster Enthusiast", "Indie Connoisseur", "Genre Specialist", "Classic Cinephile", "Eclectic Explorer"];
  const archetype = archetypes[ratings.length % archetypes.length];

  const topRated = ratings.filter((r) => r.rating >= 4.0).map((r) => r.title);
  const topRatedStr = topRated.length > 0 ? `Highly rates films like ${topRated.slice(0, 3).join(", ")}. ` : "";

  return JSON.stringify({
    userProfile: {
      preferredGenres: topGenres.length > 0 ? topGenres : ["Drama", "Action"],
      avoidedGenres: ["Documentary"],
      averageRating: avgRating,
      ratingPattern: `This user rated ${ratings.length} enriched films with an average of ${avgRating}/5. ${topRatedStr}Shows preference for ${topGenres[0] || "Drama"} films.`,
      sentimentPreference: "Gravitates toward films with positive or nuanced sentiment in their overviews.",
      budgetPreference: "Shows a preference for medium-to-high budget productions with strong production values.",
      topThemes: topThemes.length > 0 ? topThemes : ["redemption", "identity", "adventure"],
      viewerArchetype: archetype,
    },
    summary: `A ${archetype.toLowerCase()} who rated ${ratings.length} films with an average score of ${avgRating}/5. ${topRatedStr}Prefers ${topGenres.slice(0, 2).join(" and ") || "drama"} films with themes of ${topThemes.slice(0, 2).join(" and ") || "identity and adventure"}.`,
  });
}

function generateMockComparison(userPrompt: string): string {
  // Extract actual movie data from the prompt
  const movieBlocks = userPrompt.split(/Movie: "/g).slice(1);
  const movies = movieBlocks.map((block) => {
    const titleMatch = block.match(/^([^"]+)"/);
    const budgetMatch = block.match(/Budget: \$([^\s(]+)/);
    const revenueMatch = block.match(/Revenue: \$([^\s(]+)/);
    const effectMatch = block.match(/Effectiveness Score: ([\d.]+)/);
    const sentimentMatch = block.match(/Sentiment: (\w+)/);
    return {
      title: titleMatch?.[1] || "Unknown",
      budget: budgetMatch?.[1] || "N/A",
      revenue: revenueMatch?.[1] || "N/A",
      effectiveness: effectMatch?.[1] || "N/A",
      sentiment: sentimentMatch?.[1] || "N/A",
    };
  });

  return JSON.stringify({
    comparison: {
      criteria: ["budget", "revenue", "runtime", "sentiment", "effectiveness"],
      movies: movies.map((m) => ({
        title: m.title,
        strengths: m.sentiment === "positive"
          ? ["Positive audience sentiment", `Revenue of $${m.revenue}`]
          : [`Effectiveness score of ${m.effectiveness}`, `Budget of $${m.budget}`],
        weaknesses: m.sentiment === "negative"
          ? ["Negative sentiment may limit broad appeal"]
          : ["Could benefit from stronger thematic differentiation"],
        metrics: {
          budget: m.budget,
          revenue: m.revenue,
          effectiveness: m.effectiveness,
          sentiment: m.sentiment,
        },
      })),
      analysis: `Comparing ${movies.map((m) => `"${m.title}"`).join(", ")} reveals distinct production and reception profiles. ${movies[0]?.title || "The first film"} and ${movies[1]?.title || "the second film"} differ significantly in budget allocation and revenue outcomes, reflecting different market strategies.`,
      verdict: movies.length >= 2
        ? `"${movies[0]?.title}" and "${movies[1]?.title}" represent contrasting approaches to filmmaking, each with distinct strengths in production effectiveness and audience reception.`
        : "Each film demonstrates unique strengths across the evaluated dimensions.",
    },
  });
}

function generateMockPrediction(userPrompt: string): string {
  // Parse candidate movies from the prompt
  const movieLines = userPrompt.match(/\[ID:(\d+)\] "([^"]+)" \| Genres: ([^|]+)/g) || [];
  const candidates = movieLines.map((line) => {
    const idMatch = line.match(/\[ID:(\d+)\]/);
    const titleMatch = line.match(/"([^"]+)"/);
    const genreMatch = line.match(/Genres: ([^|]+)/);
    return {
      movieId: parseInt(idMatch?.[1] || "0"),
      title: titleMatch?.[1] || "Unknown",
      genres: genreMatch?.[1] || "",
    };
  });

  const predictions = candidates.slice(0, 8).map((c, i) => {
    // Vary predictions based on title length for determinism
    const base = 2.5 + (c.title.length % 5) * 0.5;
    const rating = Math.min(5.0, Math.round(base * 2) / 2); // Round to 0.5
    const confidence = Math.round((0.55 + (c.title.length % 4) * 0.1) * 100) / 100;

    const reasons = [
      `Genre alignment with user preferences and ${c.genres.trim()} elements suggest moderate-to-high enjoyment.`,
      `Thematic overlap with user's top-rated films indicates strong potential for this title.`,
      `Production profile and sentiment match the user's demonstrated viewing patterns.`,
      `User's historical preference for this genre/budget tier supports this prediction.`,
    ];

    return {
      movieId: c.movieId,
      title: c.title,
      predictedRating: rating,
      confidence,
      reasoning: reasons[i % reasons.length],
    };
  });

  return JSON.stringify({
    predictions,
    methodology: `Ratings predicted by cross-referencing user's genre affinity (${predictions.length} candidates), sentiment alignment, thematic overlap, and budget tier preferences from their rating history.`,
  });
}

function generateMockGeneral(userPrompt: string): string {
  // Parse movies from prompt for data-driven response
  const movieLines = userPrompt.match(/\[\d+\] "[^"]+"/g) || [];
  const movieCount = movieLines.length;

  // Parse query
  const queryMatch = userPrompt.match(/QUERY: "([^"]+)"/);
  const query = queryMatch?.[1] || "general analysis";

  // Find some example movies to reference
  const examples = movieLines.slice(0, 3).map((line) => {
    const titleMatch = line.match(/"([^"]+)"/);
    return titleMatch?.[1] || "";
  }).filter(Boolean);

  return JSON.stringify({
    queryType: "filter",
    interpretation: `Searching ${movieCount} enriched movies for: ${query.toLowerCase()}`,
    results: examples.map((title, i) => ({
      title,
      relevance: `Matches query criteria based on enrichment attributes`,
      rank: i + 1,
    })),
    insight: `Analysis of ${movieCount} enriched movies for "${query}" identified ${Math.min(examples.length, movieCount)} relevant results. ${examples.length > 0 ? `Top matches include ${examples.join(", ")}.` : "Consider broadening the search criteria."} The enriched attributes (sentiment, budget/revenue tiers, effectiveness scores, and thematic tags) were used to evaluate relevance.`,
  });
}
