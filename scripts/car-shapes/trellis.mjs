// One photo -> a 3D car (GLB), through the hosted TRELLIS.2 demo on Hugging Face
// (Microsoft, MIT licence). A Hugging Face token (HF_TOKEN) gives the free daily GPU time.

const BASE = "https://microsoft-trellis-2.hf.space/gradio_api"
const UA = "PhronesisDataBot/0.1 (+https://phronesis.ug; research)"

/** The daily free GPU time is used up; `retryIn` is what Hugging Face says ("23:58:58"). */
export class QuotaExceeded extends Error {
  constructor(message, retryIn) {
    super(message)
    this.retryIn = retryIn
  }
}

let config = null

export async function generate(imageUrl, { token, log = () => {} } = {}) {
  const auth = token ? { authorization: `Bearer ${token}` } : {}
  const session = Math.random().toString(36).slice(2, 13)
  config ??= await (await fetch(BASE.replace("/gradio_api", "/config"))).json()
  const fn = (name) => {
    const i = config.dependencies.findIndex((d) => d.api_name === name)
    if (i < 0) throw new Error(`the demo has no "${name}" step any more`)
    return config.dependencies[i].id ?? i
  }

  // Join the queue for one step and wait for its result.
  const call = async (name, data) => {
    const join = await fetch(`${BASE}/queue/join`, {
      method: "POST",
      headers: { "content-type": "application/json", ...auth },
      body: JSON.stringify({ data, fn_index: fn(name), session_hash: session, event_data: null, trigger_id: null }),
    })
    if (!join.ok) throw new Error(`${name}: ${join.status} ${await join.text()}`)
    const text = await (await fetch(`${BASE}/queue/data?session_hash=${session}`, { headers: auth })).text()
    for (const line of text.split("\n")) {
      if (!line.startsWith("data:")) continue
      const msg = JSON.parse(line.slice(5))
      if (msg.msg !== "process_completed") continue
      if (msg.success) return msg.output.data
      const error = msg.output?.error ?? ""
      if (/quota/i.test(error)) throw new QuotaExceeded(error, error.match(/in (\d+:\d+:\d+)/)?.[1])
      throw new Error(`${name} failed: ${error || "no reason given"}`)
    }
    throw new Error(`${name}: no result`)
  }

  await call("start_session", [])
  // The photo goes up first; the demo won't fetch addresses itself.
  const photo = Buffer.from(await (await fetch(imageUrl, { headers: { "user-agent": UA } })).arrayBuffer())
  const form = new FormData()
  form.append("files", new Blob([photo], { type: "image/jpeg" }), "car.jpg")
  const up = await fetch(`${BASE}/upload`, { method: "POST", body: form, headers: auth })
  if (!up.ok) throw new Error(`upload: ${up.status} ${await up.text()}`)
  const [path] = await up.json()
  const [prepared] = await call("preprocess_image", [{ path, orig_name: "car.jpg", meta: { _type: "gradio.FileData" } }])
  log("photo prepared")
  const [seed] = await call("get_seed", [true, 0])
  await call("image_to_3d", [prepared, seed, "1024", 7.5, 0.7, 12, 5, 7.5, 0.5, 12, 3, 1, 0, 12, 3])
  log("3D generated")
  // The first value stands for the session's model; the demo keeps it between steps.
  const out = await call("extract_glb", [null, 100000, 1024])
  const file = out.find((x) => x && x.url)
  if (!file) throw new Error("extract_glb: no file")
  return Buffer.from(await (await fetch(file.url, { headers: auth })).arrayBuffer())
}
