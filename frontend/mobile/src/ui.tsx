import { forwardRef, useEffect, useRef, useState } from 'react'
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg'
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
  type TextInputProps,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '@phronesis/shared'

/*
 * The room's pieces, shared by onboarding and Home. Timings follow docs/APP-FLOW.md:
 * decelerate in, accelerate out, exits faster than entrances, nothing moves under reduced motion.
 */

export const IN = Easing.bezier(0, 0, 0.2, 1)
const WORD_MS = 380

export type Palette = Record<keyof (typeof colors)['dark'], string>

export function usePalette(): { c: Palette; scheme: 'light' | 'dark' } {
  const scheme = useColorScheme() === 'light' ? 'light' : 'dark'
  return { c: colors[scheme], scheme }
}

/** Whether the phone asks for less motion; it can change while the app is open. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced, () => {})
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => sub.remove()
  }, [])
  return reduced
}

/**
 * The space to keep clear at the bottom of the screen: the system's navigation bar, unless the
 * keyboard is open (it covers the bar, and the screen is already lifted above it).
 */
export function useBottomInset() {
  const insets = useSafeAreaInsets()
  const [keyboard, setKeyboard] = useState(false)
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true))
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false))
    return () => {
      shown.remove()
      hidden.remove()
    }
  }, [])
  return keyboard ? 0 : insets.bottom
}

/** One word of his, rising out of nothing at its moment in the sentence. */
function Word({ text, delay, still, style }: { text: string; delay: number; still: boolean; style: object }) {
  const [t] = useState(() => new Animated.Value(still ? 1 : 0))
  useEffect(() => {
    if (still) return t.setValue(1)
    Animated.timing(t, { toValue: 1, duration: WORD_MS, delay, easing: IN, useNativeDriver: true }).start()
  }, [t, delay, still])
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [8, 0] })
  return <Animated.Text style={[style, { opacity: t, transform: [{ translateY }] }]}>{text} </Animated.Text>
}

/** A sentence, word by word over `ms` (in time with his voice), starting after `after`. */
export function Sentence({
  text,
  ms,
  after = 0,
  still,
  style,
}: {
  text: string
  ms: number
  after?: number
  still: boolean
  style: object
}) {
  const words = text.split(' ')
  const total = text.length || 1
  // Each word starts at its share of the sentence, by characters.
  const starts = words.map((_, i) => words.slice(0, i).reduce((n, w) => n + w.length + 1, 0))
  return (
    <Text accessibilityLabel={text} style={styles.sentence}>
      {words.map((w, i) => (
        <Word key={i} text={w} delay={after + (starts[i] / total) * ms * 0.92} still={still} style={style} />
      ))}
    </Text>
  )
}

/** Something that rises into place after a delay (an answer, the suggestions, a note). */
export function Rise({ delay = 0, still, children }: { delay?: number; still: boolean; children: React.ReactNode }) {
  const [t] = useState(() => new Animated.Value(still ? 1 : 0))
  useEffect(() => {
    if (still) return t.setValue(1)
    Animated.timing(t, { toValue: 1, duration: 400, delay, easing: IN, useNativeDriver: true }).start()
  }, [t, delay, still])
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [10, 0] })
  return <Animated.View style={{ opacity: t, transform: [{ translateY }] }}>{children}</Animated.View>
}

export type Presence = 'idle' | 'thinking' | 'speaking'

const LINE_W = 240
const LINE_H = 48
const MID = LINE_H / 2
const STEPS = 48

/** How high his horizon rises (0-1) and how strong it is: set by the voice line, every frame. */
export function useHorizon() {
  const [h] = useState(() => new Animated.Value(0.08))
  const [la] = useState(() => new Animated.Value(0.22))
  return { h, la }
}

/**
 * Presence, as on the web: the line, flat and breathing when idle, a travelling pulse while he
 * thinks, a wave with his loudness while he speaks; and the horizon of light rising from the bottom
 * of the screen with it. Only this small drawing redraws (about 30 times a second), never the screen.
 */
