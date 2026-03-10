# Movie Systems Design

An LLM-integrated system for movie data enrichment, recommendation, and analysis. Built with TypeScript, Node.js, SQLite, and OpenAI.

## Quick Start

```bash
# Install dependencies
npm install

# Run with mock LLM responses (no API key needed)
npm start

# Or run with real OpenAI API
cp .env.example .env
# Edit .env: set USE_MOCK=false and add your OPENAI_API_KEY
npm start
```

## Architecture

```
src/
├── config.ts                 # Centralized env/config
├── db.ts                     # SQLite wrapper (sql.js) + query helpers
├── llm.ts                    # LLM client abstraction (mock ↔ OpenAI toggle)
├── declarations.d.ts         # Type declarations for sql.js
├── enrichment/
│   ├── prompts.ts            # Enrichment prompt templates
│   └── enrich.ts             # Data enrichment pipeline
├── system/
│   ├── prompts.ts            # System prompt templates (5 task types)
│   └── movieSystem.ts        # Core movie recommendation/query engine
└── index.ts                  # CLI entry point + demo runner
```

## Databases

- **movies.db** — 45,430 movies with title, overview, genres (JSON), budget, revenue, runtime, release date, production companies
- **ratings.db** — 100,004 user ratings (671 users, scale 0.5–5.0)

## Task 1: Data Enrichment

The enrichment pipeline samples 75 movies with complete data (non-zero budget/revenue + overview) and generates 5 LLM-derived attributes per movie:

| Attribute | Description | Method |
|-----------|-------------|--------|
| **Sentiment Analysis** | positive / negative / neutral | LLM analyzes overview text tone, themes, and narrative arc |
| **Budget Tier** | low / medium / high | LLM categorizes with contextual reasoning (era-adjusted thresholds) |
| **Revenue Tier** | low / medium / high | LLM categorizes against industry benchmarks |
| **Production Effectiveness Score** | 0–10 scale | LLM computes from ROI, sentiment, and genre expectations |
| **Thematic Tags** | 3–5 theme keywords | LLM extracts from overview (e.g., "redemption", "survival") |

Results are stored in an `enriched_movies` SQLite table for downstream use.

### Prompt Engineering (Enrichment)

- **Structured output enforcement**: System prompt specifies exact JSON schema with field types
- **Chain-of-thought**: Each attribute includes a `*Reasoning` field to make LLM decisions auditable
- **Contextual reasoning**: Budget tier prompt instructs era-aware categorization (a $10M budget in 1970 ≠ 2020)
- **Temperature 0.3**: Low temperature for deterministic, consistent enrichment

## Task 2: Movie System Design

The `MovieSystem` class provides 5 LLM-integrated capabilities:

### 1. Personalized Recommendations
```
"Recommend action movies with high revenue and positive sentiment"
```
- Pre-filters enriched movies by keyword detection (genre, sentiment, tier)
- Sends filtered candidates to LLM for ranking with match scores and reasoning

### 2. User Preference Summaries
```
"Summarize preferences for user 2 based on their ratings"
```
- Cross-references user ratings with enriched movie attributes
- LLM synthesizes a viewer profile: genre affinity, sentiment preference, thematic interests, viewer archetype

### 3. Comparative Analysis
```
"Compare Star Wars, Finding Nemo, and Four Rooms"
```
- Feeds enriched data for selected movies to LLM
- Returns strengths/weaknesses per movie, metric comparison, and verdict

### 4. Rating Predictions
```
"Predict how user 2 would rate unrated movies"
```
- First generates user preference profile, then uses it to predict ratings (0.5–5.0) with confidence scores
- Two-stage prompting: profile generation → rating prediction

### 5. Natural Language Queries
```
"What are the most effective low-budget films with positive sentiment?"
```
- Free-form questions answered against the full enriched dataset
- LLM interprets query type (filter/aggregate/rank/describe) and provides data-driven insights

### Prompt Engineering (System)

- **Role-based system prompts**: Each task has a specialized persona ("expert movie recommendation engine", "user behavior analyst", "film industry analyst")
- **Data injection**: Real enriched movie data is serialized into the user prompt for grounded reasoning
- **Structured JSON output**: All responses follow strict schemas for programmatic parsing
- **Pre-filtering**: Keyword-based candidate reduction before LLM call for efficiency and relevance

## Design Decisions

| Decision | Rationale |
|----------|-----------|
| **TypeScript + Node.js** | Type safety for structured LLM responses; async/await for API calls |
| **sql.js** (pure JS SQLite) | Zero native dependencies; works in any Node environment without compilation |
| **Mock/Live toggle** | Develop and test without API costs; flip one env var for production |
| **Deterministic sampling** | `ORDER BY movieId` ensures reproducible enrichment across runs |
| **Single-movie enrichment** | One LLM call per movie for reliability; easy to retry failures |
| **Pre-filtering** | Reduces context window size and improves relevance before LLM reasoning |
| **JSON response format** | Machine-parseable outputs with `response_format: { type: "json_object" }` |
| **Reasoning fields** | Every enrichment attribute includes LLM reasoning for auditability |

## Switching to Real OpenAI API

1. Copy `.env.example` to `.env`
2. Set `USE_MOCK=false`
3. Set `OPENAI_API_KEY=sk-your-key-here`
4. Optionally change `OPENAI_MODEL` (default: `gpt-4o-mini` for cost efficiency)
5. Run `npm start`

The system uses `response_format: { type: "json_object" }` for reliable structured outputs.

## Example Output

```
━━━ Data Enrichment ━━━
  [1/75] Enriching "Star Wars"... ✓
  → Sentiment: positive | Budget: low | Revenue: high | Effectiveness: 9.8/10
  → Themes: hope, adventure, redemption, good-vs-evil

━━━ Recommendation ━━━
  Query: "Recommend action movies with high revenue and positive sentiment"
  → Raiders of the Lost Ark (Score: 9.5) — Classic action-adventure with massive ROI
  → Star Wars (Score: 9.2) — Iconic sci-fi action with genre-defining impact
  → Gladiator (Score: 8.8) — Epic action with themes of justice and revenge

━━━ User Profile ━━━
  User 2 — "Indie Cinephile"
  → Preferred: Drama, Sci-Fi | Themes: identity, redemption
  → Gravitates toward medium-budget films with nuanced sentiment
```

## Dependencies

- **sql.js** — Pure JavaScript SQLite implementation
- **openai** — Official OpenAI Node.js client
- **dotenv** — Environment variable management
- **typescript / ts-node** — TypeScript compilation and execution
