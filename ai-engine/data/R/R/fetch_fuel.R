# Official fuel consumption, from Japan's transport ministry (MLIT): every March
# it publishes the certified figure (km/L) of every car on sale in Japan, which
# is where most of Uganda's cars come from. Each list gives the model, chassis
# code, engine, gearbox, drive and figure; imported cars (Mercedes, BMW, VW,
# Land Rover) have lists of their own. Government open data (PDL 1.0 / CC BY).
#
# The figures are from lab tests (10·15 until ~2011, JC08, then WLTC from 2018),
# so real driving, above all in Kampala traffic, uses more fuel than they say.

# The yearly editions that publish spreadsheets (earlier ones are PDF only).
MLIT_EDITIONS <- c(
  "2013" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000010.html",
  "2014" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000019.html",
  "2015" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000024.html",
  "2016" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000027.html",
  "2017" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000031.html",
  "2018" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000035.html",
  "2019" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000039.html",
  "2020" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000044.html",
  "2021" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000050.html",
  "2022" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000051.html",
  "2023" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000055.html",
  "2024" = "https://www.mlit.go.jp/jidosha/jidosha_fr10_000056.html",
  "2025" = "https://www.mlit.go.jp/jidosha/jidosha_tk10_000048.html",
  "2026" = "https://www.mlit.go.jp/jidosha/jidosha_tk10_000050.html"
)

# How each maker and model is written in the lists (after NFKC, upper case, no
# spaces). Checked against the model names in the 2013, 2016 and 2026 editions.
MLIT_MAKERS <- c(
  Toyota = "TOYOTA|トヨタ", Lexus = "LEXUS|レクサス|トヨタ", Nissan = "NISSAN|日産",
  Subaru = "SUBARU|スバル|富士重", Mitsubishi = "MITSUBISHI|三菱", Mazda = "MAZDA|マツダ",
  Honda = "HONDA|本田|ホンダ", Suzuki = "SUZUKI|スズキ", `Mercedes-Benz` = "MERCEDES|BENZ|ベンツ|メルセデス",
  BMW = "BMW", Volkswagen = "VOLKSWAGEN|フォルクスワーゲン", `Land Rover` = "LANDROVER|ランドローバー",
  Ford = "FORD|フォード"
)

