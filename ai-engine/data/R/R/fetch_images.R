# A picture of each car model people drive in Uganda: the lead image of the
# model's English Wikipedia article, looked up on Wikimedia Commons for its
# licence and author. Only the details are stored; the image stays on
# Wikimedia, and credit travels with it (CC BY-SA needs attribution).

# The models on Ugandan roads: everything Jiji lists, and the other common imports.
IMAGE_MODELS <- tibble::tribble(
  ~make,        ~model,                 ~article,
  "Toyota",     "Premio",               "Toyota Premio",
  "Toyota",     "Allion",               "Toyota Allion",
  "Toyota",     "Harrier",              "Toyota Harrier",
  "Toyota",     "Noah",                 "Toyota Noah",
  "Toyota",     "Wish",                 "Toyota Wish",
  "Toyota",     "Ipsum",                "Toyota Ipsum",
  "Toyota",     "Vitz",                 "Toyota Vitz",
  "Toyota",     "Corolla",              "Toyota Corolla",
  "Toyota",     "Fielder",              "Toyota Corolla Fielder",
  "Toyota",     "Mark X",               "Toyota Mark X",
  "Toyota",     "Rav4",                 "Toyota RAV4",
  "Toyota",     "Land Cruiser",         "Toyota Land Cruiser",
  "Toyota",     "Land Cruiser Prado",   "Toyota Land Cruiser Prado",
  "Toyota",     "Hiace",                "Toyota HiAce",
  "Toyota",     "Probox",               "Toyota Probox",
  "Toyota",     "Ist",                  "Toyota Ist",
  "Toyota",     "Caldina",              "Toyota Caldina",
  "Toyota",     "Crown",                "Toyota Crown",
  "Toyota",     "Alphard",              "Toyota Alphard",
  "Toyota",     "Funcargo",             "Toyota Funcargo",
  "Toyota",     "Hilux",                "Toyota Hilux",
  "Nissan",     "X-Trail",              "Nissan X-Trail",
  "Nissan",     "Note",                 "Nissan Note",
  "Subaru",     "Forester",             "Subaru Forester",
  "Subaru",     "Impreza",              "Subaru Impreza",
  "Honda",      "Fit",                  "Honda Fit",
  "Mazda",      "Demio",                "Mazda2",
  "Mitsubishi", "Pajero",               "Mitsubishi Pajero",
  "Suzuki",     "Escudo",               "Suzuki Vitara"
)

strip_html <- function(x) {
  if (is.null(x) || is.na(x)) return(NA_character_)
  x <- gsub("<[^>]+>", "", x)
  x <- gsub("&amp;", "&", x, fixed = TRUE)
  x <- gsub("&quot;", "\"", x, fixed = TRUE)
  trimws(gsub("\\s+", " ", x))
}

# Models whose article's lead image shows a different car (the Allion shares the
# Premio's article; the Fielder's shows a Corolla saloon): search Commons by name.
SEARCH_INSTEAD <- c(Allion = "Toyota Allion", Fielder = "Toyota Corolla Fielder", Funcargo = "Toyota Funcargo")

# The first photo on Commons whose name matches, or NULL.
commons_search <- function(query, max_age_days = 30) {
  url <- paste0(
    "https://commons.wikimedia.org/w/api.php?action=query&list=search&srnamespace=6&srlimit=10&format=json&srsearch=",
    utils::URLencode(paste0('intitle:"', query, '" filetype:bitmap'), reserved = TRUE)
  )
  js <- ph_get_json(url, "images", sprintf("search-%s.json", digest::digest(query, algo = "xxhash32")), max_age_days = max_age_days)
  if (is.null(js) || !length(js$query$search)) return(NULL)
  sub("^File:", "", js$query$search[[1]]$title)
}

# The file name of an article's lead image, or NULL.
lead_image <- function(article, max_age_days = 30) {
  url <- paste0(
    "https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&piprop=name&redirects=1&format=json&titles=",
    utils::URLencode(article, reserved = TRUE)
  )
  js <- ph_get_json(url, "images", sprintf("lead-%s.json", digest::digest(article, algo = "xxhash32")), max_age_days = max_age_days)
  if (is.null(js)) return(NULL)
  for (p in js$query$pages) if (!is.null(p$pageimage)) return(p$pageimage)
  NULL
}

# A Commons file's 800 px copy, its page, author and licence.
commons_info <- function(file, max_age_days = 30) {
  title <- paste0("File:", file)
  url <- paste0(
    "https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=800&format=json&titles=",
    utils::URLencode(title, reserved = TRUE)
  )
  js <- ph_get_json(url, "images", sprintf("info-%s.json", digest::digest(file, algo = "xxhash32")), max_age_days = max_age_days)
  if (is.null(js)) return(NULL)
  for (p in js$query$pages) {
    ii <- p$imageinfo
    if (is.null(ii) || !length(ii)) next
    ii <- ii[[1]]
    meta <- ii$extmetadata
    return(list(
      file = title,
      image_url = ii$thumburl %||% ii$url,
      width = ii$thumbwidth %||% ii$width,
      height = ii$thumbheight %||% ii$height,
      page_url = ii$descriptionurl,
      author = strip_html(meta$Artist$value %||% NA_character_),
      license = meta$LicenseShortName$value %||% NA_character_,
      license_url = meta$LicenseUrl$value %||% NA_character_
    ))
  }
  NULL
}

fetch_car_images <- function(models = IMAGE_MODELS, max_age_days = 30) {
  rows <- list()
  for (i in seq_len(nrow(models))) {
    m <- models[i, ]
    search <- SEARCH_INSTEAD[m$model]
    file <- if (!is.na(search)) commons_search(search, max_age_days) else lead_image(m$article, max_age_days)
    if (is.null(file)) {
      message("  no image: ", m$article)
      next
    }
    info <- commons_info(file, max_age_days)
    if (is.null(info) || is.null(info$image_url)) next
    rows[[length(rows) + 1]] <- tibble::tibble(
      make = m$make,
      model = m$model,
      file = info$file,
      image_url = info$image_url,
      width = as.integer(info$width %||% NA),
      height = as.integer(info$height %||% NA),
      page_url = info$page_url,
      author = info$author,
      license = info$license,
      license_url = info$license_url,
      article_url = paste0("https://en.wikipedia.org/wiki/", gsub(" ", "_", m$article)),
      fetched_at = Sys.time()
    )
  }
  dplyr::bind_rows(rows)
}
