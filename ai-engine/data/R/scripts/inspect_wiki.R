Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")
m <- fetch_wikidata_models(c(Toyota = "Q53268"))
cat("rows:", nrow(m), "\n")
cat("with inception:", sum(!is.na(m$inception)),
    " start:", sum(!is.na(m$start)),
    " end:", sum(!is.na(m$end)),
    " assembly:", sum(!is.na(m$assemblyLabel)),
    " body:", sum(!is.na(m$bodyLabel)), "\n")
w <- fetch_wiki_models()
cat("no-text titles:", paste(w$title[is.na(w$text)], collapse = " | "), "\n")
cat("with text:", sum(!is.na(w$text)), "of", nrow(w), "\n")