MLIT_NAMES <- tibble::tribble(
  ~make,           ~model,               ~pattern,
  "Toyota",        "Premio",             "^プレミオ",
  "Toyota",        "Allion",             "^アリオン",
  "Toyota",        "Harrier",            "^ハリアー",
  "Toyota",        "Noah",               "^ノア",
  "Toyota",        "Wish",               "^ウィッシュ",
  "Toyota",        "Corolla",            "^カローラ$|^カローラハイブリッド$",
  "Toyota",        "Fielder",            "^カローラフィールダー",
  "Toyota",        "Axio",               "^カローラアクシオ",
  "Toyota",        "Spacio",             "^カローラスパシオ",
  "Toyota",        "RunX",               "^カローラランクス",
  "Toyota",        "RAV4",               "^RAV4",
  "Toyota",        "Vitz",               "^ヴィッツ",
  "Toyota",        "IST",                "^イスト|^IST$",
  "Toyota",        "Probox",             "^プロボックス",
  "Toyota",        "Succeed",            "^サクシード",
  "Toyota",        "Land Cruiser",       "^ランドクルーザー$|^ランドクルーザー(AX|GX|ZX|VX)",
  "Toyota",        "Land Cruiser Prado", "^ランドクルーザープラド",
  "Toyota",        "Mark X",             "^マークX",
  "Toyota",        "Ipsum",              "^イプサム",
  "Toyota",        "Voxy",               "^ヴォクシー",
  "Toyota",        "Passo",              "^パッソ",
  "Toyota",        "Raum",               "^ラウム",
  "Toyota",        "Sienta",             "^シエンタ",
  "Toyota",        "Vanguard",           "^ヴァンガード",
  "Toyota",        "Hilux",              "^ハイラックス",
  "Toyota",        "Crown",              "^クラウン(?!コンフォート|セダン.*LPG)",
  "Toyota",        "Camry",              "^カムリ",
  "Toyota",        "Belta",              "^ベルタ",
  "Toyota",        "Rush",               "^ラッシュ",
  "Toyota",        "Caldina",            "^カルディナ",
  "Toyota",        "Estima",             "^エスティマ",
  "Toyota",        "Alphard",            "^アルファード",
  "Toyota",        "Kluger",             "^クルーガー",
  "Toyota",        "Avensis",            "^アベンシス",
  "Toyota",        "Platz",              "^プラッツ",
  "Toyota",        "Porte",              "^ポルテ",
  "Toyota",        "Ractis",             "^ラクティス",
  "Toyota",        "TownAce",            "^タウンエース",
  "Toyota",        "Hiace",              "^ハイエース",
  "Nissan",        "X-Trail",            "^エクストレイル",
  "Nissan",        "Note",               "^ノート",
  "Nissan",        "Tiida",              "^ティーダ",
  "Nissan",        "March",              "^マーチ",
  "Nissan",        "Dualis",             "^デュアリス",
  "Nissan",        "Serena",             "^セレナ",
  "Nissan",        "Murano",             "^ムラーノ",
  "Nissan",        "Wingroad",           "^ウイングロード|^ウィングロード",
  "Nissan",        "Juke",               "^ジューク",
  "Subaru",        "Forester",           "^フォレスター",
  "Subaru",        "Impreza",            "^インプレッサ(?!XV)",
  "Subaru",        "Legacy",             "^レガシィ(?!アウトバック)",
  "Subaru",        "Outback",            "アウトバック",
  "Subaru",        "XV",                 "^(SUBARU)?XV|^インプレッサXV",
  "Subaru",        "Exiga",              "^エクシーガ",
  "Mitsubishi",    "Pajero",             "^パジェロ$|^パジェロ(ロング|ショート)",
  "Mitsubishi",    "Outlander",          "^アウトランダー",
  "Mitsubishi",    "RVR",                "^RVR",
  "Mitsubishi",    "Colt",               "^コルト",
  "Mazda",         "Demio",              "^デミオ",
  "Mazda",         "Axela",              "^アクセラ",
  "Mazda",         "Atenza",             "^アテンザ",
  "Mazda",         "CX-5",               "^CX-5",
  "Honda",         "Fit",                "^フィット(?!シャトル)",
  "Honda",         "CR-V",               "^CR-V",
  "Honda",         "Odyssey",            "^オデッセイ",
  "Honda",         "Vezel",              "^ヴェゼル|^VEZEL",
  "Suzuki",        "Escudo",             "^エスクード",
  "Suzuki",        "Swift",              "^スイフト",
  "Lexus",         "RX",                 "^RX\\d",
  "Lexus",         "GX",                 "^GX\\d",
  "Lexus",         "LX",                 "^LX\\d",
  "Mercedes-Benz", "C-Class",            "^C\\d{2,3}",
  "Mercedes-Benz", "E-Class",            "^E\\d{3}",
  "Mercedes-Benz", "M-Class",            "^ML\\d{3}|^GLE\\d{3}",
  "Mercedes-Benz", "S-Class",            "^S\\d{3}",
  "Mercedes-Benz", "A-Class",            "^A\\d{3}",
  "Mercedes-Benz", "G-Class",            "^G\\d{3}",
  "BMW",           "3 Series",           "^(BMW)?3\\d{2}[IDE]",
  "BMW",           "X5",                 "^(BMW)?X5",
  "BMW",           "X3",                 "^(BMW)?X3",
  "BMW",           "X1",                 "^(BMW)?X1",
  "Volkswagen",    "Golf",               "^GOLF(?!TOURAN)|^ゴルフ(?!トゥーラン)",
  "Volkswagen",    "Passat",             "^PASSAT|^パサート",
  "Volkswagen",    "Touareg",            "^TOUAREG|^トゥアレグ",
  "Volkswagen",    "Tiguan",             "^TIGUAN|^ティグアン",
  "Volkswagen",    "Polo",               "^(CROSS)?POLO|^ポロ",
  "Land Rover",    "Range Rover",        "^レンジローバー(?!スポーツ|EVOQUE|イヴォーク|ヴェラール|VELAR)",
  "Land Rover",    "Range Rover Sport",  "^レンジローバースポーツ",
  "Land Rover",    "Range Rover Evoque", "EVOQUE|イヴォーク",
  "Land Rover",    "Discovery",          "^ディスカバリー(?!スポーツ)",
  "Land Rover",    "Freelander",         "^フリーランダー",
  "Land Rover",    "Defender",           "^ディフェンダー",
  "Ford",          "Explorer",           "EXPLORER|エクスプローラー",
  "Ford",          "Escape",             "ESCAPE|エスケープ"
)

