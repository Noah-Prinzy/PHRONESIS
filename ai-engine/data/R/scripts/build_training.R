# Build fine-tuning sets (JSONL, chat format) from what's in Postgres.
# Every example carries provenance in `meta` (source, url, license, fetched)
# so attribution survives into training. Run from ai-engine/data/R:
#   Rscript scripts/build_training.R
# Writes to ai-engine/training/.

Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")
suppressPackageStartupMessages(library(dplyr))

# ai-engine/data/R/scripts -> ai-engine/training
OUT_DIR <- Sys.getenv("TRAINING_DIR", "../../training")

fmt_ugx <- function(x) formatC(x, format = "d", big.mark = ",")

# One chat-format example. Keep answers under ~1500 chars, cut at a paragraph.
example <- function(question, answer, source, url = NA, license = NA, fetched = NA) {
  answer <- trimws(answer)
  if (nchar(answer) > 1500) {
    cut <- substr(answer, 1, 1500)
    last <- max(gregexpr("\n\n", cut)[[1]])
    if (last > 400) answer <- substr(cut, 1, last - 1) else answer <- cut
  }
  list(
    messages = list(
      list(role = "user", content = question),
      list(role = "assistant", content = answer)
    ),
    meta = list(source = source, url = url, license = license, fetched = fetched)
  )
}

# Split a plaintext Wikipedia extract into intro + named sections.
wiki_sections <- function(content) {
  lines <- strsplit(content, "\n", fixed = TRUE)[[1]]
  heads <- grep("^=+ .+ =+$", lines)
  if (length(heads) == 0) {
    return(list(list(heading = NA_character_, body = trimws(paste(lines, collapse = "\n")))))
  }
  first <- heads[[1]]
  out <- list()
  intro <- trimws(paste(lines[seq_len(first - 1)], collapse = "\n"))
  if (nchar(intro) > 0) out[[length(out) + 1]] <- list(heading = NA_character_, body = intro)
  bounds <- c(heads, length(lines) + 1)
  for (i in seq_along(heads)) {
    body <- trimws(paste(lines[(heads[[i]] + 1):(bounds[[i + 1]] - 1)], collapse = "\n"))
    heading <- trimws(gsub("^=+\\s*|\\s*=+$", "", lines[[heads[[i]]]]))
    if (nchar(body) > 150 && !grepl("^See also$|^References$|^External links$|^Notes$|^Further reading$|^Bibliography$|^Citations$", heading)) {
      out[[length(out) + 1]] <- list(heading = heading, body = body)
    }
  }
  out[seq_len(min(length(out), 12))]
}

# --- builders ----------------------------------------------------------------

knowledge_examples <- function(docs, intro_q, section_q) {
  out <- list()
  for (i in seq_len(nrow(docs))) {
    d <- docs[i, ]
    # "List of auto parts" is an index page, not a part itself.
    if (is.na(d$content) || nchar(d$content) < 200 || grepl("^List of", d$title)) next
    for (s in wiki_sections(d$content)) {
      q <- if (is.na(s$heading)) sprintf(intro_q, d$title)
        else sprintf(section_q, s$heading, d$title)
      out[[length(out) + 1]] <- example(
        q, s$body, d$source, d$source_url, d$license,
        format(as.Date(d$fetched_at))
      )
    }
  }
  out
}

price_examples <- function(listings) {
  out <- list()
  listings <- listings |>
    mutate(price_ugx = as.numeric(price_ugx))  # bigint -> integer64
  per_model <- listings |>
    filter(!is.na(price_ugx), price_ugx > 1e6) |>  # drop junk prices
    group_by(make, model) |>
    summarise(n = n(), med = median(price_ugx), lo = quantile(price_ugx, .25),
              hi = quantile(price_ugx, .75), years = paste(range(year, na.rm = TRUE), collapse = "-"),
              fetched = max(as.Date(last_seen_at)), .groups = "drop") |>
    filter(n >= 3)
  for (i in seq_len(nrow(per_model))) {
    r <- per_model[i, ]
    q <- sprintf("What should I expect to pay for a used %s in Uganda?", r$model)
    a <- sprintf(
      "Based on %d current listings on jiji.ug (model years %s, checked %s), a used %s %s typically asks %s to %s, around %s at the middle of the range. Asking prices vary with year, mileage and condition, so treat this as a guide and compare a few cars before you buy.",
      r$n, r$years, format(r$fetched), r$make, r$model, fmt_ugx(r$lo), fmt_ugx(r$hi), fmt_ugx(r$med)
    )
    out[[length(out) + 1]] <- example(q, a, "jiji.ug", license = "third-party listings", fetched = format(r$fetched))
  }
  out
}

