# Specs for each generation of a model, from the {{Infobox automobile}} boxes
# in its English Wikipedia article (CC BY-SA 4.0). Most articles carry one box
# per generation: production years, engines, gearboxes, layout, size, weight.
# Fuel consumption and top speed are not in them.

# Where a model's generations live when it isn't simply "<make> <model>": the
# Fielder and Axio are Corollas, early Harriers were sold as the Lexus RX, and
# some models keep each generation in its own article. "Article#CODES" keeps
# only the boxes whose model code matches (a regex).
SPEC_ARTICLES <- list(
  "Toyota|Fielder"      = c("Toyota Corolla (E120)", "Toyota Corolla (E140)", "Toyota Corolla (E160)"),
  "Toyota|Axio"         = c("Toyota Corolla (E140)", "Toyota Corolla (E160)"),
  "Toyota|RunX"         = c("Toyota Corolla (E120)"),
  "Toyota|Corolla"      = c("Toyota Corolla (E110)", "Toyota Corolla (E120)", "Toyota Corolla (E140)", "Toyota Corolla (E170)", "Toyota Corolla (E210)"),
  "Toyota|Spacio"       = c("Toyota Corolla Spacio"),
  "Toyota|Harrier"      = c("Lexus RX#XU10|XU30", "Toyota Harrier"),
  "Toyota|Land Cruiser" = c("Toyota Land Cruiser (J100)", "Toyota Land Cruiser (J200)", "Toyota Land Cruiser (J300)"),
  "Toyota|Mark X"       = c("Toyota Mark X"),
  "Toyota|Camry"        = c("Toyota Camry (XV40)", "Toyota Camry (XV50)", "Toyota Camry (XV70)"),
  "Toyota|Hiace"        = c("Toyota HiAce"),
  "Toyota|Hilux"        = c("Toyota Hilux"),
  "Mercedes-Benz|C-Class" = c("Mercedes-Benz C-Class (W203)", "Mercedes-Benz C-Class (W204)", "Mercedes-Benz C-Class (W205)"),
  "Mercedes-Benz|E-Class" = c("Mercedes-Benz E-Class (W211)", "Mercedes-Benz E-Class (W212)", "Mercedes-Benz E-Class (W213)"),
  "Mercedes-Benz|M-Class" = c("Mercedes-Benz M-Class"),
  "BMW|3 Series"        = c("BMW 3 Series (E90)", "BMW 3 Series (F30)"),
  "BMW|X5"              = c("BMW X5 (E70)", "BMW X5 (F15)"),
  "Land Rover|Range Rover" = c("Range Rover (L322)", "Range Rover (L405)"),
  "Land Rover|Range Rover Sport" = c("Range Rover Sport"),
  "Land Rover|Range Rover Evoque" = c("Range Rover Evoque"),
  "Land Rover|Discovery" = c("Land Rover Discovery"),
  "Toyota|IST"          = c("Toyota Ist"),
  "Subaru|Legacy"       = c("Subaru Legacy (fourth generation)", "Subaru Legacy (fifth generation)", "Subaru Legacy (sixth generation)"),
  "BMW|X1"              = c("BMW X1 (E84)", "BMW X1 (F48)"),
  "Honda|Odyssey"       = c("Honda Odyssey (international)"),
  "Volkswagen|Golf"     = c("Volkswagen Golf Mk5", "Volkswagen Golf Mk6", "Volkswagen Golf Mk7"),
  "Volkswagen|Passat"   = c("Volkswagen Passat (B6)", "Volkswagen Passat (B7)", "Volkswagen Passat (B8)"),
  "Volkswagen|Polo"     = c("Volkswagen Polo Mk4", "Volkswagen Polo Mk5"),
  "Ford|Ranger"         = c("Ford Ranger (T6)")
)

spec_articles <- function(make, model) {
  SPEC_ARTICLES[[paste(make, model, sep = "|")]] %||% paste(make, model)
}

wikitext <- function(title, max_age_days = 14) {
  url <- paste0(
    "https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&redirects=1&format=json&formatversion=2&page=",
    utils::URLencode(title, reserved = TRUE)
  )
  name <- sprintf("wikitext-%s.json", digest::digest(title, algo = "xxhash32"))
  res <- ph_get_json(url, "wiki", name, max_age_days = max_age_days)
  if (is.null(res$parse)) return(NULL)
  list(title = res$parse$title, text = res$parse$wikitext)
}

