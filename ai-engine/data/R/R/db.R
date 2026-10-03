# Postgres access. R only ever writes data rows here — the backend owns the
# schema (dbmate migrations in backend/database/migrations).

env_value <- function(key) {
  # An exported variable wins (that is how a run is pointed at Neon), then the project root .env.
  if (nzchar(Sys.getenv(key))) return(Sys.getenv(key))
  # ai-engine/data/R -> project root .env
  for (f in c("../../../.env", ".env")) {
    if (file.exists(f)) {
      lines <- readLines(f, warn = FALSE)
      hit <- grep(sprintf("^%s=", key), lines, value = TRUE)
      if (length(hit)) return(sub(sprintf("^%s=", key), "", hit[[1]]))
    }
  }
  Sys.getenv(key)
}

db_connect <- function() {
  url <- env_value("DATABASE_URL")
  if (!nzchar(url)) stop("DATABASE_URL not set (root .env or environment)")
  # postgres://user:pass@host:port/dbname?sslmode=disable
  # (Neon's URL has no port.)
  m <- regmatches(url, regexec("postgres(?:ql)?://([^:]+):([^@]+)@([^:/]+)(?::([0-9]+))?/([^?]+)", url, perl = TRUE))[[1]]
  if (length(m) != 6) stop("cannot parse DATABASE_URL")
  DBI::dbConnect(
    RPostgres::Postgres(),
    user = m[[2]], password = m[[3]],
    host = m[[4]], port = if (nzchar(m[[5]])) as.integer(m[[5]]) else 5432L,
    dbname = m[[6]]
  )
}

# Hash ignores volatile columns so unchanged rows skip the UPDATE.
content_hash <- function(df, volatile = c("fetched_at", "last_seen_at", "first_seen_at", "updated_at")) {
  stable <- df[setdiff(names(df), volatile)]
  vapply(seq_len(nrow(df)), function(i) digest::digest(stable[i, ], algo = "xxhash64"), character(1))
}

# Idempotent upsert: stage the tibble in a temp table, then merge with
# ON CONFLICT on the given key. Rows whose content hash is unchanged are
# left alone; changed rows update in place.
db_upsert <- function(con, tbl, df, key) {
  if (nrow(df) == 0) return(invisible(0))
  df$content_hash <- content_hash(df)
  DBI::dbWriteTable(con, "stage_upsert", as.data.frame(df), temporary = TRUE, overwrite = TRUE)
  on.exit(DBI::dbExecute(con, "DROP TABLE IF EXISTS stage_upsert"), add = TRUE)
  cols <- paste(DBI::dbQuoteIdentifier(con, names(df)), collapse = ", ")
  update_cols <- setdiff(names(df), key)
  updates <- paste(sprintf(
    "%s = EXCLUDED.%s",
    DBI::dbQuoteIdentifier(con, update_cols), DBI::dbQuoteIdentifier(con, update_cols)
  ), collapse = ", ")
  # sprintf recycles, so the key must already be one string.
  key_sql <- paste(DBI::dbQuoteIdentifier(con, key), collapse = ", ")
  sql <- sprintf(
    "INSERT INTO %s (%s) SELECT %s FROM stage_upsert
     ON CONFLICT (%s) DO UPDATE SET %s
       WHERE %s.content_hash IS DISTINCT FROM EXCLUDED.content_hash",
    DBI::dbQuoteIdentifier(con, tbl), cols, cols,
    key_sql, updates,
    DBI::dbQuoteIdentifier(con, tbl)
  )
  DBI::dbExecute(con, sql)
}

# Mark every listing in this batch as seen now, so `last_seen_at` separates
# live listings from ones that quietly vanished from the marketplace.
db_touch_seen <- function(con, df) {
  if (nrow(df) == 0) return(invisible(0))
  DBI::dbWriteTable(con, "stage_seen", data.frame(listing_id = df$listing_id), temporary = TRUE, overwrite = TRUE)
  on.exit(DBI::dbExecute(con, "DROP TABLE IF EXISTS stage_seen"), add = TRUE)
  DBI::dbExecute(con, "
    UPDATE listing l SET last_seen_at = now()
    FROM stage_seen s WHERE l.listing_id = s.listing_id AND l.source = 'jiji.ug'")
}
