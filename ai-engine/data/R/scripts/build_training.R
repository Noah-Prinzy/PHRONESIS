# Build fine-tuning sets (JSONL, chat format) from what's in Postgres.
# Every example carries provenance in `meta` (source, url, license, fetched)
# so attribution survives into training. Run from ai-engine/data/R:
#   Rscript scripts/build_training.R
# Writes <name>.jsonl (train) and <name>.valid.jsonl (a held-back 10%) to
# ai-engine/training/, plus manifest.json.
#
# Only cars on Ugandan roads, only parts drivers deal with, and answers kept
# short and plain: Phronesis speaks in a few sentences, so his examples should
# too. The persona's system prompt is added at training time, not here.

Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")
suppressPackageStartupMessages(library(dplyr))

# ai-engine/data/R/scripts -> ai-engine/training
OUT_DIR <- Sys.getenv("TRAINING_DIR", "../../training")
MAX_ANSWER <- 600
VALID_SHARE <- 10  # one example in ten is held back for validation

# The cars on Ugandan roads: the same list the pictures come from.
UGANDA_MODELS <- IMAGE_MODELS

# 32,487,500 -> "32.5 million"
millions <- function(x) {
  m <- round(x / 1e6, 1)
  paste(format(m, nsmall = if (m %% 1 == 0) 0 else 1, trim = TRUE), "million")
}

# Plain text: no pronunciation guides, no doubled spaces, cut at a sentence.
tidy <- function(text, limit = MAX_ANSWER) {
  text <- gsub("\\s*\\((Japanese|Hepburn|Chinese|Korean)[^)]*\\)", "", text)
  text <- gsub("[ \t]+", " ", text)
  text <- trimws(gsub("\n{2,}", "\n\n", text))
  if (nchar(text) <= limit) return(text)
  cut <- substr(text, 1, limit)
  stops <- gregexpr("[.!?](\\s|$)", cut)[[1]]
  end <- max(stops)
  if (end > limit / 3) substr(cut, 1, end) else cut
}

# "Alternator (automotive)" -> "alternator"; keeps acronyms like "ABS".
plain_name <- function(title) {
  name <- trimws(sub("\\s*\\(.*\\)$", "", title))
  words <- strsplit(name, " ", fixed = TRUE)[[1]]
  words <- ifelse(grepl("^[A-Z0-9-]{2,}$", words), words, tolower(words))
  paste(words, collapse = " ")
}

# One chat-format example.
example <- function(question, answer, source, url = NA, license = NA, fetched = NA) {
  list(
    messages = list(
      list(role = "user", content = question),
      list(role = "assistant", content = tidy(answer))
    ),
    meta = list(source = source, url = url, license = license, fetched = fetched)
  )
}

# Split a plaintext Wikipedia extract into intro + named sections.
wiki_sections <- function(content, skip = NULL) {
  lines <- strsplit(content, "\n", fixed = TRUE)[[1]]
  heads <- grep("^=+ .+ =+$", lines)
  if (length(heads) == 0) {
    return(list(list(heading = NA_character_, body = trimws(paste(lines, collapse = "\n")))))
  }
  out <- list()
  intro <- trimws(paste(lines[seq_len(heads[[1]] - 1)], collapse = "\n"))
  if (nchar(intro) > 0) out[[length(out) + 1]] <- list(heading = NA_character_, body = intro)
  bounds <- c(heads, length(lines) + 1)
  boring <- "^(See also|References|External links|Notes|Further reading|Bibliography|Citations|Gallery)$"
  for (i in seq_along(heads)) {
    body <- trimws(paste(lines[(heads[[i]] + 1):(bounds[[i + 1]] - 1)], collapse = "\n"))
    heading <- trimws(gsub("^=+\\s*|\\s*=+$", "", lines[[heads[[i]]]]))
    if (nchar(body) <= 150 || grepl(boring, heading)) next
    if (!is.null(skip) && grepl(skip, heading, ignore.case = TRUE)) next
    out[[length(out) + 1]] <- list(heading = heading, body = body)
  }
  out[seq_len(min(length(out), 8))]
}

# --- builders ----------------------------------------------------------------

