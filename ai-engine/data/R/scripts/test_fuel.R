# Smoke test: official fuel figures from two editions of Japan's lists.
Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")
options(width = 200)

fuel <- fetch_fuel(MLIT_EDITIONS[c("2014", "2026")])
cat("\nrows:", nrow(fuel), " models:", nrow(dplyr::distinct(fuel, make, model)), "\n")
print(dplyr::count(fuel, make, sort = TRUE))
show <- fuel[fuel$model %in% c("Premio", "Fielder", "X-Trail", "C-Class", "Golf"), c("model", "on_sale", "test", "fuel", "chassis", "engine", "displacement_l", "drive", "km_per_l_min", "km_per_l_max")]
print(as.data.frame(show[order(show$model, show$on_sale), ]))