norm_jp <- function(x) {
  x <- stringi::stri_trans_nfkc(ifelse(is.na(x), "", x))
  toupper(gsub("[[:space:]　]+", "", x))
}

# The spreadsheets an edition page links to: petrol, diesel, commercial and
# imported cars (not kei cars or LPG taxis), with their test.
edition_sheets <- function(page_url, edition) {
  html <- ph_get(page_url, "mlit", sprintf("edition-%s.html", edition), max_age_days = 90, quiet = TRUE)
  if (is.null(html)) return(NULL)
  m <- regmatches(html, gregexpr('href="([^"]+\\.xlsx?)"[^>]*>(<[^>]+>)*([^<]*)', html))[[1]]
  if (!length(m)) return(NULL)
  href <- sub('^href="([^"]+)".*$', "\\1", m)
  label <- norm_jp(sub("^.*>", "", m))
  keep <- !grepl("軽", label) & !grepl("LPG", href, ignore.case = TRUE) & grepl("普通|小型|輸入", label)
  tibble::tibble(
    edition = as.integer(edition),
    url = ifelse(grepl("^http", href), href, paste0("https://www.mlit.go.jp", href)),
    test = dplyr::case_when(grepl("WLTC", label) ~ "WLTC", grepl("JC08", label) ~ "JC08", grepl("10・15|1015", label) ~ "10-15", TRUE ~ NA_character_)
  )[keep, ] |>
    dplyr::filter(!is.na(test)) |>
    dplyr::distinct(url, .keep_all = TRUE)
}

# Engine size in litres (a few lists give cc: 1494 -> 1.5).
litres <- function(x) {
  d <- suppressWarnings(as.numeric(x))
  round(ifelse(!is.na(d) & d > 20, d / 1000, d), 1)
}

# One sheet -> its cars. Columns are found by their headings, which shift a
# little between editions.
parse_mlit_sheet <- function(path, sheet) {
  x <- suppressMessages(try(readxl::read_excel(path, sheet = sheet, col_names = FALSE, .name_repair = "minimal", col_types = "text"), silent = TRUE))
  if (inherits(x, "try-error") || nrow(x) < 8) return(NULL)
  m <- as.matrix(x)
  m[is.na(m)] <- ""
  head_rows <- 1:min(7, nrow(m))
  heads <- vapply(seq_len(ncol(m)), function(j) norm_jp(paste(m[head_rows, j], collapse = "")), character(1))
  col_of <- function(pattern, after = 0) {
    hit <- which(grepl(pattern, heads) & seq_along(heads) > after)
    if (length(hit)) hit[1] else NA_integer_
  }
  fuel_col <- col_of("燃費値")
  type_col <- col_of("^型式$|^型式")
  engine_head <- col_of("原動機")
  if (is.na(fuel_col) || is.na(type_col) || is.na(engine_head)) return(NULL)
  engine_col <- col_of("型式", after = type_col)
  if (is.na(engine_col) || engine_col >= fuel_col) engine_col <- engine_head
  disp_col <- col_of("総排")
  gear_col <- col_of("変速")
  drive_col <- col_of("駆動")
  title <- norm_jp(paste(m[1:2, 1], collapse = ""))

  first <- which(suppressWarnings(!is.na(as.numeric(m[, fuel_col]))) & nzchar(m[, type_col]))
  if (!length(first)) return(NULL)
  rows <- first[1]:nrow(m)
  fill <- function(v) { for (i in seq_along(v)[-1]) if (!nzchar(v[i])) v[i] <- v[i - 1]; v }
  pick <- function(col) if (is.na(col)) rep(NA_character_, length(rows)) else m[rows, col]
  out <- tibble::tibble(
    sheet = sheet,
    category = title,
    maker = fill(norm_jp(m[rows, 1])),
    name = fill(norm_jp(m[rows, type_col - 1])),
    chassis = norm_jp(m[rows, type_col]),
    engine = norm_jp(pick(engine_col)),
    displacement_l = litres(pick(disp_col)),
    transmission = norm_jp(pick(gear_col)),
    drive = norm_jp(pick(drive_col)),
    km_per_l = suppressWarnings(as.numeric(m[rows, fuel_col]))
  )
  out[!is.na(out$km_per_l) & nzchar(out$chassis), ]
}

