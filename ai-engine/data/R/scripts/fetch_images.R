# Just the car pictures, without the rest of the pipeline. run_all.R does this too.
# Run from ai-engine/data/R:  Rscript scripts/fetch_images.R

Sys.setenv(RENV_CONFIG_SANDBOX_ENABLED = "FALSE")
for (f in list.files("R", full.names = TRUE)) source(f, encoding = "UTF-8")
suppressPackageStartupMessages(library(dplyr))

con <- db_connect()
images <- fetch_car_images()
n <- db_upsert(con, "car_image", images, key = c("make", "model"))
message(sprintf("%d pictures, %d inserted/updated", nrow(images), n))
DBI::dbDisconnect(con)
