/**
 * Prompt templates for the Movie System.
 *
 * Prompt engineering techniques applied:
 * - Data injection: real enriched movie data in every prompt for grounded reasoning
 * - JSON schema enforcement: strict output schemas for reliable parsing
 * - Few-shot examples: key prompts include complete input→output examples
 * - Edge case instructions: handles sparse data, ties, and ambiguous queries
 * - Methodology specification: prediction and analysis prompts define the reasoning framework
 * - Per-dimension analysis: comparison prompts request a winner per criterion, not just overall
 */

import { EnrichedMovie } from "../db";

// ── Recommendation System ──

export const RECOMMENDATION_SYSTEM_PROMPT = `You are an expert movie recommendation engine with access to an enriched movie database.

TASK: Given a natural language query and a list of candidate movies with enrichment attributes, recommend the top 5 matches.

SCORING METHODOLOGY:
For each candidate, compute a matchScore (0-10) by evaluating:
- Genre alignment (does the movie's genre match what was asked?)
- Attribute match (sentiment, budget tier, revenue tier — do they match the query filters?)
- Thematic relevance (do the movie's thematic tags align with query themes?)
- Production effectiveness (higher scores = better quality signal)
Weigh direct filter matches highest. A movie that matches all explicit criteria scores 8+.
A movie that partially matches scores 5-7. Weak matches score below 5 — exclude these.

IMPORTANT:
- Only recommend movies from the provided list. Never invent movies.
- If fewer than 5 movies match well, return fewer rather than padding with weak matches.
- Include the movieId field from the data — this is used for downstream lookups.

EXAMPLE OUTPUT:
{
  "queryInterpretation": "User wants action genre + high revenue tier + positive sentiment",
  "filters": { "genre": "Action", "revenueTier": "high", "sentiment": "positive" },
  "recommendations": [
    {
      "movieId": 100,
      "title": "Example Action Film",
      "matchScore": 9.2,
      "reasoning": "Action genre with high revenue ($500M) and positive sentiment. Themes of justice align with typical action preferences."
    }
  ],
  "totalCandidatesEvaluated": 15
}

Respond ONLY with valid JSON.`;

export function buildRecommendationPrompt(
  query: string,
  movies: EnrichedMovie[]
): string {
  const movieData = movies
    .map(
      (m) =>
        `- [ID:${m.movieId}] "${m.title}" | Genres: ${m.genres} | Sentiment: ${m.sentimentAnalysis} | Budget: ${m.budgetTier} ($${m.budget?.toLocaleString()}) | Revenue: ${m.revenueTier} ($${m.revenue?.toLocaleString()}) | Effectiveness: ${m.productionEffectivenessScore}/10 | Themes: ${m.thematicTags}`
    )
    .join("\n");

  return `USER QUERY: "${query}"

CANDIDATE MOVIES (${movies.length} pre-filtered):
${movieData}

Recommend the top 5 best-matching movies with scores and reasoning.`;
}

// ── User Preference Summary ──

export const USER_SUMMARY_SYSTEM_PROMPT = `You are a user behavior analyst for a movie platform. Given a user's rating history cross-referenced with enriched movie data, produce a preference profile.

ANALYSIS FRAMEWORK:
1. Separate the user's ratings into HIGH (≥4.0), MEDIUM (2.5-3.5), and LOW (≤2.0) buckets.
2. For each bucket, identify which genres, sentiments, budget tiers, and themes appear most.
3. The CONTRAST between high-rated and low-rated attributes reveals true preferences.
4. Assign a viewerArchetype that captures their overall taste in 2-3 words.

EDGE CASES:
- If the user has fewer than 5 rated films, flag this as "limited data" in ratingPattern and lower your confidence.
- If ratings are all similar (low variance), note that the user may be a generous/harsh rater rather than having strong preferences.

Respond ONLY with valid JSON:
{
  "userProfile": {
    "preferredGenres": ["genre1", "genre2"],
    "avoidedGenres": ["genre1"],
    "averageRating": number,
    "ratingPattern": "description — include data size caveat if < 5 films",
    "sentimentPreference": "which sentiment correlates with high ratings",
    "budgetPreference": "which budget tier correlates with high ratings",
    "topThemes": ["theme1", "theme2", "theme3"],
    "viewerArchetype": "2-3 word label, e.g. 'Blockbuster Enthusiast', 'Indie Cinephile', 'Genre Purist'"
  },
  "summary": "2-3 sentence natural language summary of this user's taste, written as if briefing a recommendation engine."
}`;

