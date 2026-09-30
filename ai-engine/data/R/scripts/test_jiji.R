# Smoke test: fetch three model feeds, show what we got.
Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")

df <- fetch_jiji(models = JIJI_MODELS[JIJI_MODELS$model %in% c("Premio", "Allion", "Forester"), ])
cat("\n=== rows:", nrow(df), "===\n")
print(utils::head(df[, c("make", "model", "title", "year", "price_ugx", "region")], 5))
print(table(df$model))
cat("\nprice range:", range(df$price_ugx, na.rm = TRUE), "\n")
cat("titles not naming their model:", sum(!mapply(grepl, df$model, df$title, ignore.case = TRUE)), "\n")