export function VoiceLine({
  c,
  still,
  presence,
  level,
  horizon,
}: {
  c: Palette
  still: boolean
  presence: Presence
  /** His loudness now, 0-1. */
  level: () => number
  horizon: { h: Animated.Value; la: Animated.Value }
}) {
  const [d, setD] = useState(() => flat())
  const presenceRef = useRef(presence)
  useEffect(() => {
    presenceRef.current = presence
  })

  useEffect(() => {
    let frame = 0
    let last = 0
    let smooth = 0
    let h = 0.08
    let la = 0.22
    const draw = (t: number) => {
      frame = requestAnimationFrame(draw)
      if (t - last < 33) return
      last = t
      const p = presenceRef.current
      smooth += ((p === 'speaking' ? 0.25 + level() * 0.75 : 0) - smooth) * 0.25
      const s = t / 1000
      if (!still) {
        let path = ''
        for (let i = 0; i <= STEPS; i++) {
          const u = i / STEPS
          const envelope = Math.sin(Math.PI * u) ** 2 // still at the ends, alive in the middle
          let y: number
          if (p === 'speaking') y = smooth * (MID - 4) * envelope * (Math.sin(u * 18 - s * 9) * 0.7 + Math.sin(u * 7 + s * 5) * 0.3)
          else if (p === 'thinking') y = 5 * Math.exp(-(((u - ((s * 0.6) % 1)) * 9) ** 2)) * Math.sin(u * 40 - s * 12)
          else y = 1.2 * envelope * Math.sin(u * 6 + s * 1.2)
          path += `${i ? 'L' : 'M'}${(u * LINE_W).toFixed(1)} ${(MID + y).toFixed(1)}`
        }
        setD(path)
      }
      // The horizon rises with his voice and settles when he's done.
      const wantH = p === 'speaking' ? 0.15 + smooth * 0.85 : p === 'thinking' ? 0.22 + 0.08 * Math.sin(s * 3) : 0.08 + 0.02 * Math.sin(s * 0.8)
      const wantLa = p === 'speaking' ? 0.35 + smooth * 0.65 : p === 'thinking' ? 0.45 + 0.1 * Math.sin(s * 3) : 0.22
      h += ((still ? Math.min(wantH, 0.3) : wantH) - h) * 0.15
      la += (wantLa - la) * 0.15
      horizon.h.setValue(h)
      horizon.la.setValue(la)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [level, still, horizon])

  return (
    <Svg width="100%" height={LINE_H} viewBox={`0 0 ${LINE_W} ${LINE_H}`} preserveAspectRatio="none" style={styles.lineSvg}>
      <Defs>
        <LinearGradient id="voice-line" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={c.brand} stopOpacity={0} />
          <Stop offset="0.5" stopColor={c.brand} stopOpacity={1} />
          <Stop offset="1" stopColor={c.brand} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={d} fill="none" stroke="url(#voice-line)" strokeWidth={7} strokeOpacity={0.22} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <Path d={d} fill="none" stroke="url(#voice-line)" strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </Svg>
  )
}

function flat() {
  return `M0 ${MID}L${LINE_W} ${MID}`
}

/**
 * The horizon of light behind everything: along the bottom of the screen and up both sides,
 * never a frame round the edge. Drawn once; the voice line moves it.
 */
export function Horizon({ c, horizon }: { c: Palette; horizon: { h: Animated.Value; la: Animated.Value } }) {
  const scaleY = horizon.h.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1.6] })
  const sides = horizon.h.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1.3] })
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.horizon, { opacity: horizon.la, transform: [{ translateY: 210 }, { scaleY }, { translateY: -210 }] }]}>
        <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
          <Defs>
            <RadialGradient id="horizon" cx="50" cy="100" rx="75" ry="60" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={c.brand} stopOpacity={0.7} />
              <Stop offset="1" stopColor={c.brand} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill="url(#horizon)" />
        </Svg>
      </Animated.View>
      {(['left', 'right'] as const).map((side) => (
        <Animated.View
          key={side}
          style={[styles.side, { [side]: 0, opacity: horizon.la, transform: [{ translateY: 280 }, { scaleY: sides }, { translateY: -280 }] }]}
        >
          <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
            <Defs>
              <RadialGradient id={`side-${side}`} cx={side === 'left' ? 0 : 100} cy="100" rx="100" ry="100" gradientUnits="userSpaceOnUse">
                <Stop offset="0" stopColor={c.brand} stopOpacity={0.6} />
                <Stop offset="1" stopColor={c.brand} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="100" height="100" fill={`url(#side-${side})`} />
          </Svg>
        </Animated.View>
      ))}
    </View>
  )
}

export type Spoken = { id: number; text: string; ms: number }

/** One of his sentences: current, stepping back (60%), or dissolving upwards as the next one ends. */
function CaptionLine({ s, state, still, style }: { s: Spoken; state: 'current' | 'prev' | 'gone'; still: boolean; style: object }) {
  const target = state === 'current' ? 1 : state === 'prev' ? 0.6 : 0
  const [o] = useState(() => new Animated.Value(target))
  useEffect(() => {
    if (still) return o.setValue(target)
    Animated.timing(o, { toValue: target, duration: 700, easing: IN, useNativeDriver: true }).start()
  }, [o, target, still])
  const translateY = still ? 0 : o.interpolate({ inputRange: [0, 0.6, 1], outputRange: [-16, 0, 0] })
  return (
    <Animated.View style={{ opacity: o, transform: [{ translateY }] }}>
      <Sentence text={s.text} ms={s.ms} still={still} style={style} />
    </Animated.View>
  )
}