# Wikidata dates arrive as "2008-01-01T00:00:00Z" — show just the year-month.
fmt_wd_date <- function(x) {
  if (is.na(x)) return(NA_character_)
  m <- regmatches(x, regexec("^([0-9]{4})(-[0-9]{2})?", x))[[1]]
  if (length(m) < 2 || m[2] == "") x else if (is.na(m[3])) m[2] else paste0(m[2], m[3])
}

model_fact_examples <- function(models) {
  out <- list()
  m <- models |> filter(!is.na(manufacturer)) |>
    distinct(label, .keep_all = TRUE)
  for (i in seq_len(nrow(m))) {
    r <- m[i, ]
    facts <- c()
    if (!is.na(r$class)) facts <- c(facts, sprintf("a %s", tolower(r$class)))
    if (!is.na(r$body)) facts <- c(facts, sprintf("its body style being a %s", tolower(r$body)))
    when <- NULL
    if (!is.na(r$production_start)) when <- fmt_wd_date(r$production_start)
    if (!is.na(r$production_end)) {
      end <- fmt_wd_date(r$production_end)
      when <- if (is.null(when)) paste("until", end) else paste(when, "to", end)
    }
    if (!is.na(r$inception) && is.null(when)) when <- paste("introduced in", fmt_wd_date(r$inception))
    if (!is.null(when)) facts <- c(facts, if (grepl("^introduced in", when)) when else paste("in production", when))
    if (!is.na(r$assembly)) facts <- c(facts, sprintf("assembled in %s", r$assembly))
    if (length(facts) == 0) next
    q <- sprintf("What kind of car is the %s?", r$label)
    a <- sprintf("The %s is %s, made by %s.", r$label, paste(facts, collapse = ", "), r$manufacturer)
    desc <- trimws(sub("[.]$", "", r$description %||% ""))
    if (!is.na(desc) && nzchar(desc) && tolower(desc) != "car model") a <- paste(a, desc, ".")
    out[[length(out) + 1]] <- example(
      q, a, "wikidata.org",
      url = paste0("https://www.wikidata.org/wiki/", r$wikidata_id),
      license = "CC0-1.0", fetched = format(as.Date(r$fetched_at))
    )
  }
  out
}

write_examples <- function(name, examples) {
  dir.create(OUT_DIR, recursive = TRUE, showWarnings = FALSE)
  path <- file.path(OUT_DIR, sprintf("%s.jsonl", name))
  lines <- vapply(examples, jsonlite::toJSON, character(1), auto_unbox = TRUE, null = "null")
  writeLines(lines, path, useBytes = TRUE)
  message(sprintf("  %-16s %5d examples  -> %s", name, length(examples), path))
  length(examples)
}

main <- function() {
  con <- db_connect()

  parts <- DBI::dbGetQuery(con, "select title, content, source_url, license, fetched_at from knowledge_doc where kind = 'part'")
  mfg <- DBI::dbGetQuery(con, "select title, content, source_url, license, fetched_at from knowledge_doc where kind = 'manufacturing'")
  wiki_models <- DBI::dbGetQuery(con, "select title, content, source_url, license, fetched_at from knowledge_doc where kind = 'model'")
  listings <- DBI::dbGetQuery(con, "select make, model, year, price_ugx, last_seen_at from listing where last_seen_at > now() - interval '7 days'")
  models <- DBI::dbGetQuery(con, "select wikidata_id, label, description, manufacturer, class, body, production_start, production_end, inception, assembly, fetched_at from car_model")
  run <- DBI::dbGetQuery(con, "select id, started_at from data_run where status = 'ok' order by id desc limit 1")

  message("building training sets ...")
  counts <- c(
    parts = write_examples("parts", knowledge_examples(
      parts, "What is a %s on a car, and what does it do?", "What about the %s of a %s?")),
    manufacturing = write_examples("manufacturing", knowledge_examples(
      mfg, "How does %s work in car manufacturing?", "What happens during %s in %s?")),
    car_models = write_examples("car_models", knowledge_examples(
      wiki_models, "What should I know about the %s?", "What is the %s of the %s?")),
    prices = write_examples("prices", price_examples(listings)),
    model_facts = write_examples("model_facts", model_fact_examples(models))
  )

  manifest <- list(
    generated_at = format(Sys.time(), tz = "UTC"),
    data_run = if (nrow(run)) list(id = run$id[1], started_at = format(run$started_at[1], tz = "UTC")) else NULL,
    files = list()
  )
  for (n in names(counts)) {
    manifest$files[[n]] <- list(file = sprintf("%s.jsonl", n), examples = counts[[n]])
  }
  writeLines(jsonlite::toJSON(manifest, auto_unbox = TRUE, pretty = TRUE), file.path(OUT_DIR, "manifest.json"))
  message("total: ", sum(counts), " examples; manifest -> ", file.path(OUT_DIR, "manifest.json"))

  DBI::dbDisconnect(con)
}

main()
