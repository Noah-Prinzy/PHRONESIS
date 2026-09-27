# The R batch pipeline (docs/PLAN.md): fetches listings and knowledge on a
# schedule, never on the live path. Build context is ai-engine/data/R.
FROM rocker/r-ver:4.6.1

RUN apt-get update && apt-get install -y --no-install-recommends \
      libpq-dev libcurl4-openssl-dev libssl-dev libxml2-dev libfontconfig1-dev \
      libfreetype6-dev libharfbuzz-dev libfribidi-dev libpng-dev libtiff5-dev \
      libjpeg-dev libicu-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /pipeline

COPY renv.lock ./
RUN Rscript -e "install.packages('renv', repos = 'https://cloud.r-project.org'); renv::restore(prompt = FALSE)"

COPY R/ R/
COPY scripts/ scripts/

ENV RENV_CONFIG_SANDBOX_ENABLED=FALSE

# run_all refreshes listings + knowledge; build_training emits fine-tuning
# sets from whatever is in Postgres. One looping container keeps the
# schedule — simpler than cron inside the image.
CMD ["sh", "-c", "while true; do Rscript scripts/run_all.R || true; Rscript scripts/build_training.R || true; sleep \"$((${REFRESH_HOURS:-24} * 3600))\"; done"]
