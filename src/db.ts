import initSqlJs from "sql.js";
import fs from "fs";
import { config } from "./config";

// sql.js Database type
type Database = any;

let moviesDb: Database;
let ratingsDb: Database;

/**
 * Initialize both SQLite databases from disk.
 * sql.js loads the entire DB into memory from a file buffer.
 */
export async function initDatabases(): Promise<void> {
  const SQL = await initSqlJs();

  const moviesBuffer = fs.readFileSync(config.db.moviesPath);
  moviesDb = new SQL.Database(moviesBuffer);

  const ratingsBuffer = fs.readFileSync(config.db.ratingsPath);
  ratingsDb = new SQL.Database(ratingsBuffer);

  // Create enriched_movies table if it doesn't exist
  moviesDb.run(`
    CREATE TABLE IF NOT EXISTS enriched_movies (
      movieId INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      overview TEXT,
      genres TEXT,
      budget INTEGER,
      revenue INTEGER,
      runtime REAL,
      language TEXT,
      releaseDate TEXT,
      sentimentAnalysis TEXT,
      budgetTier TEXT,
      revenueTier TEXT,
      productionEffectivenessScore REAL,
      thematicTags TEXT,
      enrichedAt TEXT
    )
  `);
}

/** Get the movies database instance */
export function getMoviesDb(): Database {
  if (!moviesDb) throw new Error("Movies DB not initialized. Call initDatabases() first.");
  return moviesDb;
}

/** Get the ratings database instance */
export function getRatingsDb(): Database {
  if (!ratingsDb) throw new Error("Ratings DB not initialized. Call initDatabases() first.");
  return ratingsDb;
}

/** Save the movies DB (with enrichment table) back to disk */
export function saveMoviesDb(): void {
  const data = moviesDb.export();
  const buffer = Buffer.from(data);

  // Try writing to original path first; fall back to a separate enriched file
  try {
    fs.writeFileSync(config.db.moviesPath, buffer);
    console.log(`  ✓ Database saved to ${config.db.moviesPath}`);
  } catch (err: any) {
    if (err.code === "EACCES") {
      // Permission denied — write to a sibling file instead
      const fallbackPath = config.db.moviesPath.replace(/\.db$/, "_enriched.db");
      fs.writeFileSync(fallbackPath, buffer);
      console.log(`  ⚠ Original DB is read-only. Saved enriched copy to ${fallbackPath}`);
      console.log(`    Fix with: chmod 644 ${config.db.moviesPath}`);
    } else {
      throw err;
    }
  }
}

// ── Query helpers ──

export interface MovieRow {
  movieId: number;
  imdbId: string;
  title: string;
  overview: string | null;
  productionCompanies: string | null;
  releaseDate: string | null;
  budget: number;
  revenue: number;
  runtime: number | null;
  language: string | null;
  genres: string | null;
  status: string | null;
}

export interface EnrichedMovie {
  movieId: number;
  title: string;
  overview: string | null;
  genres: string | null;
  budget: number;
  revenue: number;
  runtime: number | null;
  language: string | null;
  releaseDate: string | null;
  sentimentAnalysis: string;
  budgetTier: string;
  revenueTier: string;
  productionEffectivenessScore: number;
  thematicTags: string;
  enrichedAt: string;
}

export interface RatingRow {
  ratingId: number;
  userId: number;
  movieId: number;
  rating: number;
  timestamp: number;
}

/**
 * Run a sql.js query and return results as an array of objects.
 * sql.js returns [{columns: [...], values: [[...], ...]}]
 */
function queryToObjects<T>(db: Database, sql: string, params: any[] = []): T[] {
  const stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);

  const results: T[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject();
    results.push(row as unknown as T);
  }
  stmt.free();
  return results;
}

/**
 * Get a sample of movies with good data (has budget, revenue, and overview).
 */
