# Jiji.ug listings. The search pages are server-rendered behind Cloudflare,
# so plain rvest on HTML with browser headers works — no headless browser.

# The models Ugandan drivers actually buy, per docs/PLAN.md.
JIIJI_QUERIES <- c(
  "toyota premio", "toyota allion", "toyota harrier", "toyota noah",
  "toyota wish", "toyota corolla", "toyota fielder", "toyota rav4",
  "toyota vitz", "toyota ist", "toyota funcargo", "toyota probox",
  "toyota hiace", "toyota land cruiser", "toyota mark x", "toyota ipsum"
)

jiji_url <- function(query, page) {
  sprintf("https://jiji.ug/cars?query=%s&page=%d", gsub(" ", "+", query), page)
}

# One search page -> tidy tibble of listing cards. 24 ads per page; an empty
# page signals the end of results.
parse_jiji_page <- function(html, query) {
  if (is.null(html)) return(NULL)
  page <- rvest::read_html(html)
  cards <- page |> rvest::html_elements("a.qa-advert-list-item")
  if (length(cards) == 0) return(NULL)
  hrefs <- cards |> rvest::html_attr("href")
  attrs_text <- vapply(
    cards,
    function(x) {
      parts <- x |>
        rvest::html_elements(".b-list-advert-base__item-attr") |>
        rvest::html_text2() |> trimws()
      paste(parts, collapse = "; ")
    },
    character(1)
  )
  tibble::tibble(
    listing_id  = sub(".*-([A-Za-z0-9_-]+)\\.html.*", "\\1", hrefs),
    url         = paste0("https://jiji.ug", sub("\\?.*$", "", hrefs)),
    price_text  = cards |> rvest::html_element(".qa-advert-price") |> rvest::html_text2(),
    title       = cards |> rvest::html_element(".qa-advert-title") |> rvest::html_text2(),
    description = cards |> rvest::html_element(".b-list-advert-base__description-text") |> rvest::html_text2(),
    attrs       = attrs_text,
    region      = cards |> rvest::html_element(".b-list-advert__region__text") |> rvest::html_text2(),
    query       = query
  )
}

parse_price_ugx <- function(x) {
  as.numeric(gsub("[^0-9]", "", x))
}

clean_jiji <- function(df) {
  df |>
    dplyr::mutate(
      price_ugx = parse_price_ugx(.data$price_text),
      year = suppressWarnings(as.integer(sub(".*\\b(19|20)([0-9]{2})\\b.*", "\\1\\2", .data$title))),
      fetched_at = Sys.time()
    ) |>
    dplyr::select(-"price_text") |>
    dplyr::distinct(listing_id, .keep_all = TRUE)
}

fetch_jiji <- function(queries = JIIJI_QUERIES, pages = 5) {
  out <- list()
  for (q in queries) {
    slug <- gsub(" ", "-", q)
    pages_done <- 0
    for (p in seq_len(pages)) {
      name <- sprintf("%s-p%d.html", slug, p)
      html <- ph_get(jiji_url(q, p), "jiji", name, max_age_days = 1)
      df <- parse_jiji_page(html, q)
      if (is.null(df) || nrow(df) == 0) break
      out[[length(out) + 1]] <- df
      pages_done <- pages_done + 1
    }
    message(sprintf("%s: %d page(s)", q, pages_done))
  }
  dplyr::bind_rows(out) |> clean_jiji()
}
