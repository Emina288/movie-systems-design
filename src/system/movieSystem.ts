import {
  getEnrichedMovies,
  getUserRatings,
  getUsersWithEnrichedRatings,
  EnrichedMovie,
} from "../db";
import { llmComplete } from "../llm";
import {
  RECOMMENDATION_SYSTEM_PROMPT,
  buildRecommendationPrompt,
  USER_SUMMARY_SYSTEM_PROMPT,
  buildUserSummaryPrompt,
  COMPARISON_SYSTEM_PROMPT,
  buildComparisonPrompt,
  PREDICTION_SYSTEM_PROMPT,
  buildPredictionPrompt,
  NL_QUERY_SYSTEM_PROMPT,
  buildNLQueryPrompt,
} from "./prompts";

// ── Response Types ──

interface Recommendation {
  movieId: number;
  title: string;
  matchScore: number;
  reasoning: string;
}

interface RecommendationResult {
  queryInterpretation: string;
  filters: Record<string, string>;
  recommendations: Recommendation[];
  totalCandidatesEvaluated: number;
}

interface UserProfile {
  preferredGenres: string[];
  avoidedGenres: string[];
  averageRating: number;
  ratingPattern: string;
  sentimentPreference: string;
  budgetPreference: string;
  topThemes: string[];
  viewerArchetype: string;
}

interface UserSummaryResult {
  userProfile: UserProfile;
  summary: string;
}

interface ComparisonResult {
  comparison: {
    criteria: string[];
    movies: {
      title: string;
      strengths: string[];
      weaknesses: string[];
      metrics: Record<string, string | number>;
    }[];
    dimensionWinners?: Record<string, string>;
    analysis: string;
    verdict: string;
  };
}

interface PredictionResult {
  predictions: {
    movieId: number;
    title: string;
    predictedRating: number;
    confidence: number;
    reasoning: string;
  }[];
  methodology: string;
}

interface NLQueryResult {
  queryType: "filter" | "aggregate" | "rank" | "describe";
  interpretation: string;
  results: any[];
  insight: string;
}

interface ErrorResult {
  error: string;
  suggestion?: string;
  availableUsers?: number[];
  availableIds?: { id: number; title: string }[];
}

/**
 * Safely parse JSON from an LLM response.
 * Handles markdown-wrapped JSON and malformed responses.
 */
function safeParseLLMResponse<T>(content: string): T {
  // Try direct parse first
  try {
    return JSON.parse(content);
  } catch {
    // Try extracting JSON from markdown wrapping
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }
    throw new Error(`Failed to parse LLM response as JSON: ${content.substring(0, 200)}`);
  }
}

/**
 * MovieSystem: LLM-integrated engine for movie recommendations,
 * user profiling, comparative analysis, and rating predictions.
 */
export class MovieSystem {
  private enrichedMovies: EnrichedMovie[] = [];

  /** Load enriched movies into memory for fast access */
  initialize(): void {
    this.enrichedMovies = getEnrichedMovies();
    if (this.enrichedMovies.length === 0) {
      throw new Error(
        "No enriched movies found. Run the enrichment pipeline first."
      );
    }
    console.log(
      `  MovieSystem initialized with ${this.enrichedMovies.length} enriched movies.\n`
    );
  }

  /**
   * TASK 1: Personalized Movie Recommendations
   * Takes a natural language query and returns matched movies with reasoning.
   */
  async recommend(query: string): Promise<RecommendationResult> {
    console.log(`  🎬 Processing recommendation: "${query}"`);

    // Pre-filter movies based on keyword matching for efficiency
    const candidates = this.preFilterMovies(query);
    console.log(`     Pre-filtered to ${candidates.length} candidates.`);

    const response = await llmComplete(
      RECOMMENDATION_SYSTEM_PROMPT,
      buildRecommendationPrompt(query, candidates),
      { taskType: "recommendation" }
    );

    return safeParseLLMResponse<RecommendationResult>(response.content);
  }