knowledge_examples <- function(docs, intro_q, section_q, name = identity, skip = NULL) {
  out <- list()
  for (i in seq_len(nrow(docs))) {
    d <- docs[i, ]
    if (is.na(d[["content"]]) || nchar(d[["content"]]) < 200) next
    subject <- name(d[["title"]])
    for (s in wiki_sections(d[["content"]], skip)) {
      q <- if (is.na(s$heading)) sprintf(intro_q, subject) else sprintf(section_q, subject, s$heading)
      out[[length(out) + 1]] <- example(
        q, s$body, d[["source"]], d[["source_url"]], d[["license"]],
        format(as.Date(d[["fetched_at"]]))
      )
    }
  }
  out
}

# Prices per model and five-year band ("2010-2014"), as asked for them.
price_examples <- function(listings) {
  out <- list()
  bands <- listings |>
    mutate(price_ugx = as.numeric(price_ugx)) |>  # bigint -> integer64
    filter(!is.na(price_ugx), price_ugx > 1e6, !is.na(year)) |>
    mutate(model = tools::toTitleCase(tolower(model)), from = (year %/% 5) * 5, to = from + 4) |>
    group_by(make, model, from, to) |>
    summarise(n = n(), med = median(price_ugx), lo = quantile(price_ugx, .25),
              hi = quantile(price_ugx, .75), fetched = max(as.Date(last_seen_at)), .groups = "drop") |>
    filter(n >= 3)
  for (i in seq_len(nrow(bands))) {
    r <- bands[i, ]
    car <- sprintf("%d-%d %s %s", r$from, r$to, r$make, r$model)
    q <- sprintf("How much does a used %s cost in Uganda?", car)
    a <- sprintf(
      "Sellers on Jiji were asking about %s to %s shillings for a %s in %s, with most around %s. Mileage and condition move the price a lot, so compare a few before you buy.",
      millions(r$lo), millions(r$hi), car, format(r$fetched, "%B %Y"), millions(r$med)
    )
    out[[length(out) + 1]] <- example(q, a, "jiji.ug", license = "third-party listings", fetched = format(r$fetched))
  }
  out
}

# Wikidata dates arrive as "2008-01-01T00:00:00Z": just the year.
year_of <- function(x) if (is.na(x)) NA_character_ else substr(x, 1, 4)

model_fact_examples <- function(models) {
  out <- list()
  wanted <- vapply(seq_len(nrow(models)), function(i) {
    label <- models$label[[i]]
    any(vapply(seq_len(nrow(UGANDA_MODELS)), function(j) {
      grepl(UGANDA_MODELS$make[[j]], label, ignore.case = TRUE) &&
        grepl(sprintf("\\b%s\\b", UGANDA_MODELS$model[[j]]), label, ignore.case = TRUE)
    }, logical(1)))
  }, logical(1))
  m <- models[wanted, ] |> filter(!is.na(manufacturer)) |> distinct(label, .keep_all = TRUE)
  for (i in seq_len(nrow(m))) {
    r <- m[i, ]
    kind <- NA_character_
    # Wikidata sometimes files a model under itself ("Nissan Note (E11)" is a "Nissan Note"): not a kind.
    for (k in c(r$body, r$class)) {
      if (is.na(k) || tolower(k) %in% c("car", "car model", "automobile model")) next
      if (grepl(tolower(k), tolower(r$label), fixed = TRUE)) next
      kind <- tolower(k)
      break
    }
    from <- year_of(if (!is.na(r$production_start)) r$production_start else r$inception)
    to <- year_of(r$production_end)
    made <- if (!is.na(from) && !is.na(to)) sprintf("made from %s to %s", from, to)
      else if (!is.na(from)) sprintf("made since %s", from) else NA_character_
    parts <- c(
      if (!is.na(kind)) sprintf("a %s", kind),
      sprintf("from %s", r$manufacturer),
      if (!is.na(made)) made,
      if (!is.na(r$assembly)) sprintf("built in %s", r$assembly)
    )
    if (is.na(kind) && is.na(made)) next  # nothing worth saying
    q <- sprintf("What kind of car is the %s?", r$label)
    a <- sprintf("The %s is %s.", r$label, paste(parts, collapse = ", "))
    out[[length(out) + 1]] <- example(
      q, a, "wikidata.org",
      url = paste0("https://www.wikidata.org/wiki/", r$wikidata_id),
      license = "CC0-1.0", fetched = format(as.Date(r$fetched_at))
    )
  }
  out
}

