# Only the Wikipedia articles (parts, manufacturing, models) into knowledge_doc, without the
# Jiji, fuel and picture steps of run_all.R. Run from ai-engine/data/R:
#   Rscript scripts/refresh_knowledge.R

Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")
suppressPackageStartupMessages(library(dplyr))

shape_knowledge <- function(df) {
  df |>
    filter(!is.na(text), nchar(trimws(text)) > 0) |>
    transmute(
      source = "wikipedia.org", title, kind, content = text, source_url, license,
      fetched_at = Sys.time()
    ) |>
    distinct(title, .keep_all = TRUE)
}

con <- db_connect()
knowledge <- bind_rows(
  shape_knowledge(fetch_wiki_parts()),
  shape_knowledge(fetch_wiki_manufacturing()),
  shape_knowledge(fetch_wiki_models())
) |> distinct(title, .keep_all = TRUE)
n <- db_upsert(con, "knowledge_doc", knowledge, key = c("source", "title"))
kept <- knowledge$title[knowledge$kind == "part"]
DBI::dbExecute(con, sprintf(
  "delete from knowledge_doc where kind = 'part' and title not in (%s)",
  paste(DBI::dbQuoteString(con, kept), collapse = ", ")
))
message(sprintf("%d docs, %d inserted/updated", nrow(knowledge), n))
DBI::dbDisconnect(con)
