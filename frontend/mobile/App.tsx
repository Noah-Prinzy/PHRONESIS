import { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View, useColorScheme } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import * as Haptics from 'expo-haptics'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFonts, Oxanium_600SemiBold } from '@expo-google-fonts/oxanium'
import { Raleway_400Regular, Raleway_500Medium, Raleway_600SemiBold } from '@expo-google-fonts/raleway'
import { colors, createApi, en } from '@phronesis/shared'

/*
 * Home, the phone's first cut. The same room as the web app (see docs/APP-FLOW.md): his greeting
 * arrives word by word, the suggestions rise in after it, the voice line breathes at your thumb.
 * Talking comes with sign-in in the next build; for now a tap says so.
 */

const api = createApi(process.env.EXPO_PUBLIC_BACKEND_URL ?? 'https://phronesis-web.vercel.app')

// The house timings (docs/APP-FLOW.md): decelerate in, accelerate out, exits faster than entrances.
const IN = Easing.bezier(0, 0, 0.2, 1)
const WORD_MS = 380

SplashScreen.preventAutoHideAsync().catch(() => {})
SplashScreen.setOptions({ duration: 300, fade: true })

type Palette = Record<keyof (typeof colors)['dark'], string>
type PartOfDay = 'morning' | 'afternoon' | 'evening'

function partOfDay(hour = new Date().getHours()): PartOfDay {
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
}

/** Whether the phone asks for less motion; it can change while the app is open. */
function useReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced, () => {})
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => sub.remove()
  }, [])
  return reduced
}

/** One word of his, rising out of nothing at its moment in the sentence. */
function Word({ text, delay, still, style }: { text: string; delay: number; still: boolean; style: object }) {
  const t = useRef(new Animated.Value(still ? 1 : 0)).current
  useEffect(() => {
    if (still) return t.setValue(1)
    Animated.timing(t, { toValue: 1, duration: WORD_MS, delay, easing: IN, useNativeDriver: true }).start()
  }, [t, delay, still])
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [8, 0] })
  return <Animated.Text style={[style, { opacity: t, transform: [{ translateY }] }]}>{text} </Animated.Text>
}

/** A sentence, word by word over `ms`, starting after `after`. */
function Sentence({ text, ms, after = 0, still, style }: { text: string; ms: number; after?: number; still: boolean; style: object }) {
  const words = text.split(' ')
  const total = text.length || 1
  let at = 0
  return (
    <Text accessibilityRole="text" accessibilityLabel={text} style={styles.sentence}>
      {words.map((w, i) => {
        const delay = after + (at / total) * ms
        at += w.length + 1
        return <Word key={i} text={w} delay={delay} still={still} style={style} />
      })}
    </Text>
  )
}

/** Something that rises into place after a delay (the suggestions, the hint). */
function Rise({ delay, still, children }: { delay: number; still: boolean; children: React.ReactNode }) {
  const t = useRef(new Animated.Value(still ? 1 : 0)).current
  useEffect(() => {
    if (still) return t.setValue(1)
    Animated.timing(t, { toValue: 1, duration: 500, delay, easing: IN, useNativeDriver: true }).start()
  }, [t, delay, still])
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [12, 0] })
  return <Animated.View style={{ opacity: t, transform: [{ translateY }] }}>{children}</Animated.View>
}

/** His voice line: breathing while idle, lifting while you hold it. */
function VoiceLine({ c, still, pressed }: { c: Palette; still: boolean; pressed: boolean }) {
  const breath = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (still) return breath.setValue(0.5)
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    )
    loop.start()
    return () => loop.stop()
  }, [breath, still])
  const scaleX = breath.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] })
  const opacity = breath.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] })
  return (
    <View style={styles.lineBox}>
      <Animated.View
        style={[
          styles.glow,
          { backgroundColor: c.brand, opacity: Animated.multiply(opacity, pressed ? 0.5 : 0.22), transform: [{ scaleX }, { scaleY: pressed ? 2.2 : 1 }] },
        ]}
      />
      <Animated.View style={[styles.line, { backgroundColor: c.brand, opacity, transform: [{ scaleX }] }]} />
    </View>
  )
}