# The cars in a list that are ones we know, named the way we name them.
match_models <- function(df) {
  hits <- lapply(seq_len(nrow(MLIT_NAMES)), function(i) {
    n <- MLIT_NAMES[i, ]
    maker_ok <- grepl(MLIT_MAKERS[[n$make]], paste(df$sheet, df$maker), ignore.case = TRUE)
    rows <- df[maker_ok & grepl(n$pattern, df$name, perl = TRUE), ]
    if (!nrow(rows)) return(NULL)
    dplyr::mutate(rows, make = n$make, model = n$model)
  })
  dplyr::bind_rows(hits)
}

fetch_fuel <- function(editions = MLIT_EDITIONS) {
  sheets <- dplyr::bind_rows(lapply(names(editions), function(e) edition_sheets(editions[[e]], e)))
  message(sprintf("%d spreadsheets across %d editions", nrow(sheets), length(editions)))
  cars <- lapply(seq_len(nrow(sheets)), function(i) {
    s <- sheets[i, ]
    path <- ph_download(s$url, "mlit", sprintf("%d-%s", s$edition, basename(s$url)), max_age_days = 365)
    if (is.null(path)) return(NULL)
    tabs <- tryCatch(readxl::excel_sheets(path), error = function(e) character(0))
    rows <- dplyr::bind_rows(lapply(tabs, function(t) parse_mlit_sheet(path, t)))
    if (!nrow(rows)) return(NULL)
    dplyr::mutate(match_models(rows), edition = s$edition, test = s$test, source_url = s$url)
  })
  cars <- dplyr::bind_rows(cars)
  # The ministry's site unreachable: keep last run's figures rather than fail the whole refresh.
  if (!nrow(cars)) {
    warning("no fuel figures fetched; keeping the ones already stored")
    return(tibble::tibble())
  }
  cars |>
    dplyr::mutate(
      # The chassis code's prefix says what powers it: "DAA-", "6AA-" hybrid; "LDA-", "3DA-" diesel.
      fuel = dplyr::case_when(
        grepl("^[0-9A-Z]AA-", chassis) | grepl("ハイブリッド|HYBRID|内燃機関|電動機", paste(name, engine)) ~ "hybrid",
        grepl("^[0-9A-Z]DA-", chassis) | grepl("ディーゼル|DIESEL", category) ~ "diesel",
        TRUE ~ "petrol"
      ),
      drive = dplyr::case_when(drive %in% c("F", "FF") ~ "2WD", drive %in% c("R", "FR") ~ "2WD (rear)", drive %in% c("A", "4WD", "AWD") ~ "4WD", TRUE ~ NA_character_),
      # A list published in March covers the cars on sale the year before.
      on_sale = edition - 1L
    ) |>
    # One row per version of a car in a list: its range of figures across trims.
    dplyr::group_by(make, model, on_sale, test, fuel, chassis, engine, displacement_l, drive) |>
    dplyr::summarise(
      km_per_l_min = min(km_per_l), km_per_l_max = max(km_per_l),
      transmission = paste(unique(transmission[nzchar(transmission)]), collapse = "; "),
      jp_name = dplyr::first(name), source_url = dplyr::first(source_url),
      .groups = "drop"
    ) |>
    dplyr::mutate(
      license = "PDL 1.0 (Japan, MLIT)",
      fetched_at = Sys.time(),
      row_key = vapply(paste(make, model, on_sale, test, fuel, chassis, engine, displacement_l, drive), digest::digest, character(1), algo = "xxhash64")
    )
}
