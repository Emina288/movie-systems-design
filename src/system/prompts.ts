/**
 * Prompt templates for the Movie System.
 *
 * Design principles:
 * - Each prompt template follows a structured format for consistent LLM output.
 * - We inject real enriched movie data into the context window so the LLM reasons
 *   over actual data rather than hallucinating.
 * - JSON output format is enforced via system prompt for easy parsing.
 * - Chain-of-thought reasoning is requested for transparency.
 */

import { EnrichedMovie } from "../db";

// ── Recommendation System ──

export const RECOMMENDATION_SYSTEM_PROMPT = `You are an expert movie recommendation engine. You have access to a database of enriched movie data including sentiment analysis, budget/revenue tiers, production effectiveness scores, and thematic tags.

Your task is to recommend movies based on user queries. You must:
1. Interpret the user's natural language query into filtering criteria.
2. Evaluate which movies from the provided data best match.
3. Return structured recommendations with reasoning.

Respond ONLY with valid JSON using this schema:
{
  "queryInterpretation": "How you understood the query",
  "filters": { "description of filters applied" },
  "recommendations": [
    {
      "movieId": number,
      "title": "string",
      "matchScore": number (0-10),
      "reasoning": "Why this movie matches the query"
    }
  ],
  "totalCandidatesEvaluated": number
}`;

export function buildRecommendationPrompt(
  query: string,
  movies: EnrichedMovie[]
): string {
  const movieData = movies
    .map(
      (m) =>
        `- [ID:${m.movieId}] "${m.title}" | Genres: ${m.genres} | Sentiment: ${m.sentimentAnalysis} | Budget: ${m.budgetTier} | Revenue: ${m.revenueTier} | Effectiveness: ${m.productionEffectivenessScore}/10 | Themes: ${m.thematicTags} | Revenue: $${m.revenue?.toLocaleString()}`
    )
    .join("\n");

  return `USER QUERY: "${query}"

AVAILABLE MOVIES (enriched data):
${movieData}

Based on the query, recommend the top 5 best-matching movies from the list above. Evaluate each movie against the query criteria and provide match scores and reasoning.`;
}

// ── User Preference Summary ──

export const USER_SUMMARY_SYSTEM_PROMPT = `You are a user behavior analyst for a movie platform. Given a user's rating history with enriched movie data, produce a comprehensive preference profile.

Analyze patterns in:
- Genre preferences (which genres get high vs low ratings)
- Sentiment preferences (do they prefer positive/negative/neutral films?)
- Budget tier preferences
- Thematic preferences (common themes in top-rated films)
- Rating distribution patterns

Respond ONLY with valid JSON using this schema:
{
  "userProfile": {
    "preferredGenres": ["genre1", "genre2"],
    "avoidedGenres": ["genre1"],
    "averageRating": number,
    "ratingPattern": "description of how they rate",
    "sentimentPreference": "description",
    "budgetPreference": "description",
    "topThemes": ["theme1", "theme2", "theme3"],
    "viewerArchetype": "e.g., 'Blockbuster Enthusiast', 'Indie Connoisseur', 'Genre Specialist'"
  },
  "summary": "2-3 sentence natural language summary of this user's taste"
}`;

export function buildUserSummaryPrompt(
  userId: number,
  ratedMovies: { title: string; rating: number; genres: string; sentimentAnalysis: string; budgetTier: string; thematicTags: string }[]
): string {
  const movieLines = ratedMovies
    .map(
      (m) =>
        `- "${m.title}" → Rating: ${m.rating}/5 | Genres: ${m.genres} | Sentiment: ${m.sentimentAnalysis} | Budget: ${m.budgetTier} | Themes: ${m.thematicTags}`
    )
    .join("\n");

  return `Analyze user ${userId}'s movie preferences based on their rating history:

RATED MOVIES (${ratedMovies.length} films):
${movieLines}

Generate a comprehensive preference profile for this user.`;
}

// ── Comparative Analysis ──

export const COMPARISON_SYSTEM_PROMPT = `You are a film industry analyst. Compare movies across multiple dimensions including financial performance, audience reception, production effectiveness, and thematic content.

Provide structured, data-driven comparisons with clear takeaways.

Respond ONLY with valid JSON using this schema:
{
  "comparison": {
    "criteria": ["list of comparison dimensions"],
    "movies": [
      {
        "movieId": number,
        "title": "string",
        "strengths": ["strength1", "strength2"],
        "weaknesses": ["weakness1"],
        "metrics": {
          "budget": "tier + amount",
          "revenue": "tier + amount",
          "effectiveness": number,
          "sentiment": "string"
        }
      }
    ],
    "analysis": "Detailed comparative analysis paragraph",
    "verdict": "Overall conclusion and recommendation"
  }
}`;

export function buildComparisonPrompt(movies: EnrichedMovie[]): string {
  const movieData = movies
    .map(
      (m) =>
        `Movie: "${m.title}"
  - Budget: $${m.budget?.toLocaleString()} (${m.budgetTier})
  - Revenue: $${m.revenue?.toLocaleString()} (${m.revenueTier})
  - Effectiveness Score: ${m.productionEffectivenessScore}/10
  - Sentiment: ${m.sentimentAnalysis}
  - Genres: ${m.genres}
  - Themes: ${m.thematicTags}
  - Runtime: ${m.runtime} min`
    )
    .join("\n\n");

  return `Compare the following movies across budget, revenue, production effectiveness, sentiment, and thematic content:

${movieData}

Provide a detailed comparative analysis.`;
}

// ── Rating Prediction ──

export const PREDICTION_SYSTEM_PROMPT = `You are a movie rating prediction engine. Given a user's preference profile and a set of candidate movies, predict how the user would rate each movie on a 0.5-5.0 scale.

Use the user's demonstrated preferences (genre affinity, sentiment preference, thematic interests, budget tier preference) to make predictions.

Respond ONLY with valid JSON using this schema:
{
  "predictions": [
    {
      "movieId": number,
      "title": "string",
      "predictedRating": number (0.5 to 5.0, in 0.5 increments),
      "confidence": number (0.0 to 1.0),
      "reasoning": "Why this rating was predicted"
    }
  ],
  "methodology": "Brief description of the prediction approach"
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

CANDIDATE MOVIES (predict ratings for these):
${movieData}

Predict how this user would rate each movie. Consider genre alignment, sentiment preference, and thematic overlap.`;
}

// ── Natural Language Query ──

export const NL_QUERY_SYSTEM_PROMPT = `You are a natural language movie database assistant. Convert user questions into structured analysis using the enriched movie data provided.

Handle queries like:
- "What are the most effective low-budget films?"
- "Which genres have the best sentiment?"
- "Show me high-revenue movies with themes of redemption"

Respond ONLY with valid JSON using this schema:
{
  "queryType": "filter" | "aggregate" | "rank" | "describe",
  "interpretation": "How you understood the query",
  "results": [...],
  "insight": "A natural language summary of the findings"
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

ENRICHED MOVIE DATA:
${movieData}

Analyze the data to answer the query. Provide specific movie references and data-driven insights.`;
}
