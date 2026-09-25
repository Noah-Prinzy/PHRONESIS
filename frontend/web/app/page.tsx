"use client"

import { useCallback, useState } from "react"
import { firstName } from "@phronesis/shared"
import { Home } from "@/components/phronesis/home"
import { Intro } from "@/components/phronesis/intro"
import { Onboarding, type Signed } from "@/components/phronesis/onboarding"
import { authClient } from "@/lib/auth-client"

type Phase = "intro" | "leaving" | "done"
type Screen = "loading" | "onboarding" | "home"

export default function Page() {
  const [phase, setPhase] = useState<Phase>("intro")
  // The intro hands over as the greeting is due, then fades out over Home.
  const onIntroDone = useCallback(() => {
    setPhase("leaving")
    window.setTimeout(() => setPhase("done"), 550)
  }, [])

  // Signed in with a number: Home. Otherwise onboarding, which stays until he has
  // finished welcoming you, even though you're signed in partway through it.
  const session = authClient.useSession()
  const user = session.data?.user
  const [screen, setScreen] = useState<Screen>("loading")
  const [name, setName] = useState<string>()
  // Signed in with Google but no number yet; fixed at the start, so signing in partway doesn't change it.
  const [signed, setSigned] = useState<Signed | null>(null)
  if (screen === "loading" && !session.isPending) {
    setScreen(user?.phoneNumberVerified ? "home" : "onboarding")
    if (user && !user.phoneNumberVerified) setSigned({ name: user.name })
    // Until you tell him your name, a phone account is named after its number.
    if (user && !user.name.startsWith("+")) setName(firstName(user.name))
  }
  const onboarded = useCallback((first: string) => {
    setName(first)
    setScreen("home")
  }, [])

  const ready = phase !== "intro"
  return (
    <>
      {screen === "onboarding" ? (
        <Onboarding ready={ready} signed={signed} onDone={onboarded} />
      ) : (
        // While your session is checked, Home's empty room stands in: same line for the drop to land on.
        <Home ready={ready && screen === "home"} name={name} />
      )}
      {phase !== "done" && <Intro onDone={onIntroDone} leaving={phase === "leaving"} />}
    </>
  )
}
