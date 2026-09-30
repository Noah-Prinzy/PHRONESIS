# Shared HTTP + caching helpers. Everything goes through ph_get() so every
# request is identified, throttled, retried and cached the same way.

USER_AGENT <- "PhronesisDataBot/0.1 (+https://phronesis.ug; research; R batch pipeline)"

RAW_DIR <- "data-raw"

cache_path <- function(kind, name) {
  dir <- file.path(RAW_DIR, kind)
  dir.create(dir, recursive = TRUE, showWarnings = FALSE)
  file.path(dir, name)
}

# Listings change constantly: cache partitioned by day, so a re-run the same
# day is free but tomorrow refetches. Knowledge is stable: cache with a
# max-age instead.
cache_fresh <- function(path, max_age_days) {
  if (!file.exists(path)) return(FALSE)
  as.numeric(Sys.time() - file.info(path)$mtime, units = "days") < max_age_days
}

ph_get <- function(url, kind, name, max_age_days = 1, delay_secs = 2, quiet = FALSE) {
  path <- cache_path(kind, name)
  if (cache_fresh(path, max_age_days)) {
    if (!quiet) message("cached: ", name)
    return(readLines(path, warn = FALSE, encoding = "UTF-8") |> paste(collapse = "\n"))
  }
  req <- httr2::request(url) |>
    httr2::req_user_agent(USER_AGENT) |>
    httr2::req_headers(
      Accept = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      `Accept-Language` = "en-US,en;q=0.9"
    ) |>
    httr2::req_throttle(1 / delay_secs) |>
    httr2::req_retry(max_tries = 3) |>
    httr2::req_error(body = function(resp) NULL)
  resp <- try(httr2::req_perform(req), silent = TRUE)
  if (inherits(resp, "try-error") || httr2::resp_status(resp) != 200) {
    status <- if (inherits(resp, "try-error")) "error" else httr2::resp_status(resp)
    # A 404 is a real answer (e.g. Jiji has no page after the last results
    # page) — callers treat NULL as end-of-data. Only network/server trouble
    # deserves a warning.
    if (status != 404) warning(sprintf("fetch failed (%s): %s", status, url))
    return(NULL)
  }
  text <- httr2::resp_body_string(resp)
  writeLines(enc2utf8(text), path, useBytes = TRUE)
  if (!quiet) message("fetched: ", name, " (", nchar(text), " chars)")
  enc2utf8(text)
}

# A file (spreadsheets, images) saved as-is, with the same identity, throttle and
# cache. Returns the local path, or NULL if it couldn't be fetched.
ph_download <- function(url, kind, name, max_age_days = 30, delay_secs = 1.5) {
  path <- cache_path(kind, name)
  if (cache_fresh(path, max_age_days)) return(path)
  req <- httr2::request(url) |>
    httr2::req_user_agent(USER_AGENT) |>
    httr2::req_throttle(1 / delay_secs) |>
    httr2::req_retry(max_tries = 3) |>
    httr2::req_error(body = function(resp) NULL)
  resp <- try(httr2::req_perform(req, path = path), silent = TRUE)
  if (inherits(resp, "try-error") || httr2::resp_status(resp) != 200) {
    unlink(path)
    warning("download failed: ", url)
    return(NULL)
  }
  path
}

# JSON GET with the same discipline (used for the MediaWiki and SPARQL APIs).
ph_get_json <- function(url, kind, name, max_age_days = 1, delay_secs = 2, quiet = TRUE) {
  text <- ph_get(url, kind, name, max_age_days = max_age_days, delay_secs = delay_secs, quiet = quiet)
  if (is.null(text)) return(NULL)
  jsonlite::fromJSON(text, simplifyVector = FALSE)
}

sparql <- function(query, name, max_age_days = 7) {
  url <- paste0(
    "https://query.wikidata.org/sparql?format=json&query=",
    utils::URLencode(query, reserved = TRUE)
  )
  ph_get_json(url, "wikidata", name, max_age_days = max_age_days)
}

# Flatten one SPARQL result row to a named character vector.
sparql_row <- function(binding) {
  vapply(binding, function(x) x$value %||% NA_character_, character(1))
}

`%||%` <- function(a, b) if (is.null(a)) b else a
