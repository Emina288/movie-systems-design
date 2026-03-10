/**
 * Prompt templates for the data enrichment pipeline.
 *
 * Design decisions:
 * - System prompt establishes the role + output format strictly (JSON schema).
 * - User prompt provides the movie data in a structured, parseable format.
 * - We request chain-of-thought reasoning for each attribute to improve accuracy
 *   and make the enrichment auditable.
 * - Batch prompting (multiple movies per call) reduces API calls and cost.
 */

export const ENRICHMENT_SYSTEM_PROMPT = `You are a senior film analyst AI. Your task is to analyze movie data and generate enrichment attributes.

For each movie provided, generate the following 5 attributes with reasoning:

1. **sentimentAnalysis**: Analyze the movie's overview text. Classify as "positive", "negative", or "neutral".
   - Consider the emotional tone, themes of hope vs despair, conflict resolution, and overall narrative arc implied.

2. **budgetTier**: Categorize the production budget.
   - "low": < $15 million
   - "medium": $15–100 million  
   - "high": > $100 million
   - Apply contextual reasoning: a $10M budget in 1970 was effectively "high" for its era.

3. **revenueTier**: Categorize the box office revenue.
   - "low": < $50 million
   - "medium": $50–300 million
   - "high": > $300 million

4. **productionEffectivenessScore**: A 0–10 score evaluating how effectively the movie converted its budget into revenue and positive reception.
   - Formula factors: ROI (revenue/budget), sentiment, genre expectations.
   - A low-budget film with high revenue and positive sentiment scores very high.
   - A high-budget film with low revenue and negative sentiment scores very low.

5. **thematicTags**: Extract 3–5 thematic tags from the overview (e.g., "redemption", "love", "survival", "corruption", "identity").

Respond ONLY with valid JSON. No markdown, no backticks. Use this exact schema:
{
  "sentimentAnalysis": "positive" | "negative" | "neutral",
  "sentimentReasoning": "string",
  "budgetTier": "low" | "medium" | "high",
  "budgetReasoning": "string",
  "revenueTier": "low" | "medium" | "high",
  "revenueReasoning": "string",
  "productionEffectivenessScore": number,
  "effectivenessReasoning": "string",
  "thematicTags": ["string", ...],
  "thematicReasoning": "string"
}`;

/**
 * Build the user prompt for a single movie enrichment.
 */
export function buildEnrichmentPrompt(movie: {
  title: string;
  overview: string | null;
  budget: number;
  revenue: number;
  runtime: number | null;
  genres: string | null;
  releaseDate: string | null;
}): string {
  // Parse genres from JSON array format to readable string
  let genreNames = "Unknown";
  if (movie.genres) {
    try {
      const parsed = JSON.parse(movie.genres);
      genreNames = parsed.map((g: { name: string }) => g.name).join(", ");
    } catch {
      genreNames = movie.genres;
    }
  }

  return `Analyze the following movie and generate all 5 enrichment attributes:

Title: ${movie.title}
Overview: ${movie.overview || "No overview available"}
Genres: ${genreNames}
Budget: $${movie.budget.toLocaleString()}
Revenue: $${movie.revenue.toLocaleString()}
Runtime: ${movie.runtime ? `${movie.runtime} minutes` : "Unknown"}
Release Date: ${movie.releaseDate || "Unknown"}

Provide your analysis as JSON.`;
}
