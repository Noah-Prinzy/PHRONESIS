# Car-model facts from Wikidata SPARQL, and knowledge text from Wikipedia.
# Wikipedia/Wikidata content is CC BY-SA 4.0 — provenance travels with every
# row (source_url + license) so attribution survives into Postgres and any
# training sets built from it.

# Manufacturers that dominate the Ugandan used-import market.
MANUFACTURERS <- c(
  Toyota = "Q53268", Nissan = "Q20165", Subaru = "Q172741",
  Mitsubishi = "Q35896", Honda = "Q19509", Mazda = "Q35918",
  Suzuki = "Q181354", `Mercedes-Benz` = "Q36008", Isuzu = "Q35897",
  Volkswagen = "Q246", BMW = "Q26678", Ford = "Q44294", Kia = "Q25310",
  Hyundai = "Q55937"
)

# Structured model facts: what it is, when it was made, where it was built.
fetch_wikidata_models <- function(manufacturers = MANUFACTURERS, max_age_days = 7) {
  qids <- paste0("wd:", unname(manufacturers))
  query <- sprintf('
    SELECT ?car ?carLabel ?carDescription ?manufacturerLabel
           ?classLabel ?start ?end ?inception ?assemblyLabel ?bodyLabel
    WHERE {
      VALUES ?manufacturer { %s }
      ?car wdt:P31/wdt:P279* wd:Q3231690 ;  # car model (or subclass)
           wdt:P176 ?manufacturer .
      OPTIONAL { ?car wdt:P571 ?inception }
      OPTIONAL { ?car wdt:P580 ?start }
      OPTIONAL { ?car wdt:P582 ?end }
      OPTIONAL { ?car wdt:P31 ?class . ?class rdfs:label ?classLabel FILTER(LANG(?classLabel) = "en") }
      OPTIONAL { ?car wdt:P279 ?body . ?body rdfs:label ?bodyLabel FILTER(LANG(?bodyLabel) = "en") }
      OPTIONAL { ?car wdt:P1071 ?assembly . ?assembly rdfs:label ?assemblyLabel FILTER(LANG(?assemblyLabel) = "en") }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    } LIMIT 4000', paste(qids, collapse = " "))
  res <- sparql(query, "car-models.json", max_age_days = max_age_days)
  if (is.null(res)) return(NULL)
  rows <- lapply(res$results$bindings, sparql_row)
  dplyr::bind_rows(lapply(rows, function(r) dplyr::as_tibble(as.list(r))))
}

# Plain-text article extracts from the English Wikipedia. The extracts API
# only returns full article text for a single title per request, so this is
# one call per title — cached, so the cost is paid once per refresh window.
wiki_extract <- function(titles, max_age_days = 7) {
  out <- list()
  for (i in seq_along(titles)) {
    title <- titles[[i]]
    url <- paste0(
      "https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=",
      utils::URLencode(title, reserved = TRUE)
    )
    name <- sprintf("extract-%s.json", digest::digest(title, algo = "xxhash32"))
    js <- ph_get_json(url, "wikipedia", name, max_age_days = max_age_days)
    if (is.null(js)) next
    pages <- js$query$pages
    for (p in pages) {
      out[[length(out) + 1]] <- tibble::tibble(
        title = p$title %||% NA_character_,
        wiki_page_id = as.character(p$pageid %||% NA),
        text = p$extract %||% NA_character_,
        source_url = if (is.null(p$title)) NA_character_ else
          paste0("https://en.wikipedia.org/wiki/", gsub(" ", "_", p$title))
      )
    }
  }
  dplyr::bind_rows(out) |> dplyr::distinct(.data$title, .keep_all = TRUE)
}

# The parts drivers actually deal with: what wears, fails and gets replaced in
# a Kampala garage. (The Wikipedia auto-parts category was mostly curiosities:
# rumble seats, hubcap spinners, a patent case; and it had no brake pads.)
EVERYDAY_PARTS <- c(
  # brakes
  "Brake pad", "Disc brake", "Drum brake", "Brake fluid", "Anti-lock braking system",
  # engine and ignition
  "Spark plug", "Ignition coil", "Timing belt (camshaft)", "Serpentine belt", "Head gasket",
  "Cylinder head", "Engine knocking", "Motor oil", "Oil filter", "Air filter",
  # fuel and air
  "Fuel pump", "Fuel injection", "Mass flow sensor", "Oxygen sensor", "Throttle",
  # cooling
  "Radiator (engine cooling)", "Water pump", "Antifreeze", "Thermostat",
  # electrics
  "Alternator (automotive)", "Starter (engine)", "Automotive battery", "Engine control unit",
  "On-board diagnostics", "Check engine light", "Headlamp",
  # drivetrain
  "Clutch", "Manual transmission", "Automatic transmission", "Continuously variable transmission",
  "Constant-velocity joint", "Drive shaft", "Differential (mechanical device)",
  # suspension and steering
  "Shock absorber", "MacPherson strut", "Ball joint", "Tie rod", "Bushing (isolator)",
  "Anti-roll bar", "Power steering", "Wheel alignment",
  # wheels, exhaust, comfort
  "Tire", "Catalytic converter", "Muffler", "Exhaust manifold",
  "Automobile air conditioning", "Windscreen wiper",
  # added for the gaps the retrieval eval showed (turbo, brake booster, idle, fuel use, bounce)
  "Turbocharger", "Intercooler", "Supercharger", "Vacuum servo", "Master cylinder",
  "Brake bleeding", "Brake fade", "Crankshaft position sensor", "Idle air control actuator",
  "Crankcase ventilation system", "Flywheel", "Torque converter", "Automatic transmission fluid",
  "Aquaplaning", "Jump start (vehicle)", "Fuel tank", "Vapor lock", "Backfire",
  "Oil pump (internal combustion engine)", "Inlet manifold", "Exhaust system",
  "Exhaust gas recirculation", "Variable valve timing", "Glow plug", "Diesel particulate filter",
  "Common rail", "Diesel engine", "Coil spring", "Leaf spring", "Car suspension",
  "Tire-pressure monitoring system", "Run-flat tire", "Hybrid Synergy Drive"
)

fetch_wiki_parts <- function(parts = EVERYDAY_PARTS, max_age_days = 14) {
  wiki_extract(parts, max_age_days = max_age_days) |>
    dplyr::mutate(kind = "part", license = "CC BY-SA 4.0 (Wikipedia)")
}

# How cars are made: a curated list of manufacturing articles.
MANUFACTURING_ARTICLES <- c(
  "Automotive industry", "Car factory", "Assembly line",
  "Automotive stamping", "Automotive welding", "Body-in-white",
  "Automotive paint", "Powertrain", "Chassis", "Automobile layout",
  "Engine manufacturing", "Transmission (mechanics)", "Automotive battery",
  "Lean manufacturing", "Toyota Production System", "Just-in-time manufacturing",
  "Automotive design", "Automotive engineering", "Vehicle inspection",
  "New car assessment program"
)

fetch_wiki_manufacturing <- function(max_age_days = 14) {
  wiki_extract(MANUFACTURING_ARTICLES, max_age_days = max_age_days) |>
    dplyr::mutate(kind = "manufacturing", license = "CC BY-SA 4.0 (Wikipedia)")
}

# Model articles (engine options, generations, assembly plants) for the cars
# Ugandan drivers actually own — matched to the Jiji query list.
fetch_wiki_models <- function(max_age_days = 7) {
  titles <- c(
    "Toyota Premio", "Toyota Allion", "Toyota Harrier", "Toyota Noah",
    "Toyota Wish", "Toyota Corolla", "Toyota Corolla Fielder", "Toyota RAV4",
    "Toyota Vitz", "Toyota Ist", "Toyota Funcargo", "Toyota Probox",
    "Toyota HiAce", "Toyota Land Cruiser", "Toyota Mark X", "Toyota Ipsum",
    "Toyota Alphard", "Toyota Caldina", "Toyota Crown", "Toyota Prado"
  )
  wiki_extract(titles, max_age_days = max_age_days) |>
    dplyr::mutate(kind = "model", license = "CC BY-SA 4.0 (Wikipedia)")
}
