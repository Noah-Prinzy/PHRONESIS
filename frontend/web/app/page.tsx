"use client"

import { useCallback, useState } from "react"
import { Home } from "@/components/phronesis/home"
import { Intro } from "@/components/phronesis/intro"

type Phase = "intro" | "leaving" | "done"

export default function Page() {
  const [phase, setPhase] = useState<Phase>("intro")
  // The intro hands over as the greeting is due, then fades out over Home.
  const onIntroDone = useCallback(() => {
    setPhase("leaving")
    window.setTimeout(() => setPhase("done"), 550)
  }, [])

  return (
    <>
      <Home ready={phase !== "intro"} />
      {phase !== "done" && <Intro onDone={onIntroDone} leaving={phase === "leaving"} />}
    </>
  )
}
