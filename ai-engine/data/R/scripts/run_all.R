# The whole data pipeline in one run: fetch everything, land it in Postgres.
# Run from ai-engine/data/R:  Rscript scripts/run_all.R

Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")
suppressPackageStartupMessages(library(dplyr))

step <- function(label) message("[", format(Sys.time(), "%H:%M:%S"), "] ", label, " ...")

# jiji rows -> the listing table. The query is "toyota premio"; make/model
# come from splitting it, since every query is Toyota for now.
shape_listings <- function(df) {
  df |>
    mutate(
      source = "jiji.ug",
      make = "Toyota",
      model = tools::toTitleCase(sub("^toyota\\s+", "", query)),
      last_seen_at = fetched_at
    ) |>
    # Jiji's search also returns other cars (a search for Allion brings back
    # Land Cruisers): keep a listing only if its title names its model.
    filter(grepl(model, title, ignore.case = TRUE)) |>
    select(source, listing_id, url, title, make, model, year, price_ugx,
           description, attrs, region, query, last_seen_at)
}

# wikidata rows -> the car_model table.
shape_models <- function(df) {
  df |>
    transmute(
      wikidata_id = sub("^.*/", "", car),  # URI -> QID
      label = carLabel,
      description = carDescription,
      manufacturer = manufacturerLabel,
      class = classLabel,
      body = bodyLabel,
      production_start = start,
      production_end = end,
      inception,
      assembly = assemblyLabel,
      fetched_at = Sys.time()
    ) |>
    distinct(wikidata_id, .keep_all = TRUE)
}

# wikipedia extracts -> the knowledge_doc table. Fetchers already set
# kind/license/source_url on each row.
shape_knowledge <- function(df) {
  df |>
    filter(!is.na(text), nchar(trimws(text)) > 0) |>  # missing articles -> no extract
    transmute(
      source = "wikipedia.org",
      title,
      kind,
      content = text,
      source_url,
      license,
      fetched_at = Sys.time()
    ) |>
    distinct(title, .keep_all = TRUE)
}

main <- function() {
  con <- db_connect()
  # A previous crashed run leaves a 'running' row behind — close it out.
  DBI::dbExecute(con, "update data_run set status = 'failed', finished_at = now(), detail = detail || '{\"abandoned\": true}'::jsonb where status = 'running'")
  DBI::dbExecute(con, "insert into data_run (status) values ('running')")
  run_id <- DBI::dbGetQuery(con, "select max(id) as id from data_run")$id[1]

  finish <- function(status, detail = list()) {
    DBI::dbExecute(con, sprintf(
      "update data_run set status = %s, finished_at = now(), detail = %s where id = %s",
      DBI::dbQuoteString(con, status),
      DBI::dbQuoteString(con, jsonlite::toJSON(detail, auto_unbox = TRUE)),
      run_id
    ))
  }

  detail <- list()
  ok <- TRUE
  tryCatch({
    step("jiji.ug listings")
    listings <- shape_listings(fetch_jiji(pages = 5))
    n <- db_upsert(con, "listing", listings, key = c("source", "listing_id"))
    db_touch_seen(con, listings)  # unchanged rows still need their last_seen_at bumped
    # Listings filed under the wrong model by earlier runs go.
    DBI::dbExecute(con, "delete from listing where model is not null and title not ilike '%' || model || '%'")
    detail$listing_rows <- nrow(listings); detail$listing_changed <- n
    message(sprintf("  -> %d listings, %d inserted/updated", nrow(listings), n))

    step("wikidata car models")
    models <- shape_models(fetch_wikidata_models())
    n <- db_upsert(con, "car_model", models, key = "wikidata_id")
    detail$model_rows <- nrow(models); detail$model_changed <- n
    message(sprintf("  -> %d models, %d inserted/updated", nrow(models), n))

    step("wikipedia knowledge (parts, manufacturing, models)")
    knowledge <- bind_rows(
      shape_knowledge(fetch_wiki_parts()),
      shape_knowledge(fetch_wiki_manufacturing()),
      shape_knowledge(fetch_wiki_models())
    ) |> distinct(title, .keep_all = TRUE)
    n <- db_upsert(con, "knowledge_doc", knowledge, key = c("source", "title"))
    # The parts list is curated: articles no longer on it (the old category sweep) go.
    kept <- knowledge$title[knowledge$kind == "part"]
    if (length(kept)) {
      DBI::dbExecute(con, sprintf(
        "delete from knowledge_doc where kind = 'part' and title not in (%s)",
        paste(DBI::dbQuoteString(con, kept), collapse = ", ")
      ))
    }
    detail$knowledge_rows <- nrow(knowledge); detail$knowledge_changed <- n
    message(sprintf("  -> %d docs, %d inserted/updated", nrow(knowledge), n))

    step("wikimedia car pictures")
    images <- fetch_car_images()
    n <- db_upsert(con, "car_image", images, key = c("make", "model"))
    detail$image_rows <- nrow(images); detail$image_changed <- n
    message(sprintf("  -> %d pictures, %d inserted/updated", nrow(images), n))

    finish("ok", detail)
    message("run ", run_id, ": ok")
  }, error = function(e) {
    ok <<- FALSE
    finish("failed", list(error = conditionMessage(e)))
    message("FAILED: ", conditionMessage(e))
  })

  DBI::dbDisconnect(con)
  if (!ok) quit(status = 1)
}

main()
