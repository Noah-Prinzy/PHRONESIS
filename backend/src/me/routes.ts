import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { signedIn, type SignedIn } from '../auth/signed-in.js'
import { sql } from '../db.js'
import { env } from '../env.js'

/**
 * Your own things: the car he looks after, the bookings he made, and your
 * conversation with him, so it's still there when you come back.
 */
export const me = new Hono<SignedIn>()

me.use('*', signedIn)
me.use('*', async (c, next) => {
  if (!sql) return c.json({ error: 'No database' }, 503)
  await next()
})

me.get('/car', async (c) => {
  // With a picture of the model when we have one, and who took it (the licence needs the credit):
  // the generation their year belongs to (the newer where two overlap), else today's model.
  const [car] = await sql!`
    select c.make, c.model, c.year, c.engine, c.fuel,
      case
        when g.image_url is not null then json_build_object(
          'url', g.image_url, 'width', g.image_width, 'height', g.image_height, 'author', g.image_author,
          'license', g.image_license, 'page', g.image_page, 'generation', g.generation)
        when i.image_url is not null then json_build_object(
          'url', i.image_url, 'width', i.width, 'height', i.height, 'author', i.author,
          'license', i.license, 'page', i.page_url)
      end as image
    from car c
    left join lateral (
      select * from car_generation g
      where lower(g.make) = lower(c.make) and lower(g.model) = lower(c.model) and g.image_url is not null
        and c.year between g.year_from and coalesce(g.year_to, 9999)
      order by g.year_from desc limit 1
    ) g on true
    left join car_image i on lower(i.make) = lower(c.make) and lower(i.model) = lower(c.model)
    where c.user_id = ${c.get('user').id} order by c.updated_at desc limit 1`
  return c.json({ car: car ?? null })
})

me.get('/bookings', async (c) => {
  const bookings = await sql!`
    select b.id, b.job, b.slot, b.estimate_ugx, b.status, g.name as garage, g.area
    from booking b join garage g on g.id = b.garage_id
    where b.user_id = ${c.get('user').id} and b.status = 'booked' and b.slot > now()
    order by b.slot`
  return c.json({ bookings })
})

// A conversation picks up where you left off within a day; after that he starts afresh.
const CONTINUE_WITHIN = '24 hours'

me.get('/conversation', async (c) => {
  const [conversation] = await sql!`
    select id, turns from conversation
    where user_id = ${c.get('user').id} and updated_at > now() - ${CONTINUE_WITHIN}::interval
    order by updated_at desc limit 1`
  return c.json({ conversation: conversation ?? null })
})

me.put('/conversation', bodyLimit({ maxSize: 1024 * 1024 }), async (c) => {
  const body = (await c.req.json().catch(() => null)) as { id?: string; turns?: unknown } | null
  if (!body || !Array.isArray(body.turns)) return c.json({ error: 'Expected { id?, turns: [] }' }, 400)
  const userId = c.get('user').id
  const turns = sql!.json(body.turns as never)
  let id: string | null = null
  if (body.id) {
    const [updated] = await sql!`
      update conversation set turns = ${turns}, updated_at = now()
      where id = ${body.id} and user_id = ${userId} returning id`
    id = updated?.id ?? null
  }
  if (!id) {
    const [created] = await sql!`insert into conversation (user_id, turns) values (${userId}, ${turns}) returning id`
    id = created.id as string
  }
  void summarize(id, body.turns)
  return c.json({ id })
})

// Your number, as you gave it. Sign-in won't let you change it directly (a number can
// sign you in), so it's saved here unconfirmed; a code confirms it at your first booking.
me.put('/phone', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { phoneNumber?: unknown } | null
  const phone = typeof body?.phoneNumber === 'string' ? body.phoneNumber : ''
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return c.json({ error: 'Expected { phoneNumber: "+256..." }' }, 400)
  const user = c.get('user')
  const [taken] = await sql!`select 1 from "user" where "phoneNumber" = ${phone} and id <> ${user.id}`
  if (taken) return c.json({ error: 'That number belongs to another account' }, 409)
  await sql!`
    update "user" set "phoneNumber" = ${phone}, "updatedAt" = now(),
      "phoneNumberVerified" = case when "phoneNumber" = ${phone} then "phoneNumberVerified" else false end
    where id = ${user.id}`
  return c.json({ ok: true })
})

