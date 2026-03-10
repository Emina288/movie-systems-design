import {
  sampleMoviesDeterministic,
  insertEnrichedMovie,
  getEnrichedMovies,
  saveMoviesDb,
  MovieRow,
  EnrichedMovie,
} from "../db";
import { llmComplete } from "../llm";
import { ENRICHMENT_SYSTEM_PROMPT, buildEnrichmentPrompt } from "./prompts";
import { config } from "../config";

interface EnrichmentResult {
  sentimentAnalysis: string;
  sentimentReasoning: string;
  budgetTier: string;
  budgetReasoning: string;
  revenueTier: string;
  revenueReasoning: string;
  productionEffectivenessScore: number;
  effectivenessReasoning: string;
  thematicTags: string[];
  thematicReasoning: string;
}

/**
 * Parse genres from JSON-encoded string to a clean pipe-separated string.
 */
function parseGenres(genresJson: string | null): string {
  if (!genresJson) return "";
  try {
    const parsed = JSON.parse(genresJson);
    return parsed.map((g: { name: string }) => g.name).join("|");
  } catch {
    return genresJson;
  }
}

/**
 * Run the enrichment pipeline:
 * 1. Sample N movies with complete data (budget, revenue, overview)
 * 2. For each movie, call the LLM to generate 5 enrichment attributes
 * 3. Store results in the enriched_movies table
 * 4. Save the database to disk
 */
export async function runEnrichmentPipeline(): Promise<{
  total: number;
  succeeded: number;
  failed: number;
  movies: EnrichedMovie[];
}> {
  const existingEnriched = getEnrichedMovies();
  if (existingEnriched.length > 0) {
    console.log(
      `\n  Found ${existingEnriched.length} already-enriched movies. Skipping enrichment.`
    );
    console.log('  To re-run, delete the enriched_movies table first.\n');
    return {
      total: existingEnriched.length,
      succeeded: existingEnriched.length,
      failed: 0,
      movies: existingEnriched,
    };
  }

  const sampleSize = config.enrichment.sampleSize;
  console.log(`\n  Sampling ${sampleSize} movies for enrichment...`);
  const movies = sampleMoviesDeterministic(sampleSize);
  console.log(`  Got ${movies.length} movies with complete data.\n`);

  let succeeded = 0;
  let failed = 0;
  const enrichedMovies: EnrichedMovie[] = [];

  for (let i = 0; i < movies.length; i++) {
    const movie = movies[i];
    const progress = `[${i + 1}/${movies.length}]`;

    try {
      process.stdout.write(`  ${progress} Enriching "${movie.title}"... `);

      const userPrompt = buildEnrichmentPrompt(movie);
      const response = await llmComplete(ENRICHMENT_SYSTEM_PROMPT, userPrompt);

      // Parse the LLM JSON response
      let result: EnrichmentResult;
      try {
        result = JSON.parse(response.content);
      } catch (parseErr) {
        // Try to extract JSON from potential markdown wrapping
        const jsonMatch = response.content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          result = JSON.parse(jsonMatch[0]);
        } else {
          throw new Error("Could not parse LLM response as JSON");
        }
      }

      // Validate required fields
      if (
        !result.sentimentAnalysis ||
        !result.budgetTier ||
        !result.revenueTier ||
        result.productionEffectivenessScore === undefined ||
        !result.thematicTags
      ) {
        throw new Error("Missing required enrichment fields in LLM response");
      }

      const enriched: EnrichedMovie = {
        movieId: movie.movieId,
        title: movie.title,
        overview: movie.overview,
        genres: parseGenres(movie.genres),
        budget: movie.budget,
        revenue: movie.revenue,
        runtime: movie.runtime,
        language: movie.language,
        releaseDate: movie.releaseDate,
        sentimentAnalysis: result.sentimentAnalysis,
        budgetTier: result.budgetTier,
        revenueTier: result.revenueTier,
        productionEffectivenessScore: result.productionEffectivenessScore,
        thematicTags: result.thematicTags.join("|"),
        enrichedAt: new Date().toISOString(),
      };

      insertEnrichedMovie(enriched);
      enrichedMovies.push(enriched);
      succeeded++;
      console.log("✓");
    } catch (err) {
      failed++;
      console.log(`✗ Error: ${(err as Error).message}`);
    }
  }

  // Persist to disk
  saveMoviesDb();

  console.log(`\n  Enrichment complete: ${succeeded} succeeded, ${failed} failed.\n`);

  return { total: movies.length, succeeded, failed, movies: enrichedMovies };
}

/**
 * Display a summary table of enriched movies.
 */
export function printEnrichmentSummary(movies: EnrichedMovie[]): void {
  console.log("  ┌─────────────────────────────────────────────────┬───────────┬─────────┬─────────┬───────┬──────────────────────────┐");
  console.log("  │ Title                                           │ Sentiment │ Budget  │ Revenue │ Score │ Themes                   │");
  console.log("  ├─────────────────────────────────────────────────┼───────────┼─────────┼─────────┼───────┼──────────────────────────┤");

  for (const m of movies.slice(0, 20)) {
    const title = m.title.substring(0, 47).padEnd(47);
    const sent = m.sentimentAnalysis.substring(0, 9).padEnd(9);
    const budg = m.budgetTier.substring(0, 7).padEnd(7);
    const rev = m.revenueTier.substring(0, 7).padEnd(7);
    const score = m.productionEffectivenessScore.toFixed(1).padStart(5);
    const themes = m.thematicTags.substring(0, 24).padEnd(24);
    console.log(`  │ ${title} │ ${sent} │ ${budg} │ ${rev} │ ${score} │ ${themes} │`);
  }

  console.log("  └─────────────────────────────────────────────────┴───────────┴─────────┴─────────┴───────┴──────────────────────────┘");

  if (movies.length > 20) {
    console.log(`  ... and ${movies.length - 20} more movies.\n`);
  }
}
