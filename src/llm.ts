import OpenAI from "openai";
import { config } from "./config";

/**
 * Unified LLM client that switches between mock responses and real OpenAI calls.
 * To switch to real calls: set USE_MOCK=false and OPENAI_API_KEY in .env
 */

let openaiClient: OpenAI | null = null;

function getOpenAIClient(): OpenAI {
  if (!openaiClient) {
    openaiClient = new OpenAI({ apiKey: config.openai.apiKey });
  }
  return openaiClient;
}

export interface LLMResponse {
  content: string;
  model: string;
  usage?: { promptTokens: number; completionTokens: number };
}

/**
 * Send a prompt to the LLM and get a response.
 * Uses mock responses when USE_MOCK=true, real OpenAI API otherwise.
 */
export async function llmComplete(
  systemPrompt: string,
  userPrompt: string
): Promise<LLMResponse> {
  if (config.useMock) {
    return mockComplete(systemPrompt, userPrompt);
  }
  return openaiComplete(systemPrompt, userPrompt);
}

// ── Real OpenAI Implementation ──

async function openaiComplete(
  systemPrompt: string,
  userPrompt: string
): Promise<LLMResponse> {
  const client = getOpenAIClient();
  const response = await client.chat.completions.create({
    model: config.openai.model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.3,
    response_format: { type: "json_object" },
  });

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
}

// ── Mock Implementation ──
// Generates deterministic, realistic-looking responses for development/testing.

function mockComplete(
  systemPrompt: string,
  userPrompt: string
): Promise<LLMResponse> {
  let content: string;

  if (systemPrompt.includes("film analyst") && systemPrompt.includes("enrich")) {
    content = generateMockEnrichment(userPrompt);
  } else if (systemPrompt.includes("prediction engine")) {
    content = generateMockPrediction(userPrompt);
  } else if (systemPrompt.includes("behavior analyst")) {
    content = generateMockUserSummary(userPrompt);
  } else if (systemPrompt.includes("film industry analyst") || systemPrompt.includes("Compare movies")) {
    content = generateMockComparison(userPrompt);
  } else if (systemPrompt.includes("recommendation engine")) {
    content = generateMockRecommendation(userPrompt);
  } else if (systemPrompt.includes("database assistant")) {
    content = generateMockGeneral(userPrompt);
  } else {
    content = generateMockGeneral(userPrompt);
  }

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
