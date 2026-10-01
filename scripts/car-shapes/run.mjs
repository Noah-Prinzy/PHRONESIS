// The 3D shape of each car generation, for his hologram: its photo -> TRELLIS.2 ->
// slimmed to ~40,000 triangles, at true size, wheels found -> frontend/web/public/cars,
// recorded in car_shape with the photographer's credit.
//
// Most-driven first: generations are ranked by how many Jiji listings fall in their
// years. Shapes already made are skipped, so it can be run again each day as the free
// GPU time comes back. Local database (docker) only.
//
//   pnpm car-shapes                  make as many as today's free GPU time allows
//   pnpm car-shapes --limit 3        at most three
//   pnpm car-shapes --model Premio   only this model
//   pnpm car-shapes --dry-run        show the queue
//   pnpm car-shapes --reslim         re-cut every shape from its saved original (no GPU)
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { findWheels, readGeometry, slim, writeGlb } from "./glb.mjs"
import { generate, QuotaExceeded } from "./trellis.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const OUT = path.join(root, "frontend/web/public/cars")
const RAW = path.join(root, ".cache/car-shapes")
const TRIANGLES = 40000
// Models whose generation photos show a different body (wrong shape if generated).
const SKIP = [["Toyota", "Fielder"]]

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)

try {
  process.loadEnvFile(path.join(root, ".env"))
} catch {
  // no .env: the token may be in the environment
}
const token = process.env.HF_TOKEN

function sql(query) {
  const res = spawnSync(
    "docker",
    ["exec", "-i", "phronesis-postgres-1", "psql", "-U", "phronesis", "-d", "phronesis", "-tA", "-v", "ON_ERROR_STOP=1"],
    { input: query, encoding: "utf8" }
  )
  if (res.status !== 0) throw new Error(res.stderr || "psql failed")
  return res.stdout.trim()
}

/** "4565 mm", "4410–4540 mm", "182.3 in" -> metres; null if there's no length. */
function metres(text) {
  if (!text) return null
  const mm = text.match(/(\d[\d,]*(?:\.\d+)?)\s*mm/)
  if (mm) return Number(mm[1].replace(/,/g, "")) / 1000
  const inches = text.match(/(\d+(?:\.\d+)?)\s*in\b/)
  return inches ? Number(inches[1]) * 0.0254 : null
}

const slug = (...parts) =>
  parts
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")

function queue() {
  const model = option("--model")
  const rows = sql(`
    -- Each listing counts for one generation: the newest whose years include it (an old
    -- generation still sold beside its successor doesn't take the successor's cars).
    with owner as (
      select distinct on (l.source, l.listing_id) g.make, g.model, g.generation
      from listing l
      join car_generation g on g.make = l.make and g.model = l.model
        and l.year between g.year_from and coalesce(g.year_to, 9999)
      order by l.source, l.listing_id, g.year_from desc),
    counts as (select make, model, generation, count(*) as listings from owner group by 1, 2, 3),
    ranked as (
      select g.make, g.model, g.generation, g.model_code, g.year_from, g.year_to, g.length,
             g.image_url, g.image_page, g.image_author, g.image_license, coalesce(c.listings, 0) as listings,
             -- The cars that stand for a body type (body_shape) come first: every other car borrows theirs.
             exists (select 1 from body_shape b where (b.make, b.model, b.generation) = (g.make, g.model, g.generation)) as stands_for_body
      from car_generation g
      left join counts c using (make, model, generation)
      where g.image_url is not null ${model ? `and g.model ilike $m$${model}$m$` : ""}
        -- Photos that show another body than the car's (the Fielder's are Corolla saloons) wait for a better one.
        and (g.make, g.model) not in (${SKIP.map(([mk, md]) => `('${mk}', '${md}')`).join(", ")}))
    select coalesce(json_agg(r order by r.stands_for_body desc, r.listings desc, r.year_from desc), '[]') from ranked r
    where (r.listings > 0 ${model ? "or true" : ""})
      and not exists (select 1 from car_shape s
                      where s.make = r.make and s.model = r.model and s.generation = r.generation)`)
  return JSON.parse(rows)
}