  /**
   * TASK 2: User Preference Summary
   * Analyzes a user's rating history against enriched movie data.
   */
  async summarizeUserPreferences(userId: number): Promise<UserSummaryResult | ErrorResult> {
    console.log(`  👤 Analyzing preferences for user ${userId}...`);

    // Get this user's ratings and join with enriched data
    const userRatings = getUserRatings(userId);

    // Cross-reference with enriched movies (Map for O(1) lookup)
    const enrichedMap = new Map(this.enrichedMovies.map((m) => [m.movieId, m]));

    const ratedEnriched = userRatings
      .filter((r) => enrichedMap.has(r.movieId))
      .map((r) => {
        const movie = enrichedMap.get(r.movieId)!;
        return {
          title: movie.title,
          rating: r.rating,
          genres: movie.genres || "",
          sentimentAnalysis: movie.sentimentAnalysis,
          budgetTier: movie.budgetTier,
          thematicTags: movie.thematicTags,
        };
      });

    if (ratedEnriched.length === 0) {
      return {
        error: `User ${userId} has no ratings for enriched movies.`,
        suggestion: "Try a user who has rated movies in our enriched dataset.",
        availableUsers: getUsersWithEnrichedRatings().slice(0, 10),
      };
    }

    console.log(
      `     Found ${ratedEnriched.length} rated enriched movies for user ${userId}.`
    );

    const response = await llmComplete(
      USER_SUMMARY_SYSTEM_PROMPT,
      buildUserSummaryPrompt(userId, ratedEnriched),
      { taskType: "user_summary" }
    );

    return safeParseLLMResponse<UserSummaryResult>(response.content);
  }

  /**
   * TASK 3: Comparative Analysis
   * Compares 2+ movies across all enriched dimensions.
   */
  async compareMovies(movieIds: number[]): Promise<ComparisonResult | ErrorResult> {
    console.log(`  ⚖️  Comparing ${movieIds.length} movies...`);

    const movies = movieIds
      .map((id) => this.enrichedMovies.find((m) => m.movieId === id))
      .filter((m): m is EnrichedMovie => m !== undefined);

    if (movies.length < 2) {
      return {
        error: "Need at least 2 valid enriched movie IDs for comparison.",
        availableIds: this.enrichedMovies.slice(0, 10).map((m) => ({
          id: m.movieId,
          title: m.title,
        })),
      };
    }

    const response = await llmComplete(
      COMPARISON_SYSTEM_PROMPT,
      buildComparisonPrompt(movies),
      { taskType: "comparison" }
    );

    return safeParseLLMResponse<ComparisonResult>(response.content);
  }

  /**
   * TASK 4: Rating Prediction
   * Predicts how a user would rate un-seen enriched movies.
   * Uses two-stage prompt chaining: profile generation → rating prediction.
   */
  async predictRatings(
    userId: number,
    candidateMovieIds?: number[]
  ): Promise<PredictionResult | ErrorResult> {
    console.log(`  🔮 Predicting ratings for user ${userId}...`);

    // Stage 1: Generate user profile via summarizeUserPreferences
    const profileResult = await this.summarizeUserPreferences(userId);
    if ("error" in profileResult) return profileResult;

    const userProfile = JSON.stringify(profileResult.userProfile, null, 2);

    // Stage 2: Predict ratings for unrated movies
    const userRatings = getUserRatings(userId);
    const ratedIds = new Set(userRatings.map((r) => r.movieId));

    let candidates: EnrichedMovie[];
    if (candidateMovieIds) {
      candidates = candidateMovieIds
        .filter((id) => !ratedIds.has(id))
        .map((id) => this.enrichedMovies.find((m) => m.movieId === id))
        .filter((m): m is EnrichedMovie => m !== undefined);
    } else {
      // Pick up to 10 unrated enriched movies
      candidates = this.enrichedMovies
        .filter((m) => !ratedIds.has(m.movieId))
        .slice(0, 10);
    }

    if (candidates.length === 0) {
      return { error: "No unrated enriched movies found for prediction." };
    }

    console.log(`     Predicting for ${candidates.length} candidate movies.`);

    const response = await llmComplete(
      PREDICTION_SYSTEM_PROMPT,
      buildPredictionPrompt(userProfile, candidates),
      { taskType: "prediction" }
    );

    return safeParseLLMResponse<PredictionResult>(response.content);
  }