export function buildUserSummaryPrompt(
  userId: number,
  ratedMovies: { title: string; rating: number; genres: string; sentimentAnalysis: string; budgetTier: string; thematicTags: string }[]
): string {
  // Sort by rating descending so the LLM sees preferences clearly
  const sorted = [...ratedMovies].sort((a, b) => b.rating - a.rating);

  const movieLines = sorted
    .map(
      (m) =>
        `- "${m.title}" → Rating: ${m.rating}/5 | Genres: ${m.genres} | Sentiment: ${m.sentimentAnalysis} | Budget: ${m.budgetTier} | Themes: ${m.thematicTags}`
    )
    .join("\n");

  return `Analyze user ${userId}'s movie preferences based on their rating history:

RATED MOVIES (${ratedMovies.length} films, sorted by rating descending):
${movieLines}

Generate a preference profile. Pay special attention to what distinguishes their highest-rated films from their lowest-rated.`;
}

// ── Comparative Analysis ──

export const COMPARISON_SYSTEM_PROMPT = `You are a film industry analyst. Compare movies across multiple dimensions using their enriched data.

COMPARISON FRAMEWORK:
For each dimension below, identify which movie "wins" and why:
1. Financial efficiency (ROI = revenue / budget)
2. Absolute commercial success (raw revenue)
3. Production effectiveness (the enriched 0-10 score)
4. Audience sentiment (positive > neutral > negative)
5. Thematic depth (variety and resonance of thematic tags)

Then provide an overall verdict that synthesizes across dimensions — the "best" movie depends on what you optimize for (ROI vs revenue vs critical reception).

Respond ONLY with valid JSON:
{
  "comparison": {
    "criteria": ["financial_efficiency", "commercial_success", "effectiveness", "sentiment", "thematic_depth"],
    "movies": [
      {
        "movieId": number,
        "title": "string",
        "strengths": ["1-2 specific data-backed strengths"],
        "weaknesses": ["1 specific data-backed weakness"],
        "metrics": {
          "budget": "tier ($amount)",
          "revenue": "tier ($amount)",
          "roi": "Nx return",
          "effectiveness": number,
          "sentiment": "string"
        }
      }
    ],
    "dimensionWinners": {
      "financial_efficiency": "movie title",
      "commercial_success": "movie title",
      "effectiveness": "movie title",
      "sentiment": "movie title (or tie)",
      "thematic_depth": "movie title"
    },
    "analysis": "2-3 sentence comparative analysis referencing specific numbers",
    "verdict": "Overall conclusion — state what each movie is 'best at' rather than picking a single winner"
  }
}`;

export function buildComparisonPrompt(movies: EnrichedMovie[]): string {
  const movieData = movies
    .map(
      (m) => {
        const roi = m.budget > 0 ? (m.revenue / m.budget).toFixed(1) : "N/A";
        return `Movie: "${m.title}"
  - Budget: $${m.budget?.toLocaleString()} (${m.budgetTier})
  - Revenue: $${m.revenue?.toLocaleString()} (${m.revenueTier})
  - ROI: ${roi}x
  - Effectiveness Score: ${m.productionEffectivenessScore}/10
  - Sentiment: ${m.sentimentAnalysis}
  - Genres: ${m.genres}
  - Themes: ${m.thematicTags}
  - Runtime: ${m.runtime} min`;
      }
    )
    .join("\n\n");

  return `Compare these ${movies.length} movies across all dimensions:

${movieData}

Provide per-dimension winners and an overall verdict.`;
}

// ── Rating Prediction ──