# Every {{Infobox automobile ...}} in an article, braces balanced.
infoboxes <- function(text) {
  starts <- gregexpr("\\{\\{\\s*Infobox automobile", text, ignore.case = TRUE)[[1]]
  if (starts[1] < 0) return(character(0))
  chars <- strsplit(text, "", fixed = TRUE)[[1]]
  vapply(starts, function(s) {
    depth <- 0
    i <- s
    n <- length(chars)
    while (i < n) {
      pair <- paste0(chars[i], chars[i + 1])
      if (pair == "{{") { depth <- depth + 1; i <- i + 2; next }
      if (pair == "}}") { depth <- depth - 1; i <- i + 2; if (depth == 0) break; next }
      i <- i + 1
    }
    paste(chars[s:(i - 1)], collapse = "")
  }, character(1))
}

# One box -> named list of its raw fields ("| engine = ...", values may span lines).
box_fields <- function(box) {
  body <- sub("^\\{\\{[^|\n]*", "", box)
  body <- sub("\\}\\}$", "", body)
  parts <- strsplit(body, "\n\\s*\\|\\s*(?=[a-z_0-9]+\\s*=)", perl = TRUE)[[1]]
  parts <- parts[grepl("^\\s*\\|?\\s*[a-z_0-9]+\\s*=", parts, perl = TRUE)]
  keys <- trimws(sub("^\\s*\\|?\\s*([a-z_0-9]+)\\s*=.*$", "\\1", parts, perl = TRUE))
  vals <- sub("^\\s*\\|?\\s*[a-z_0-9]+\\s*=", "", parts, perl = TRUE)
  stats::setNames(as.list(vals), keys)
}

# {{convert|1140|–|1280|kg|lb}} -> "1140–1280 kg"; {{convert|2700|mm|in}} -> "2700 mm".
convert_text <- function(args) {
  args <- trimws(args[!grepl("=", args)])
  if (!length(args)) return("")
  if (length(args) >= 3 && args[2] %in% c("-", "–", "to", "and", "x", "×")) {
    return(sprintf("%s–%s %s", args[1], args[3], if (length(args) >= 4) args[4] else ""))
  }
  sprintf("%s %s", args[1], if (length(args) >= 2) args[2] else "")
}

# One innermost template (no nested braces) -> plain text.
template_text <- function(inner) {
  args <- strsplit(inner, "|", fixed = TRUE)[[1]]
  name <- tolower(trimws(args[1]))
  args <- args[-1]
  if (name %in% c("convert", "cvt")) return(convert_text(args))
  if (name %in% c("ubl", "unbulleted list", "plainlist", "plain list", "flatlist", "hlist", "bulleted list", "ubil")) {
    items <- unlist(strsplit(args[!grepl("^\\s*[a-z_]+\\s*=", args)], "\n\\s*\\*", perl = TRUE))
    items <- trimws(sub("^\\s*\\*", "", items))
    return(paste(items[nzchar(items)], collapse = "; "))
  }
  if (name == "lang") return(if (length(args) >= 2) args[2] else "")
  if (name %in% c("nowrap", "nobr", "small", "abbr", "nobold")) return(if (length(args)) args[1] else "")
  if (name %in% c("circa", "c.")) return(paste("c.", args[1]))
  ""  # citations, footnotes, flags and anything else: not part of the spec
}

# Wiki markup -> readable text.
clean_wiki <- function(x) {
  if (is.null(x) || is.na(x)) return(NA_character_)
  x <- gsub("<!--.*?-->", "", x, perl = TRUE)
  x <- gsub("<ref[^>]*/>", "", x, perl = TRUE)
  x <- gsub("<ref[^>]*>.*?</ref>", "", x, perl = TRUE)
  x <- gsub("\\[\\[(?:[^\\]|]*\\|)?([^\\]|]*)\\]\\]", "\\1", x, perl = TRUE)  # [[a|b]] -> b
  # Templates, innermost first.
  repeat {
    m <- regexpr("\\{\\{([^{}]*)\\}\\}", x, perl = TRUE)
    if (m < 0) break
    inner <- substr(x, m + 2, m + attr(m, "match.length") - 3)
    x <- paste0(substr(x, 1, m - 1), template_text(inner), substr(x, m + attr(m, "match.length"), nchar(x)))
  }
  x <- gsub("<br\\s*/?>", "; ", x, perl = TRUE)
  x <- gsub("<[^>]+>", "", x, perl = TRUE)
  x <- gsub("'{2,}", "", x, perl = TRUE)
  x <- gsub("&nbsp;", " ", x, fixed = TRUE)
  x <- gsub("\n\\s*\\*\\s*", "; ", x, perl = TRUE)
  x <- gsub("\\s+", " ", x, perl = TRUE)
  x <- gsub("(;\\s*)+", "; ", x, perl = TRUE)
  x <- gsub(":\\s*;\\s*", ": ", x, perl = TRUE)  # "Petrol:; 1.5 L" -> "Petrol: 1.5 L"
  x <- trimws(gsub("^[;, ]+|[;, ]+$", "", x, perl = TRUE))
  if (nzchar(x)) x else NA_character_
}