export function sampleMovies(limit: number): MovieRow[] {
  return queryToObjects<MovieRow>(
    moviesDb,
    `SELECT * FROM movies
     WHERE budget > 0 AND revenue > 0
       AND overview IS NOT NULL AND overview != ''
     ORDER BY RANDOM()
     LIMIT ?`,
    [limit]
  );
}

/**
 * Get a deterministic sample (for reproducibility) using a seed-like approach.
 */
export function sampleMoviesDeterministic(limit: number): MovieRow[] {
  return queryToObjects<MovieRow>(
    moviesDb,
    `SELECT * FROM movies
     WHERE budget > 0 AND revenue > 0
       AND overview IS NOT NULL AND overview != ''
     ORDER BY movieId
     LIMIT ?`,
    [limit]
  );
}

/** Insert an enriched movie record */
export function insertEnrichedMovie(movie: EnrichedMovie): void {
  moviesDb.run(
    `INSERT OR REPLACE INTO enriched_movies
     (movieId, title, overview, genres, budget, revenue, runtime, language,
      releaseDate, sentimentAnalysis, budgetTier, revenueTier,
      productionEffectivenessScore, thematicTags, enrichedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      movie.movieId, movie.title, movie.overview, movie.genres,
      movie.budget, movie.revenue, movie.runtime, movie.language,
      movie.releaseDate, movie.sentimentAnalysis, movie.budgetTier,
      movie.revenueTier, movie.productionEffectivenessScore,
      movie.thematicTags, movie.enrichedAt,
    ]
  );
}

/** Get all enriched movies */
export function getEnrichedMovies(): EnrichedMovie[] {
  return queryToObjects<EnrichedMovie>(moviesDb, "SELECT * FROM enriched_movies");
}

/** Get enriched movies filtered by SQL WHERE clause */
export function queryEnrichedMovies(whereClause: string, params: any[] = []): EnrichedMovie[] {
  return queryToObjects<EnrichedMovie>(
    moviesDb,
    `SELECT * FROM enriched_movies WHERE ${whereClause}`,
    params
  );
}

/** Get ratings for a specific user */
export function getUserRatings(userId: number): RatingRow[] {
  return queryToObjects<RatingRow>(
    ratingsDb,
    "SELECT * FROM ratings WHERE userId = ? ORDER BY rating DESC",
    [userId]
  );
}

/** Get average rating for a movie (from ratings DB) */
export function getMovieAvgRating(movieId: number): number | null {
  const result = queryToObjects<{ avg_rating: number }>(
    ratingsDb,
    "SELECT AVG(rating) as avg_rating FROM ratings WHERE movieId = ?",
    [movieId]
  );
  return result.length > 0 ? result[0].avg_rating : null;
}

/** Get top-rated movies by a user, joined with movie details */
export function getUserTopMovies(userId: number, limit: number = 10): (MovieRow & { rating: number })[] {
  const ratings = queryToObjects<RatingRow>(
    ratingsDb,
    "SELECT * FROM ratings WHERE userId = ? ORDER BY rating DESC LIMIT ?",
    [userId, limit]
  );

  return ratings
    .map((r) => {
      const movies = queryToObjects<MovieRow>(
        moviesDb,
        "SELECT * FROM movies WHERE movieId = ?",
        [r.movieId]
      );
      if (movies.length === 0) return null;
      return { ...movies[0], rating: r.rating };
    })
    .filter((m): m is MovieRow & { rating: number } => m !== null);
}

/** Get distinct user IDs that have rated enriched movies */
export function getUsersWithEnrichedRatings(): number[] {
  const enrichedIds = getEnrichedMovies().map((m) => m.movieId);
  if (enrichedIds.length === 0) return [];

  const placeholders = enrichedIds.map(() => "?").join(",");
  const results = queryToObjects<{ userId: number }>(
    ratingsDb,
    `SELECT DISTINCT userId FROM ratings WHERE movieId IN (${placeholders}) LIMIT 20`,
    enrichedIds
  );
  return results.map((r) => r.userId);
}
