import type { ShownKind } from "@phronesis/shared"

/** Gemini takes up to 20 MB inline, about 30 seconds of phone video. */
export const MAX_MEDIA_BYTES = 20 * 1024 * 1024
/** Videos and sounds up to a minute: the sheet asks for 30 s, with room to spare. */
export const MAX_MEDIA_SECONDS = 60

/** Photos are shrunk to this many pixels on the long side: plenty to see a leak, about 200 KB. */
const PHOTO_EDGE = 1280

export class MediaProblem extends Error {
  constructor(readonly reason: "tooLong" | "tooBig" | "unsupported") {
    super(reason)
  }
}

/** Something ready to show him: what it is, the bytes to send, and how the engine names its format. */
export interface Prepared {
  kind: ShownKind
  blob: Blob
  format: string
  seconds?: number
}

const FORMATS: Record<ShownKind, Record<string, string>> = {
  photo: { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" },
  video: { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" },
  sound: {
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mp4": "mp4",
    "audio/x-m4a": "m4a",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/aac": "aac",
  },
}

function kindOf(type: string): ShownKind | null {
  if (type.startsWith("image/")) return "photo"
  if (type.startsWith("video/")) return "video"
  if (type.startsWith("audio/")) return "sound"
  return null
}

function formatOf(kind: ShownKind, type: string): string | null {
  return FORMATS[kind][type.split(";")[0]] ?? null
}

/** How long a video or sound lasts, read from the file itself. */
function duration(blob: Blob, kind: "video" | "sound"): Promise<number | undefined> {
  return new Promise((resolve) => {
    const el = document.createElement(kind === "video" ? "video" : "audio")
    const url = URL.createObjectURL(blob)
    const done = (seconds?: number) => {
      URL.revokeObjectURL(url)
      resolve(seconds)
    }
    el.preload = "metadata"
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : undefined)
    el.onerror = () => done(undefined)
    el.src = url
  })
}

/** A photo shrunk to a sensible size as a JPEG; the original if the browser can't read it (HEIC). */
async function shrink(file: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, PHOTO_EDGE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const jpeg = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.8))
    return jpeg ?? file
  } catch {
    return file
  }
}

/** Make a picked or recorded file ready to show him, or say why it can't be. */
export async function prepare(file: Blob): Promise<Prepared> {
  const kind = kindOf(file.type)
  if (!kind) throw new MediaProblem("unsupported")

  if (kind === "photo") {
    const blob = await shrink(file)
    const format = formatOf("photo", blob.type)
    if (!format) throw new MediaProblem("unsupported")
    return { kind, blob, format }
  }

  const format = formatOf(kind, file.type)
  if (!format) throw new MediaProblem("unsupported")
  if (file.size > MAX_MEDIA_BYTES) throw new MediaProblem("tooBig")
  const seconds = await duration(file, kind)
  if (seconds !== undefined && seconds > MAX_MEDIA_SECONDS + 1) throw new MediaProblem("tooLong")
  return { kind, blob: file, format, seconds }
}

/** 8.4 → "0:08" */
export function clock(seconds = 0): string {
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}