function save(g, raw) {
  const lengthM = metres(g.length) ?? 4.5
  const shape = slim(readGeometry(raw), { triangles: TRIANGLES, lengthM })
  const wheels = findWheels(shape)
  const file = `${slug(g.make, g.model, g.model_code || g.generation)}.glb`
  const glb = writeGlb(shape, {
    name: `${g.make} ${g.model} ${g.generation}`,
    extras: { wheels, photo: g.image_page, author: g.image_author, license: g.image_license },
  })
  fs.writeFileSync(path.join(OUT, file), glb)
  const row = {
    make: g.make,
    model: g.model,
    generation: g.generation,
    file,
    triangles: shape.index.count / 3,
    bytes: glb.length,
    wheels,
    front: 1,
    length_m: lengthM,
    photo_page: g.image_page,
    photo_author: g.image_author,
    photo_license: g.image_license,
    made_with: "TRELLIS.2",
    made_at: new Date().toISOString(),
  }
  sql(`insert into car_shape select * from json_populate_record(null::car_shape, $j$${JSON.stringify(row)}$j$)
       on conflict (make, model, generation) do update set file = excluded.file, triangles = excluded.triangles,
         bytes = excluded.bytes, wheels = excluded.wheels, length_m = excluded.length_m, made_at = excluded.made_at`)
  return row
}

fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(RAW, { recursive: true })

if (flag("--reslim")) {
  const done = JSON.parse(sql(`select coalesce(json_agg(s), '[]') from (
    select g.*, s.file from car_shape s join car_generation g using (make, model, generation)) s`))
  for (const g of done) {
    const raw = path.join(RAW, g.file)
    if (!fs.existsSync(raw)) continue
    const row = save(g, fs.readFileSync(raw))
    console.log(`re-cut ${row.file}: ${row.triangles} triangles, ${(row.bytes / 1024).toFixed(0)} kB`)
  }
  process.exit(0)
}

// A shape already generated elsewhere: --import <file.glb> --model Premio --year 2010
if (option("--import")) {
  const model = option("--model")
  const year = Number(option("--year"))
  const [g] = JSON.parse(sql(`select coalesce(json_agg(g order by g.year_from desc), '[]') from car_generation g
    where g.model ilike $m$${model}$m$ and ${year} between g.year_from and coalesce(g.year_to, 9999)`))
  if (!g) throw new Error(`no ${model} generation for ${year}`)
  const raw = fs.readFileSync(option("--import"))
  fs.writeFileSync(path.join(RAW, `${slug(g.make, g.model, g.model_code || g.generation)}.glb`), raw)
  const row = save(g, raw)
  console.log(`imported ${row.file}: ${row.triangles} triangles, ${(row.bytes / 1024).toFixed(0)} kB`)
  process.exit(0)
}

const todo = queue()
const limit = Number(option("--limit") ?? Infinity)
if (flag("--dry-run")) {
  for (const g of todo.slice(0, Number.isFinite(limit) ? limit : 40)) {
    console.log(`${String(g.listings).padStart(4)} listings  ${g.make} ${g.model} · ${g.generation} (${g.year_from}–${g.year_to ?? "now"})`)
  }
  console.log(`${todo.length} generations to make`)
  process.exit(0)
}
if (!token) console.warn("No HF_TOKEN: the anonymous free GPU time is only a few minutes a day.")

let made = 0
for (const g of todo.slice(0, limit)) {
  const name = `${g.make} ${g.model} · ${g.generation}`
  const t0 = Date.now()
  try {
    const raw = await generate(g.image_url, { token })
    const file = `${slug(g.make, g.model, g.model_code || g.generation)}.glb`
    fs.writeFileSync(path.join(RAW, file), raw)
    const row = save(g, raw)
    made++
    console.log(`made ${row.file}: ${row.triangles} triangles, ${(row.bytes / 1024).toFixed(0)} kB, ${((Date.now() - t0) / 1000).toFixed(0)} s  (${name})`)
  } catch (err) {
    if (err instanceof QuotaExceeded) {
      console.log(`Today's free GPU time is used up${err.retryIn ? `; it comes back in ${err.retryIn}` : ""}.`)
      break
    }
    console.log(`skipped ${name}: ${err.message}`)
  }
}
console.log(`${made} made, ${Math.max(0, todo.length - made)} still to make.`)
