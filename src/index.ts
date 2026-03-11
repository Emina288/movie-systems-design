import { initDatabases } from "./db";
import { config } from "./config";
import { getUsageStats } from "./llm";
import { runEnrichmentPipeline, printEnrichmentSummary } from "./enrichment/enrich";
import { MovieSystem } from "./system/movieSystem";

/**
 * Main entry point for the Movie Systems Design project.
 *
 * Workflow:
 * 1. Initialize databases
 * 2. Run data enrichment pipeline (or load existing enrichments)
 * 3. Initialize the movie recommendation/query system
 * 4. Run demonstration queries showcasing all system capabilities
 */
async function main(): Promise<void> {
  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║          Movie Systems Design — Demo Runner            ║");
  console.log("╚══════════════════════════════════════════════════════════╝");
  console.log(`\n  Mode: ${config.useMock ? "MOCK (no API calls)" : "LIVE (OpenAI: " + config.openai.model + ")"}`);

  // ── Step 1: Initialize Databases ──
  console.log("\n━━━ Step 1: Initialize Databases ━━━");
  await initDatabases();
  console.log("  ✓ Databases loaded successfully.");

  // ── Step 2: Data Enrichment Pipeline ──
  console.log("\n━━━ Step 2: Data Enrichment Pipeline ━━━");
  const enrichResult = await runEnrichmentPipeline();
  console.log("  Enrichment Summary:");
  printEnrichmentSummary(enrichResult.movies);

  // ── Step 3: Initialize Movie System ──
  console.log("\n━━━ Step 3: Initialize Movie System ━━━");
  const system = new MovieSystem();
  system.initialize();

  // ── Step 4: Demo Queries ──
  console.log("━━━ Step 4: Demonstration Queries ━━━\n");
  await runDemoQueries(system);

  // ── Usage Stats ──
  const stats = getUsageStats();
  console.log("━━━ LLM Usage Stats ━━━");
  console.log(`  Total API calls: ${stats.totalCalls}`);
  console.log(`  Prompt tokens: ${stats.totalPromptTokens.toLocaleString()}`);
  console.log(`  Completion tokens: ${stats.totalCompletionTokens.toLocaleString()}`);
  console.log(`  Estimated cost: $${stats.estimatedCostUSD.toFixed(4)}`);

  console.log("\n╔══════════════════════════════════════════════════════════╗");
  console.log("║                    Demo Complete                        ║");
  console.log("╚══════════════════════════════════════════════════════════╝\n");
}

async function runDemoQueries(system: MovieSystem): Promise<void> {
  // ── Demo 1: Recommendations ──
  console.log("  ┌──────────────────────────────────────────────────────┐");
  console.log("  │ Demo 1: Movie Recommendations                       │");
  console.log("  └──────────────────────────────────────────────────────┘");

  const queries = [
    "Recommend action movies with high revenue and positive sentiment",
    "Find me low-budget films with high production effectiveness scores",
    "Suggest drama movies with themes of redemption or identity",
  ];

  for (const q of queries) {
    const result = await system.recommend(q);
    console.log(`\n  Query: "${q}"`);
    console.log(`  Interpretation: ${result.queryInterpretation || "N/A"}`);
    if (result.recommendations) {
      console.log("  Top Recommendations:");
      for (const rec of result.recommendations.slice(0, 3)) {
        console.log(
          `    → ${rec.title} (Score: ${rec.matchScore}) - ${rec.reasoning?.substring(0, 80)}...`
        );
      }
    }
    console.log("");
  }

  // ── Demo 2: User Preference Summary ──
  console.log("  ┌──────────────────────────────────────────────────────┐");
  console.log("  │ Demo 2: User Preference Summary                     │");
  console.log("  └──────────────────────────────────────────────────────┘");

  const availableUsers = system.getAvailableUsers();
  if (availableUsers.length > 0) {
    const testUserId = availableUsers[0];
    console.log(`\n  Analyzing user ${testUserId}...`);
    const profile = await system.summarizeUserPreferences(testUserId);
    if ("error" in profile) {
      console.log(`  Result: ${JSON.stringify(profile, null, 2)}`);
    } else {
      console.log(`  Viewer Archetype: ${profile.userProfile.viewerArchetype}`);
      console.log(`  Preferred Genres: ${profile.userProfile.preferredGenres.join(", ")}`);
      console.log(`  Top Themes: ${profile.userProfile.topThemes.join(", ")}`);
      console.log(`  Summary: ${profile.summary}`);
    }
  } else {
    console.log("  No users with enriched movie ratings found.");
  }
  console.log("");

  // ── Demo 3: Comparative Analysis ──
  console.log("  ┌──────────────────────────────────────────────────────┐");
  console.log("  │ Demo 3: Comparative Analysis                        │");
  console.log("  └──────────────────────────────────────────────────────┘");

  const availableMovies = system.getAvailableMovies();
  if (availableMovies.length >= 3) {
    const compareIds = availableMovies.slice(0, 3).map((m) => m.movieId);
    const compareNames = availableMovies.slice(0, 3).map((m) => m.title);
    console.log(`\n  Comparing: ${compareNames.join(" vs ")}`);

    const comparison = await system.compareMovies(compareIds);
    if ("error" in comparison) {
      console.log(`  Error: ${comparison.error}`);
    } else {
      console.log(`  Analysis: ${comparison.comparison.analysis?.substring(0, 200)}...`);
      console.log(`  Verdict: ${comparison.comparison.verdict}`);
    }
  }
  console.log("");

  // ── Demo 4: Rating Predictions ──
  console.log("  ┌──────────────────────────────────────────────────────┐");
  console.log("  │ Demo 4: Rating Predictions                          │");
  console.log("  └──────────────────────────────────────────────────────┘");

  if (availableUsers.length > 0) {
    const predUserId = availableUsers[0];
    console.log(`\n  Predicting ratings for user ${predUserId}...`);
    const predictions = await system.predictRatings(predUserId);
    if ("error" in predictions) {
      console.log(`  Result: ${JSON.stringify(predictions).substring(0, 200)}`);
    } else {
      console.log("  Predictions:");
      for (const p of predictions.predictions.slice(0, 5)) {
        console.log(
          `    → ${p.title || `Movie #${p.movieId}`}: ${p.predictedRating}/5.0 (confidence: ${(p.confidence * 100).toFixed(0)}%) - ${p.reasoning?.substring(0, 60) || ""}...`
        );
      }
      console.log(`  Methodology: ${predictions.methodology}`);
    }
  }
  console.log("");

  // ── Demo 5: Natural Language Queries ──
  console.log("  ┌──────────────────────────────────────────────────────┐");
  console.log("  │ Demo 5: Natural Language Queries                     │");
  console.log("  └──────────────────────────────────────────────────────┘");

  const nlQuery = "What are the most effective low-budget films with positive sentiment?";
  console.log(`\n  Query: "${nlQuery}"`);
  const nlResult = await system.query(nlQuery);
  console.log(`  Type: ${nlResult.queryType}`);
  console.log(`  Interpretation: ${nlResult.interpretation}`);
  console.log(`  Insight: ${nlResult.insight}`);
}

// Run
main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});