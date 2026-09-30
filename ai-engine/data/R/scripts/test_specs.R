# Smoke test: generations for a few models, as they'd land in car_generation.
Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")

g <- fetch_generations(tibble::tribble(
  ~make,    ~model,
  "Toyota", "Premio",
  "Toyota", "Fielder",
  "Nissan", "X-Trail",
  "Toyota", "Harrier"
))
options(width = 200)
for (i in seq_len(nrow(g))) {
  r <- g[i, ]
  cat(sprintf("\n%s %s | %s | %s | %s–%s\n  engine: %s\n  gearbox: %s | layout: %s\n  size: %s long, %s wheelbase | weight: %s\n",
    r$make, r$model, r$generation, r$model_code, r$year_from, r$year_to %||% "now",
    substr(r$engine, 1, 160), substr(r$transmission, 1, 80), substr(r$layout, 1, 60), r$length, r$wheelbase, r$weight))
}
