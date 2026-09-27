# Smoke test: Wikidata models + Wikipedia parts/manufacturing/model extracts.
Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")

models <- fetch_wikidata_models(manufacturers = c(Toyota = "Q53268"))
cat("\n=== wikidata rows:", nrow(models), "===\n")
print(utils::head(models[, c("carLabel", "classLabel", "inception")], 5))

parts <- fetch_wiki_parts()
cat("\n=== part articles:", nrow(parts), "===\n")
print(parts[1:5, c("title", "kind")])

mfg <- fetch_wiki_manufacturing()
cat("\n=== manufacturing articles:", nrow(mfg), "===\n")
print(mfg[1:5, c("title", "kind")])

wiki_models <- fetch_wiki_models()
cat("\n=== model articles:", nrow(wiki_models), "===\n")
print(wiki_models[1:5, c("title", "kind")])
cat("\npremio text sample:", substr(wiki_models$text[wiki_models$title == "Toyota Premio"], 1, 200), "\n")