function Home() {
  const scheme = useColorScheme() === 'light' ? 'light' : 'dark'
  const c = colors[scheme]
  const insets = useSafeAreaInsets()
  const still = useReducedMotion()
  const [online, setOnline] = useState<boolean | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [holding, setHolding] = useState(false)

  useEffect(() => {
    api.health().then(
      (h) => setOnline(h.status === 'ok'),
      () => setOnline(false)
    )
  }, [])

  const [day] = useState(partOfDay)
  const hello = en.greeting.hello[day]()
  const ask = en.greeting.ask[day]
  // The suggestions wait until he has said hello (about as long as the words take).
  const greeted = 400 + hello.length * 28 + 300 + ask.length * 22

  const preview = useCallback(() => {
    Haptics.selectionAsync().catch(() => {})
    setNote(en.status.preview)
  }, [])

  return (
    <View style={[styles.room, { backgroundColor: c.background, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      {/* The horizon: his light along the bottom of the screen. */}
      <View pointerEvents="none" style={[styles.horizon, { backgroundColor: c.brand }]} />

      <View style={styles.header}>
        <Text accessibilityRole="header" accessibilityLabel="Phronesis" style={[styles.wordmark, { color: c.foreground }]}>
          PHR<Text style={{ color: c.brand }}>Φ</Text>NESIS
        </Text>
        <View
          accessible
          accessibilityLabel={online === null ? undefined : online ? en.status.online : en.status.offline}
          style={[styles.dot, { backgroundColor: online ? c.brand : c.mutedForeground, opacity: online === null ? 0 : 1 }]}
        />
      </View>

      <View style={styles.stage}>
        <Sentence text={hello} ms={hello.length * 28} after={400} still={still} style={[styles.hello, { color: c.foreground }]} />
        <Sentence text={ask} ms={ask.length * 22} after={700 + hello.length * 28} still={still} style={[styles.ask, { color: c.mutedForeground }]} />
        {note && (
          <Rise delay={0} still={still}>
            <Text style={[styles.note, { color: c.mutedForeground }]}>{note}</Text>
          </Rise>
        )}
      </View>

      <Rise delay={greeted} still={still}>
        <View style={styles.suggestions}>
          {[en.suggestions.problem, en.suggestions.buy].map((s) => (
            <Pressable
              key={s}
              accessibilityRole="button"
              onPress={preview}
              style={({ pressed }) => [styles.suggestion, { borderColor: c.border, backgroundColor: pressed ? c.muted : 'transparent' }]}
            >
              <Text style={[styles.suggestionText, { color: c.foreground }]}>{s.toUpperCase()}</Text>
            </Pressable>
          ))}
        </View>
      </Rise>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={en.controls.talk}
        onPressIn={() => {
          setHolding(true)
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
        }}
        onPressOut={() => setHolding(false)}
        onPress={preview}
        style={styles.voice}
      >
        <VoiceLine c={c} still={still} pressed={holding} />
      </Pressable>
      <Text style={[styles.hint, { color: c.mutedForeground }]}>{en.voice.tapToTalk}</Text>
      <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
    </View>
  )
}

export default function App() {
  const [loaded, failed] = useFonts({ Oxanium_600SemiBold, Raleway_400Regular, Raleway_500Medium, Raleway_600SemiBold })
  const ready = loaded || Boolean(failed)
  // The splash stays until the type is in, so the first frame is the finished room (no font swap).
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {})
  }, [ready])
  if (!ready) return null
  return (
    <SafeAreaProvider>
      <Home />
    </SafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  room: { flex: 1, paddingHorizontal: 24 },
  horizon: { position: 'absolute', left: '-20%', right: '-20%', bottom: -140, height: 220, borderRadius: 999, opacity: 0.12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  wordmark: { fontFamily: 'Oxanium_600SemiBold', fontSize: 17, letterSpacing: 4 },
  dot: { width: 8, height: 8, marginRight: 4 },
  stage: { flex: 1, justifyContent: 'flex-end', gap: 12, paddingBottom: 24 },
  sentence: { flexDirection: 'row', flexWrap: 'wrap' },
  hello: { fontFamily: 'Oxanium_600SemiBold', fontSize: 36, lineHeight: 42 },
  ask: { fontFamily: 'Raleway_400Regular', fontSize: 18, lineHeight: 26 },
  note: { fontFamily: 'Raleway_500Medium', fontSize: 14, lineHeight: 20, marginTop: 8 },
  suggestions: { gap: 8, paddingBottom: 16 },
  // Sera: square corners, hairlines, 48dp tall.
  suggestion: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, borderWidth: StyleSheet.hairlineWidth },
  suggestionText: { fontFamily: 'Raleway_600SemiBold', fontSize: 12, letterSpacing: 2 },
  voice: { height: 64, justifyContent: 'center' },
  lineBox: { height: 64, justifyContent: 'center' },
  line: { height: 2, marginHorizontal: 24 },
  glow: { position: 'absolute', left: 24, right: 24, height: 18, borderRadius: 9 },
  hint: { fontFamily: 'Raleway_400Regular', fontSize: 12, textAlign: 'center', marginTop: 4 },
})
