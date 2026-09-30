# Jiji.ug listings, model by model. Each make-model has its own feed
# (/api_web/v1/listing?slug=cars&tag=toyota-premio), filtered by the car's
# real model, so a search for Allion no longer brings back Land Cruisers.
# A feed pages through `next_url` and stops after about four pages (~90 ads),
# which is plenty for a price range.

# The makes and models Ugandan drivers buy and sell, as Jiji files them.
# `tag` is Jiji's make-model slug; `model` is what people call it (and what
# he looks up). Checked against Jiji on 2026-09-30: every tag here has listings.
JIJI_MODELS <- tibble::tribble(
  ~make,           ~model,               ~tag,
  "Toyota",        "Premio",             "toyota-premio",
  "Toyota",        "Allion",             "toyota-allion",
  "Toyota",        "Harrier",            "toyota-harrier",
  "Toyota",        "Noah",               "toyota-noah",
  "Toyota",        "Wish",               "toyota-wish",
  "Toyota",        "Corolla",            "toyota-corolla",
  "Toyota",        "Fielder",            "toyota-corolla-fielder",
  "Toyota",        "Axio",               "toyota-axio",
  "Toyota",        "Spacio",             "toyota-spacio",
  "Toyota",        "RunX",               "toyota-runx",
  "Toyota",        "RAV4",               "toyota-rav4",
  "Toyota",        "Vitz",               "toyota-vitz",
  "Toyota",        "IST",                "toyota-ist",
  "Toyota",        "Probox",             "toyota-probox",
  "Toyota",        "Succeed",            "toyota-succeed",
  "Toyota",        "Land Cruiser",       "toyota-land-cruiser",
  "Toyota",        "Land Cruiser Prado", "toyota-land-cruiser-prado",
  "Toyota",        "Mark X",             "toyota-mark-x",
  "Toyota",        "Ipsum",              "toyota-ipsum",
  "Toyota",        "Voxy",               "toyota-voxy",
  "Toyota",        "Passo",              "toyota-passo",
  "Toyota",        "Raum",               "toyota-raum",
  "Toyota",        "Sienta",             "toyota-sienta",
  "Toyota",        "Vanguard",           "toyota-vanguard",
  "Toyota",        "Hilux",              "toyota-hilux",
  "Toyota",        "Crown",              "toyota-crown",
  "Toyota",        "Camry",              "toyota-camry",
  "Toyota",        "Belta",              "toyota-belta",
  "Toyota",        "Rush",               "toyota-rush",
  "Toyota",        "Caldina",            "toyota-caldina",
  "Toyota",        "Estima",             "toyota-estima",
  "Toyota",        "Alphard",            "toyota-alphard",
  "Toyota",        "Kluger",             "toyota-kluger",
  "Toyota",        "Avensis",            "toyota-avensis",
  "Toyota",        "Platz",              "toyota-platz",
  "Toyota",        "Porte",              "toyota-porte",
  "Toyota",        "Ractis",             "toyota-ractis",
  "Toyota",        "TownAce",            "toyota-townace",
  "Toyota",        "Starlet",            "toyota-starlet",
  "Nissan",        "X-Trail",            "nissan-x-trail",
  "Nissan",        "Note",               "nissan-note",
  "Nissan",        "Tiida",              "nissan-tiida",
  "Nissan",        "March",              "nissan-march",
  "Nissan",        "Dualis",             "nissan-dualis",
  "Nissan",        "Serena",             "nissan-serena",
  "Nissan",        "Murano",             "nissan-murano",
  "Nissan",        "Navara",             "nissan-navara",
  "Nissan",        "Patrol",             "nissan-patrol",
  "Nissan",        "Wingroad",           "nissan-wingroad",
  "Nissan",        "Juke",               "nissan-juke",
  "Subaru",        "Forester",           "subaru-forester",
  "Subaru",        "Impreza",            "subaru-impreza",
  "Subaru",        "Legacy",             "subaru-legacy",
  "Subaru",        "Outback",            "subaru-outback",
  "Subaru",        "XV",                 "subaru-xv",
  "Subaru",        "Exiga",              "subaru-exiga",
  "Mitsubishi",    "Pajero",             "mitsubishi-pajero",
  "Mitsubishi",    "Outlander",          "mitsubishi-outlander",
  "Mitsubishi",    "RVR",                "mitsubishi-rvr",
  "Mitsubishi",    "Colt",               "mitsubishi-colt",
  "Mercedes-Benz", "C-Class",            "mercedes-benz-c-class",
  "Mercedes-Benz", "C-Class",            "mercedes-benz-c200",
  "Mercedes-Benz", "E-Class",            "mercedes-benz-e-class",
  "Mercedes-Benz", "M-Class",            "mercedes-benz-m-class",
  "Mercedes-Benz", "S-Class",            "mercedes-benz-s-class",
  "Mercedes-Benz", "A-Class",            "mercedes-benz-a-class",
  "Mercedes-Benz", "G-Class",            "mercedes-benz-g-class",
  "BMW",           "X5",                 "bmw-x5",
  "BMW",           "X3",                 "bmw-x3",
  "BMW",           "X1",                 "bmw-x1",
  "BMW",           "3 Series",           "bmw-3-series",
  "Honda",         "Fit",                "honda-fit",
  "Honda",         "CR-V",               "honda-cr-v",
  "Honda",         "Odyssey",            "honda-odyssey",
  "Honda",         "Vezel",              "honda-vezel",
  "Mazda",         "Demio",              "mazda-demio",
  "Mazda",         "Axela",              "mazda-axela",
  "Mazda",         "Atenza",             "mazda-atenza",
  "Mazda",         "CX-5",               "mazda-cx-5",
  "Volkswagen",    "Golf",               "volkswagen-golf",
  "Volkswagen",    "Passat",             "volkswagen-passat",
  "Volkswagen",    "Touareg",            "volkswagen-touareg",
  "Volkswagen",    "Tiguan",             "volkswagen-tiguan",
  "Volkswagen",    "Polo",               "volkswagen-polo",
  "Land Rover",    "Range Rover",        "land-rover-range-rover",
  "Land Rover",    "Range Rover Sport",  "land-rover-range-rover-sport",
  "Land Rover",    "Range Rover Evoque", "land-rover-range-rover-evoque",
  "Land Rover",    "Discovery",          "land-rover-discovery",
  "Land Rover",    "Freelander",         "land-rover-freelander",
  "Land Rover",    "Defender",           "land-rover-defender",
  "Ford",          "Ranger",             "ford-ranger",
  "Ford",          "Escape",             "ford-escape",
  "Ford",          "Explorer",           "ford-explorer",
  "Ford",          "Everest",            "ford-everest",
  "Lexus",         "RX",                 "lexus-rx",
  "Lexus",         "GX",                 "lexus-gx",
  "Lexus",         "LX",                 "lexus-lx",
  "Suzuki",        "Escudo",             "suzuki-escudo",
  "Suzuki",        "Swift",              "suzuki-swift",
  "Isuzu",         "D-Max",              "isuzu-d-max",
  "Isuzu",         "MU-X",               "isuzu-mu-x",
  "Kia",           "Sportage",           "kia-sportage"
) |>
  dplyr::mutate(slug = "cars") |>
  # Minibuses (the Hiace taxis) are filed under buses, not cars.
  dplyr::bind_rows(tibble::tibble(make = "Toyota", model = "Hiace", tag = "toyota-hiace", slug = "buses"))

