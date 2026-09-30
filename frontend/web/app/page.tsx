"use client"

import { useCallback, useState } from "react"
import { firstName } from "@phronesis/shared"
import { Home, type Arrival } from "@/components/phronesis/home"
import { Intro } from "@/components/phronesis/intro"
import { Onboarding, PHONE_LATER, type Signed } from "@/components/phronesis/onboarding"
import { authClient } from "@/lib/auth-client"

type Phase = "intro" | "leaving" | "done"
type Screen = "loading" | "onboarding" | "home"

// The launch sequence plays once each time the app is opened (or refreshed), not every
// time you come back to this screen from inside the app.
let launched = false

function laterForPhone(): boolean {
  try {
    return localStorage.getItem(PHONE_LATER) === "1"
  } catch {
    return false
  }
}

export default function Page() {
  const [phase, setPhase] = useState<Phase>(() => (launched ? "done" : "intro"))
  // The intro hands over as the greeting is due, then fades out over Home.
  const onIntroDone = useCallback(() => {
    launched = true
    setPhase("leaving")
    window.setTimeout(() => setPhase("done"), 550)
  }, [])

  // Signed in, with a number given (or put off till later): Home. Otherwise onboarding, which
  // stays until he has finished welcoming you, even though you're signed in partway through it.
  const session = authClient.useSession()
  const user = session.data?.user
  const [screen, setScreen] = useState<Screen>("loading")
  const [name, setName] = useState<string>()
  // Signed in but no number yet; fixed at the start, so signing in partway doesn't change it.
  const [signed, setSigned] = useState<Signed | null>(null)
  if (screen === "loading" && !session.isPending) {
    const done = Boolean(user && (user.phoneNumber || laterForPhone()))
    setScreen(done ? "home" : "onboarding")
    if (user && !done) setSigned({ name: user.name })
    // Until you tell him your name, a phone account is named after its number.
    if (user && !user.name.startsWith("+")) setName(firstName(user.name))
  }
  // How you came to Home from onboarding: his first words there close sign-up.
  const [arrival, setArrival] = useState<Arrival>()
  const onboarded = useCallback((first: string, how: Arrival) => {
    setName(first)
    setArrival(how)
    setScreen("home")
  }, [])

  const ready = phase !== "intro"
  return (
    <>
      {screen === "onboarding" ? (
        <Onboarding ready={ready} signed={signed} onDone={onboarded} />
      ) : (
        // While your session is checked, Home's empty room stands in: same line for the drop to land on.
        <Home ready={ready && screen === "home"} name={name} arrival={arrival} />
      )}
      {phase !== "done" && <Intro onDone={onIntroDone} leaving={phase === "leaving"} />}
    </>
  )
}
