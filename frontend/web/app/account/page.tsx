import type { Metadata } from "next"
import Page from "../page"

export const metadata: Metadata = { title: "Account · Phronesis" }

/** Account opens over Home (see Home), so this address is Home with it open. */
export default function AccountPage() {
  return <Page />
}