  /**
   * TASK 5: Natural Language Query
   * Handles free-form questions about the movie dataset.
   */
  async query(naturalLanguageQuery: string): Promise<NLQueryResult> {
    console.log(`  💬 Processing query: "${naturalLanguageQuery}"`);

    const response = await llmComplete(
      NL_QUERY_SYSTEM_PROMPT,
      buildNLQueryPrompt(naturalLanguageQuery, this.enrichedMovies),
      { taskType: "nl_query" }
    );

    return safeParseLLMResponse<NLQueryResult>(response.content);
  }

  /**
   * Pre-filter movies based on keywords in the query.
   * Reduces context sent to the LLM for token efficiency and relevance.
   * Filters on: genre, sentiment, revenue tier, budget tier, themes, effectiveness.
   */
  private preFilterMovies(query: string): EnrichedMovie[] {
    const q = query.toLowerCase();
    let filtered = [...this.enrichedMovies];

    // Genre filters
    const genres = [
      "action", "drama", "comedy", "horror", "sci-fi", "science fiction",
      "thriller", "romance", "adventure", "animation", "documentary",
      "fantasy", "crime", "mystery", "war", "western", "family",
    ];
    const matchedGenres = genres.filter((g) => q.includes(g));
    if (matchedGenres.length > 0) {
      filtered = filtered.filter((m) =>
        matchedGenres.some((g) =>
          (m.genres || "").toLowerCase().includes(g)
        )
      );
    }

    // Sentiment filters
    if (q.includes("positive sentiment") || q.includes("feel-good") || q.includes("uplifting")) {
      filtered = filtered.filter((m) => m.sentimentAnalysis === "positive");
    } else if (q.includes("negative sentiment") || q.includes("dark") || q.includes("grim")) {
      filtered = filtered.filter((m) => m.sentimentAnalysis === "negative");
    }

    // Revenue filters
    if (q.includes("high revenue") || q.includes("blockbuster") || q.includes("box office hit")) {
      filtered = filtered.filter((m) => m.revenueTier === "high");
    } else if (q.includes("low revenue") || q.includes("underperform")) {
      filtered = filtered.filter((m) => m.revenueTier === "low");
    }

    // Budget filters
    if (q.includes("low budget") || q.includes("low-budget") || q.includes("indie")) {
      filtered = filtered.filter((m) => m.budgetTier === "low");
    } else if (q.includes("high budget") || q.includes("big budget")) {
      filtered = filtered.filter((m) => m.budgetTier === "high");
    }

    // Thematic filters — check if query mentions any theme keywords
    const themeKeywords = [
      "redemption", "love", "betrayal", "adventure", "coming-of-age",
      "survival", "justice", "family", "power", "sacrifice",
      "identity", "freedom", "corruption", "friendship", "revenge",
    ];
    const matchedThemes = themeKeywords.filter((t) => q.includes(t));
    if (matchedThemes.length > 0) {
      filtered = filtered.filter((m) =>
        matchedThemes.some((t) =>
          (m.thematicTags || "").toLowerCase().includes(t)
        )
      );
    }

    // Effectiveness filters
    if (q.includes("high effectiveness") || q.includes("most effective") || q.includes("best produced")) {
      filtered = filtered.filter((m) => m.productionEffectivenessScore >= 6.0);
    }

    // Safety fallback: if filters were too aggressive, return all
    if (filtered.length < 5) {
      return this.enrichedMovies;
    }

    return filtered;
  }

  /** Get a list of available enriched movie IDs and titles */
  getAvailableMovies(): { movieId: number; title: string }[] {
    return this.enrichedMovies.map((m) => ({
      movieId: m.movieId,
      title: m.title,
    }));
  }

  /** Get available users who have ratings for enriched movies */
  getAvailableUsers(): number[] {
    return getUsersWithEnrichedRatings();
  }
}
