import { useEffect, useState } from 'react'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import * as SecureStore from 'expo-secure-store'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useFonts, Oxanium_600SemiBold } from '@expo-google-fonts/oxanium'
import { Raleway_400Regular, Raleway_500Medium, Raleway_600SemiBold } from '@expo-google-fonts/raleway'
import { firstName } from '@phronesis/shared'
import { authClient } from './src/backend'
import { Home } from './src/home'
import { Onboarding } from './src/onboarding'
import { usePalette } from './src/ui'

/*
 * The phone app: onboarding until you're signed in (with a number, or "later"), then Home.
 * The splash stays up until the type is in and your session is known, so the first frame is
 * the right screen, finished (see docs/APP-FLOW.md).
 */

SplashScreen.preventAutoHideAsync().catch(() => {})
SplashScreen.setOptions({ duration: 300, fade: true })

/** You chose to give your number later; he doesn't ask again on this phone. */
const PHONE_LATER = 'phronesis-phone-later'

function Root() {
  const { scheme } = usePalette()
  const session = authClient.useSession()
  const user = session.data?.user as { name: string; phoneNumber?: string | null; voice?: string | null } | undefined
  const [later, setLater] = useState<boolean | null>(null)
  const [arrived, setArrived] = useState<string | null>(null)

  useEffect(() => {
    SecureStore.getItemAsync(PHONE_LATER).then((v) => setLater(v === '1'), () => setLater(false))
  }, [])

  // Known once, then kept: the session is re-checked now and then (coming back to the app, say), and
  // that check must never take the screen away, or Home starts over and greets you twice.
  const [known, setKnown] = useState(false)
  const ready = known || (!session.isPending && later !== null)
  useEffect(() => {
    if (ready && !known) {
      setKnown(true)
      SplashScreen.hideAsync().catch(() => {})
    }
  }, [ready, known])
  // Signed out (from Home): back to onboarding. Not while a re-check is under way.
  useEffect(() => {
    if (ready && !session.isPending && !user) setArrived(null)
  }, [ready, session.isPending, user])
  if (!ready) return null

  // Until you tell him your name, a phone account is named after its number.
  const name = arrived ?? (user && !user.name.startsWith('+') ? firstName(user.name) : undefined)
  const home = arrived !== null || Boolean(user && (user.phoneNumber || later))

  return (
    <>
      {home ? (
        <Home name={name} voiceId={user?.voice ?? undefined} fromOnboarding={arrived !== null} />
      ) : (
        <Onboarding
          signedIn={user ? name : undefined}
          onDone={(who, gaveLater) => {
            if (gaveLater) SecureStore.setItemAsync(PHONE_LATER, '1').catch(() => {})
            setArrived(who)
          }}
        />
      )}
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
    </>
  )
}

export default function App() {
  const [loaded, failed] = useFonts({ Oxanium_600SemiBold, Raleway_400Regular, Raleway_500Medium, Raleway_600SemiBold })
  if (!loaded && !failed) return null
  return (
    <SafeAreaProvider>
      <Root />
    </SafeAreaProvider>
  )
}
