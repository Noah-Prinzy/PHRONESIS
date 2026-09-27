# Smoke test: fetch two queries, two pages, show what we got.
Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")

df <- fetch_jiji(queries = c("toyota premio", "toyota harrier"), pages = 2)
cat("\n=== rows:", nrow(df), "===\n")
print(utils::head(df, 3))
cat("\nprice range:", range(df$price_ugx, na.rm = TRUE), "\n")
cat("regions:", paste(unique(df$region), collapse = " | "), "\n")
cat("years:", paste(sort(unique(df$year)), collapse = ","), "\n")
