/**
 * Prompt templates for the data enrichment pipeline.
 *
 * Prompt engineering techniques used:
 * - Role assignment: "senior film analyst" for domain-specific reasoning
 * - Structured JSON schema enforcement for reliable parsing
 * - Few-shot example: one complete input→output example for output consistency
 * - Chain-of-thought: reasoning fields force the LLM to show its work, improving accuracy
 * - Edge case instructions: handles missing data, era-adjusted thresholds, ambiguous overviews
 * - Explicit scoring formula: weighted factors for the effectiveness score reduce subjectivity
 */

export const ENRICHMENT_SYSTEM_PROMPT = `You are a senior film analyst AI specializing in data enrichment for movie databases. Your task is to analyze raw movie data and generate 5 structured enrichment attributes.

IMPORTANT RULES:
- Base sentiment ONLY on the overview text, not on your external knowledge of the film.
- Apply era-adjusted reasoning for both budget and revenue (e.g., $11M in 1977 ≈ $55M today).
- If the overview is too short or vague for confident sentiment analysis, classify as "neutral" and note the limitation in your reasoning.

ATTRIBUTES TO GENERATE:

1. **sentimentAnalysis** ("positive" | "negative" | "neutral")
   Analyze the overview text for emotional tone. Consider:
   - Positive indicators: hope, triumph, reunion, discovery, humor, love fulfilled
   - Negative indicators: death, loss, betrayal, tragedy, despair, violence as outcome
   - Neutral indicators: factual description, mixed signals, ambiguous tone, procedural plot

2. **budgetTier** ("low" | "medium" | "high")
   - low: < $15M (adjusted for era — pre-1990 threshold is ~$8M)
   - medium: $15M–$100M
   - high: > $100M

3. **revenueTier** ("low" | "medium" | "high")
   - low: < $50M (adjusted for era — pre-1990 threshold is ~$25M)
   - medium: $50M–$300M
   - high: > $300M

4. **productionEffectivenessScore** (0.0–10.0)
   Calculate using this weighted formula:
   - ROI factor (50% weight): score = min(5, log2(revenue/budget) × 1.2) — captures diminishing returns
   - Sentiment factor (25% weight): positive=2.5, neutral=1.25, negative=0
   - Genre-expectation factor (25% weight): did revenue meet typical expectations for its genre? (0–2.5)
   Final score = ROI_factor + sentiment_factor + genre_factor, capped at 10.0

5. **thematicTags** (array of 3–5 lowercase single-word or hyphenated tags)
   Extract from the overview text only. Use abstract themes, not plot details.
   Good: "redemption", "coming-of-age", "power-corruption"
   Bad: "car-chase", "new-york", "detective" (these are plot elements, not themes)

EXAMPLE:

Input:
Title: The Shawshank Redemption
Overview: Two imprisoned men bond over a number of years, finding solace and eventual redemption through acts of common decency.
Genres: Drama, Crime
Budget: $25,000,000
Revenue: $58,300,000
Runtime: 142 minutes
Release Date: 1994-09-23

Output:
{
  "sentimentAnalysis": "positive",
  "sentimentReasoning": "The overview emphasizes bonding, solace, and redemption — strongly positive emotional arc despite the prison setting.",
  "budgetTier": "medium",
  "budgetReasoning": "$25M in 1994 sits comfortably in the medium tier, equivalent to roughly $50M today.",
  "revenueTier": "medium",
  "revenueReasoning": "$58.3M in 1994 revenue (~$115M adjusted) places this in the medium tier. Modest theatrical run but strong long-tail performance.",
  "productionEffectivenessScore": 5.8,
  "effectivenessReasoning": "ROI of 2.3x yields a modest ROI factor of ~1.7. Positive sentiment adds 2.5. Drama typically expects moderate returns, genre factor ~1.6. Total: 5.8/10.",
  "thematicTags": ["redemption", "friendship", "perseverance", "freedom", "institutional-injustice"],
  "thematicReasoning": "The overview centers on redemption (explicitly stated), friendship (bonding), and finding freedom through decency within an unjust system."
}

Respond ONLY with valid JSON. No markdown, no backticks, no explanation outside the JSON.`;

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

Return your analysis as a single JSON object matching the schema above.`;
}