# Deterministic: the same question always lands on the same side of the split.
is_valid <- function(question) {
  h <- digest::digest(question, algo = "xxhash32")
  strtoi(substr(h, 1, 6), 16L) %% VALID_SHARE == 0
}

write_examples <- function(name, examples) {
  dir.create(OUT_DIR, recursive = TRUE, showWarnings = FALSE)
  qs <- vapply(examples, function(e) e$messages[[1]]$content, character(1))
  examples <- examples[!duplicated(qs)]
  qs <- qs[!duplicated(qs)]
  valid <- vapply(qs, is_valid, logical(1))
  to_lines <- function(xs) vapply(xs, jsonlite::toJSON, character(1), auto_unbox = TRUE, null = "null")
  writeLines(enc2utf8(to_lines(examples[!valid])), file.path(OUT_DIR, sprintf("%s.jsonl", name)), useBytes = TRUE)
  writeLines(enc2utf8(to_lines(examples[valid])), file.path(OUT_DIR, sprintf("%s.valid.jsonl", name)), useBytes = TRUE)
  message(sprintf("  %-14s %4d train  %3d valid", name, sum(!valid), sum(valid)))
  c(train = sum(!valid), valid = sum(valid))
}

main <- function() {
  con <- db_connect()
  docs <- function(kind) DBI::dbGetQuery(con, sprintf(
    "select source, title, content, source_url, license, fetched_at from knowledge_doc where kind = '%s'", kind))
  parts <- docs("part")
  mfg <- docs("manufacturing")
  wiki_models <- docs("model") |> filter(!grepl("concept", title, ignore.case = TRUE))
  listings <- DBI::dbGetQuery(con, "select make, model, year, price_ugx, last_seen_at from listing where last_seen_at > now() - interval '30 days'")  # model feeds: already the right car
  models <- DBI::dbGetQuery(con, "select wikidata_id, label, manufacturer, class, body, production_start, production_end, inception, assembly, fetched_at from car_model")
  run <- DBI::dbGetQuery(con, "select id, started_at from data_run where status = 'ok' order by id desc limit 1")

  message("building training sets ...")
  counts <- list(
    parts = write_examples("parts", knowledge_examples(
      parts, "What does the %s do on a car?", "Tell me more about the %s: %s.", name = plain_name)),
    manufacturing = write_examples("manufacturing", knowledge_examples(
      mfg, "What is %s, in making cars?", "Tell me more about %s: %s.", name = plain_name)),
    car_models = write_examples("car_models", knowledge_examples(
      wiki_models, "What should I know about the %s?", "Tell me about the %s: %s.",
      skip = "concept|motorsport|racing|sales|award|marketing|recall|safety rating|reception")),
    prices = write_examples("prices", price_examples(listings)),
    model_facts = write_examples("model_facts", model_fact_examples(models))
  )

  manifest <- list(
    generated_at = format(Sys.time(), tz = "UTC"),
    format = "chat messages (user, assistant), one example per line; add the persona system prompt at training time",
    data_run = if (nrow(run)) list(id = run$id[1], started_at = format(run$started_at[1], tz = "UTC")) else NULL,
    files = list()
  )
  for (n in names(counts)) {
    manifest$files[[n]] <- list(
      train = sprintf("%s.jsonl", n), valid = sprintf("%s.valid.jsonl", n),
      train_examples = unname(counts[[n]]["train"]), valid_examples = unname(counts[[n]]["valid"])
    )
  }
  writeLines(jsonlite::toJSON(manifest, auto_unbox = TRUE, pretty = TRUE), file.path(OUT_DIR, "manifest.json"))
  total <- sum(vapply(counts, sum, numeric(1)))
  message("total: ", total, " examples; manifest -> ", file.path(OUT_DIR, "manifest.json"))

  DBI::dbDisconnect(con)
}

main()