production_years <- function(production) {
  if (is.na(production)) return(c(NA_integer_, NA_integer_))
  years <- as.integer(regmatches(production, gregexpr("\\b(19|20)[0-9]{2}\\b", production))[[1]])
  if (!length(years)) return(c(NA_integer_, NA_integer_))
  to <- if (grepl("present", production, ignore.case = TRUE)) NA_integer_ else max(years)
  c(min(years), to)
}

# A box's picture ("2010 Toyota Premio.jpg", or "[[File:x.jpg|..]]") -> its Commons
# details (800 px copy, author, licence), or NULL.
generation_image <- function(image) {
  if (is.null(image) || is.na(image) || grepl("{{", image, fixed = TRUE)) return(NULL)
  file <- sub("^\\s*\\[*\\s*(File|Image):", "", image, ignore.case = TRUE)
  file <- trimws(sub("[|\\]<].*$", "", file))
  file <- sub("\\s*<!--.*$", "", file)
  if (!grepl("\\.(jpe?g|png|webp)$", file, ignore.case = TRUE)) return(NULL)
  commons_info(file)
}

# One model -> a row per generation box that has specs.
model_generations <- function(make, model) {
  rows <- list()
  for (spec in spec_articles(make, model)) {
    title <- sub("#.*$", "", spec)
    codes <- if (grepl("#", spec, fixed = TRUE)) sub("^[^#]*#", "", spec) else NULL
    page <- wikitext(title)
    if (is.null(page)) next
    for (box in infoboxes(page$text)) {
      raw <- box_fields(box)
      f <- lapply(raw, clean_wiki)
      if (is.null(f$engine) || is.na(f$engine)) next  # the article's overview box, not a generation
      if (!is.null(codes) && !grepl(codes, f$model_code %||% "")) next
      years <- production_years(f$production %||% NA_character_)
      pic <- generation_image(raw$image)
      rows[[length(rows) + 1]] <- tibble::tibble(
        make = make, model = model,
        generation = f$name %||% page$title,
        model_code = f$model_code %||% NA_character_,
        year_from = years[1], year_to = years[2],
        engine = f$engine, transmission = f$transmission %||% NA_character_,
        layout = f$layout %||% NA_character_,
        wheelbase = f$wheelbase %||% NA_character_, length = f$length %||% NA_character_,
        width = f$width %||% NA_character_, height = f$height %||% NA_character_,
        weight = f$weight %||% NA_character_,
        article = page$title,
        source_url = paste0("https://en.wikipedia.org/wiki/", gsub(" ", "_", page$title)),
        license = "CC BY-SA 4.0",
        image_file = pic$file %||% NA_character_,
        image_url = pic$image_url %||% NA_character_,
        image_width = as.integer(pic$width %||% NA),
        image_height = as.integer(pic$height %||% NA),
        image_page = pic$page_url %||% NA_character_,
        image_author = pic$author %||% NA_character_,
        image_license = pic$license %||% NA_character_,
        fetched_at = Sys.time()
      )
    }
  }
  dplyr::bind_rows(rows)
}

fetch_generations <- function(models = dplyr::distinct(JIJI_MODELS, make, model)) {
  out <- lapply(seq_len(nrow(models)), function(i) {
    g <- model_generations(models$make[[i]], models$model[[i]])
    message(sprintf("%s %s: %d generation(s)", models$make[[i]], models$model[[i]], nrow(g)))
    g
  })
  dplyr::bind_rows(out) |>
    # Two boxes can share a name ("Second generation" in two articles): keep them apart.
    dplyr::group_by(make, model, generation) |>
    dplyr::mutate(generation = if (dplyr::n() > 1) paste0(generation, " (", article, ")") else generation) |>
    dplyr::ungroup() |>
    dplyr::distinct(make, model, generation, .keep_all = TRUE)
}
