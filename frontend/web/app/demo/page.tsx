import type { Metadata } from "next"
import { Stage } from "@/components/phronesis/stage/stage"

// Not linked from anywhere, and kept out of search engines.
export const metadata: Metadata = { title: "Phronesis · Live", robots: { index: false, follow: false } }

/** The stage: Phronesis co-presenting, for talks and demos (see Stage). */
export default function DemoPage() {
  return <Stage />
}
