import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, "../.env") });

export const config = {
  useMock: process.env.USE_MOCK !== "false",
  openai: {
    apiKey: process.env.OPENAI_API_KEY || "",
    model: process.env.OPENAI_MODEL || "gpt-4o-mini",
  },
  db: {
    moviesPath: path.resolve(
      __dirname,
      "..",
      process.env.MOVIES_DB_PATH || "./db/movies.db"
    ),
    ratingsPath: path.resolve(
      __dirname,
      "..",
      process.env.RATINGS_DB_PATH || "./db/ratings.db"
    ),
  },
  enrichment: {
    sampleSize: parseInt(process.env.ENRICHMENT_SAMPLE_SIZE || "75", 10),
  },
};