/** What he is saying: the sentence being spoken, the one before stepping back, the one before that going. */
export function Captions({ spoken, still, style }: { spoken: Spoken[]; still: boolean; style: object }) {
  const visible = spoken.slice(-3)
  return (
    <View style={styles.captions}>
      {visible.map((s, i) => (
        <CaptionLine
          key={s.id}
          s={s}
          still={still}
          style={style}
          state={i === visible.length - 1 ? 'current' : i === visible.length - 2 ? 'prev' : 'gone'}
        />
      ))}
    </View>
  )
}

/** A square icon button (48dp), outlined like the web's. */
export function IconButton({
  c,
  label,
  onPress,
  pressed: on = false,
  children,
}: {
  c: Palette
  label: string
  onPress: () => void
  pressed?: boolean
  children: React.ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.icon, { borderColor: c.border, backgroundColor: on || pressed ? c.muted : 'transparent' }]}
    >
      {children}
    </Pressable>
  )
}

/** The keyboard glyph (Remix's keyboard line, redrawn). */
export function KeyboardGlyph({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill={color}
        d="M3 17h18V5H3v12zm-1-14h20a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm4 3h2v2H6V6zm0 4h2v2H6v-2zm0 4h12v2H6v-2zm5-4h2v2h-2v-2zm0-4h2v2h-2V6zm5 0h2v2h-2V6zm0 4h2v2h-2v-2z"
      />
    </Svg>
  )
}

/** The wordmark: PHRΦNESIS, its Φ in his colour. */
export function Wordmark({ c }: { c: Palette }) {
  return (
    <Text accessibilityRole="header" accessibilityLabel="Phronesis" style={[styles.wordmark, { color: c.foreground }]}>
      PHR<Text style={{ color: c.brand }}>Φ</Text>NESIS
    </Text>
  )
}

/** Square-cornered buttons (Sera): solid, outline or quiet. 48dp tall; a spinner while busy. */
export function Button({
  c,
  label,
  onPress,
  kind = 'solid',
  busy = false,
  disabled = false,
}: {
  c: Palette
  label: string
  onPress: () => void
  kind?: 'solid' | 'outline' | 'quiet'
  busy?: boolean
  disabled?: boolean
}) {
  const off = disabled || busy
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'solid' && { backgroundColor: c.primary },
        kind === 'outline' && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.border },
        kind === 'quiet' && { alignSelf: 'flex-start', paddingHorizontal: 4 },
        { opacity: off ? 0.5 : pressed ? 0.75 : 1 },
      ]}
    >
      {busy && <ActivityIndicator size="small" color={kind === 'solid' ? c.primaryForeground : c.foreground} />}
      <Text
        style={[
          styles.buttonText,
          { color: kind === 'solid' ? c.primaryForeground : kind === 'quiet' ? c.mutedForeground : c.foreground },
        ]}
      >
        {label.toUpperCase()}
      </Text>
    </Pressable>
  )
}

/** A text field on a hairline, as on the web. */
export const Field = forwardRef<TextInput, TextInputProps & { c: Palette }>(function Field({ c, style, ...props }, ref) {
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={c.mutedForeground}
      selectionColor={c.brand}
      style={[styles.field, { color: c.foreground, borderColor: c.input }, style]}
      {...props}
    />
  )
})

export const type = StyleSheet.create({
  hello: { fontFamily: 'Oxanium_600SemiBold', fontSize: 36, lineHeight: 42 },
  caption: { fontFamily: 'Raleway_500Medium', fontSize: 22, lineHeight: 30 },
  ask: { fontFamily: 'Raleway_400Regular', fontSize: 18, lineHeight: 26 },
  small: { fontFamily: 'Raleway_400Regular', fontSize: 14, lineHeight: 20 },
  label: { fontFamily: 'Raleway_600SemiBold', fontSize: 10, letterSpacing: 2 },
  hint: { fontFamily: 'Raleway_400Regular', fontSize: 12, textAlign: 'center', marginTop: 4 },
})

const styles = StyleSheet.create({
  sentence: { flexDirection: 'row', flexWrap: 'wrap' },
  lineSvg: { maxWidth: LINE_W, overflow: 'visible' },
  horizon: { position: 'absolute', left: -40, right: -40, bottom: 0, height: 420 },
  side: { position: 'absolute', bottom: 0, width: 56, height: 560 },
  captions: { gap: 12 },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  wordmark: { fontFamily: 'Oxanium_600SemiBold', fontSize: 17, letterSpacing: 4 },
  button: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  buttonText: { fontFamily: 'Raleway_600SemiBold', fontSize: 12, letterSpacing: 2 },
  field: { flex: 1, minHeight: 48, borderBottomWidth: 1, fontFamily: 'Raleway_400Regular', fontSize: 18, paddingVertical: 8 },
})