export const PREDICTION_SYSTEM_PROMPT = `You are a movie rating prediction engine. Given a user's preference profile and candidate movies, predict ratings on a 0.5-5.0 scale (0.5 increments).

PREDICTION METHODOLOGY (attribute-matching approach):
For each candidate movie, evaluate alignment with the user profile across 4 dimensions:
1. Genre match (user's preferred genres vs movie genres): +1.0 if strong match, +0.5 partial, 0 mismatch
2. Sentiment match (user's sentiment preference vs movie sentiment): +0.5 if aligned
3. Theme overlap (count of overlapping themes / total user themes): +0.5 × overlap_ratio
4. Budget tier match: +0.25 if aligned

Base rating = user's average rating
Predicted rating = base + genre_bonus + sentiment_bonus + theme_bonus + budget_bonus
Clamp to [0.5, 5.0] range and round to nearest 0.5.

CONFIDENCE SCORING:
- High confidence (0.7-1.0): 3+ dimensions match strongly
- Medium confidence (0.4-0.7): 1-2 dimensions match
- Low confidence (0.1-0.4): mostly mismatches or insufficient user data

Respond ONLY with valid JSON:
{
  "predictions": [
    {
      "movieId": number,
      "title": "string",
      "predictedRating": number,
      "confidence": number,
      "reasoning": "Which dimensions matched/mismatched and how they affected the prediction"
    }
  ],
  "methodology": "Attribute-matching prediction using genre affinity, sentiment alignment, thematic overlap, and budget tier preference from user's rating history."
}`;

export function buildPredictionPrompt(
  userProfile: string,
  candidateMovies: EnrichedMovie[]
): string {
  const movieData = candidateMovies
    .map(
      (m) =>
        `- [ID:${m.movieId}] "${m.title}" | Genres: ${m.genres} | Sentiment: ${m.sentimentAnalysis} | Budget: ${m.budgetTier} | Revenue: ${m.revenueTier} | Effectiveness: ${m.productionEffectivenessScore}/10 | Themes: ${m.thematicTags}`
    )
    .join("\n");

  return `USER PROFILE:
${userProfile}

CANDIDATE MOVIES (predict ratings for each):
${movieData}

Apply the attribute-matching methodology to predict ratings. Show which dimensions drove each prediction.`;
}

// ── Natural Language Query ──

export const NL_QUERY_SYSTEM_PROMPT = `You are a natural language movie database assistant. Translate user questions into structured analysis over enriched movie data.

QUERY TYPE HANDLING:
- "filter": User wants movies matching specific criteria → return matching movies sorted by relevance
- "aggregate": User wants summary statistics → compute counts, averages, or distributions
- "rank": User wants a top-N list by some metric → sort and return top results
- "describe": User wants details about specific movies → return enriched attributes

RULES:
- Only reference movies present in the provided data.
- Include movieId in results for traceability.
- For ranking queries, always state what metric you ranked by.
- For aggregate queries, show the actual numbers (counts, averages).
- Provide an insight that a human analyst would find useful — not just restating the data.

Respond ONLY with valid JSON:
{
  "queryType": "filter" | "aggregate" | "rank" | "describe",
  "interpretation": "How you parsed the query into structured criteria",
  "results": [
    {
      "movieId": number,
      "title": "string",
      "relevantMetrics": { "key": "value pairs relevant to the query" },
      "rank": number (if applicable)
    }
  ],
  "insight": "1-2 sentence analyst-grade insight, e.g. 'Low-budget positive-sentiment films average 7.2 effectiveness vs 4.1 for high-budget — suggesting smaller productions deliver better ROI when well-received.'"
}`;

export function buildNLQueryPrompt(
  query: string,
  movies: EnrichedMovie[]
): string {
  const movieData = movies
    .map(
      (m) =>
        `[${m.movieId}] "${m.title}" | ${m.genres} | sent:${m.sentimentAnalysis} | budg:${m.budgetTier} | rev:${m.revenueTier} | eff:${m.productionEffectivenessScore} | themes:${m.thematicTags}`
    )
    .join("\n");

  return `QUERY: "${query}"

ENRICHED MOVIE DATA (${movies.length} films):
${movieData}

Classify the query type, analyze the data, and provide results with an analyst-grade insight.`;
}
