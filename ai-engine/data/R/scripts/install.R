packages <- c("jsonlite", "robotstxt", "dplyr", "tidyr", "purrr", "stringr",
              "tibble", "arrow", "DBI", "RPostgres", "lubridate", "digest")
for (p in packages) {
  ok <- requireNamespace(p, quietly = TRUE)
  if (!ok) {
    renv::install(p)
    ok <- requireNamespace(p, quietly = TRUE)
  }
  cat(p, ok, "\n")
}
renv::snapshot()
cat("SNAPSHOT DONE\n")