// The 3D shape of a car (?make=&model=&year=), for his hologram: the generation its
// year belongs to (the newer where two overlap), else the model's newest shape. Never
// nothing: with no match it's the Premio's, so no client draws a made-up car.
me.get('/shape', async (c) => {
  const make = c.req.query('make') ?? ''
  const model = c.req.query('model') ?? ''
  const year = Number(c.req.query('year')) || null
  // Best first: its own generation (or, without a year, its newest); then the shape of
  // its body type (an SUV for a Harrier); then another generation of the same model.
  const [shape] = await sql!`
    with own as (
      select s.*, g.year_from, g.year_to from car_shape s join car_generation g using (make, model, generation)
      where (${make} = '' or lower(s.make) = lower(${make})) and lower(s.model) = lower(${model})),
    body as (
      select s.*, b.body from car_body cb
      join body_shape b using (body)
      join car_shape s on (s.make, s.model, s.generation) = (b.make, b.model, b.generation)
      where (${make} = '' or lower(cb.make) = lower(${make})) and lower(cb.model) = lower(${model})
      limit 1)
    select * from (
      select own.file, own.wheels, own.front, own.length_m, own.photo_author, own.photo_license, own.photo_page,
             own.generation, null as body, 1 as rank, own.year_from
      from own where ${year}::int is null or ${year}::int between own.year_from and coalesce(own.year_to, 9999)
      union all
      select file, wheels, front, length_m, photo_author, photo_license, photo_page, generation, body, 2, 0 from body
      union all
      select own.file, own.wheels, own.front, own.length_m, own.photo_author, own.photo_license, own.photo_page,
             own.generation, null, 3, own.year_from from own
      union all
      select file, wheels, front, length_m, photo_author, photo_license, photo_page, generation, 'car', 4, 0
      from car_shape where file = 'toyota-premio-second-generation-t260.glb'
    ) best order by rank, year_from desc limit 1`
  if (!shape) return c.json({ shape: null })
  return c.json({
    shape: {
      url: `/cars/${shape.file}`,
      wheels: shape.wheels,
      front: shape.front,
      lengthM: Number(shape.length_m),
      generation: shape.generation,
      // Set when it's the shape of its kind of car, not its own.
      body: shape.body,
      credit: { author: shape.photo_author, license: shape.photo_license, page: shape.photo_page },
    },
  })
})

// After a conversation is saved, the engine writes its title and the line he remembers it by:
// once it has an exchange in it, and again every few turns as it grows. In the background:
// saving never waits for it, and a failure only means it's tried again next time.
const SUMMARIZE_EVERY = 4

async function summarize(id: string, turns: unknown[]) {
  if (turns.length < 2) return
  try {
    const [row] = await sql!`select title, summarized_turns from conversation where id = ${id}`
    if (row?.title && turns.length - Number(row.summarized_turns) < SUMMARIZE_EVERY) return
    const res = await fetch(`${env.aiEngineUrl}/summarize`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ turns: turns.slice(-80) }),
      signal: AbortSignal.timeout(60_000),
    })
    const { title, summary } = (await res.json()) as { title: string | null; summary: string | null }
    if (!title) return
    await sql!`
      update conversation set title = ${title}, summary = ${summary}, summarized_turns = ${turns.length}
      where id = ${id}`
  } catch (error) {
    console.error('Summarizing a conversation failed:', error)
  }
}

// Your past conversations, newest first: what each was about, for the Conversations panel.
me.get('/conversations', async (c) => {
  const conversations = await sql!`
    select id, title, summary, updated_at, jsonb_array_length(turns) as turns
    from conversation
    where user_id = ${c.get('user').id} and jsonb_array_length(turns) > 0
    order by updated_at desc limit 50`
  return c.json({ conversations })
})

// One of them in full, to read again or carry on.
me.get('/conversations/:id', async (c) => {
  if (!/^[0-9a-f-]{36}$/i.test(c.req.param('id'))) return c.json({ error: 'No such conversation' }, 404)
  const [conversation] = await sql!`
    select id, title, summary, updated_at, turns from conversation
    where id = ${c.req.param('id')} and user_id = ${c.get('user').id}`
  if (!conversation) return c.json({ error: 'No such conversation' }, 404)
  return c.json({ conversation })
})