jiji_feed_url <- function(tag, slug = "cars") {
  sprintf("https://jiji.ug/api_web/v1/listing?slug=%s&tag=%s&init_page=true&webp=true", slug, tag)
}

# One page of a feed -> tidy tibble of its adverts.
parse_jiji_feed <- function(page, make, model, tag) {
  ads <- page$adverts_list$adverts
  if (length(ads) == 0) return(NULL)
  field <- function(f) vapply(ads, function(a) as.character(f(a) %||% NA_character_), character(1))
  tibble::tibble(
    listing_id  = field(function(a) a$guid),
    url         = paste0("https://jiji.ug", sub("\\?.*$", "", field(function(a) a$url))),
    title       = field(function(a) a$title),
    price_ugx   = suppressWarnings(as.numeric(field(function(a) a$price_obj$value))),
    description = field(function(a) a$short_description),
    attrs       = field(function(a) paste(vapply(a$attrs, function(x) paste0(x$name, ": ", x$value), character(1)), collapse = "; ")),
    region      = field(function(a) paste(c(a$region_name, a$region_parent_name), collapse = ", ")),
    make        = make,
    model       = model,
    query       = paste0("tag:", tag)
  )
}

clean_jiji <- function(df) {
  df |>
    dplyr::mutate(
      year = suppressWarnings(as.integer(sub(".*\\b(19|20)([0-9]{2})\\b.*", "\\1\\2", .data$title))),
      fetched_at = Sys.time()
    ) |>
    dplyr::distinct(listing_id, .keep_all = TRUE)
}

fetch_jiji <- function(models = JIJI_MODELS, max_pages = 6) {
  out <- list()
  for (i in seq_len(nrow(models))) {
    m <- models[i, ]
    url <- jiji_feed_url(m$tag, m$slug)
    pages <- 0
    while (!is.null(url) && pages < max_pages) {
      pages <- pages + 1
      page <- ph_get_json(url, "jiji", sprintf("%s-p%d.json", m$tag, pages), max_age_days = 1, delay_secs = 1.5)
      df <- if (is.null(page)) NULL else parse_jiji_feed(page, m$make, m$model, m$tag)
      if (is.null(df)) break
      out[[length(out) + 1]] <- df
      url <- page$next_url
    }
    message(sprintf("%s %s: %d page(s)", m$make, m$model, pages))
  }
  dplyr::bind_rows(out) |> clean_jiji()
}
