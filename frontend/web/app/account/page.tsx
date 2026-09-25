import type { Metadata } from "next"
import { Account } from "@/components/phronesis/account"

export const metadata: Metadata = { title: "Account · Phronesis" }

export default function AccountPage() {
  return <Account />
}
