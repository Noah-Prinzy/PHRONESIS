import { forwardRef, useEffect, useState } from 'react'
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
  type TextInputProps,
} from 'react-native'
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

/** His voice line: breathing while idle, quickening while he thinks, bright while he speaks. */
export function VoiceLine({ c, still, presence, pressed }: { c: Palette; still: boolean; presence: Presence; pressed: boolean }) {
  const [breath] = useState(() => new Animated.Value(0))
  const period = presence === 'thinking' ? 550 : presence === 'speaking' ? 380 : 1800
  useEffect(() => {
    if (still) return breath.setValue(presence === 'idle' ? 0.5 : 1)
    const ease = Easing.inOut(Easing.sin)
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: period, easing: ease, useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration: period, easing: ease, useNativeDriver: true }),
      ])
    )
    loop.start()
    return () => loop.stop()
  }, [breath, still, period, presence])
  const scaleX = breath.interpolate({ inputRange: [0, 1], outputRange: presence === 'idle' ? [0.86, 1] : [0.94, 1] })
  const opacity = breath.interpolate({ inputRange: [0, 1], outputRange: presence === 'idle' ? [0.55, 1] : [0.75, 1] })
  const glow = presence === 'speaking' ? 0.45 : pressed ? 0.5 : 0.22
  return (
    <View style={styles.lineBox}>
      <Animated.View
        style={[
          styles.glow,
          { backgroundColor: c.brand, opacity: Animated.multiply(opacity, glow), transform: [{ scaleX }, { scaleY: pressed || presence === 'speaking' ? 2.2 : 1 }] },
        ]}
      />
      <Animated.View style={[styles.line, { backgroundColor: c.brand, opacity, transform: [{ scaleX }] }]} />
    </View>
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
  lineBox: { height: 64, justifyContent: 'center' },
  line: { height: 2, marginHorizontal: 24 },
  glow: { position: 'absolute', left: 24, right: 24, height: 18, borderRadius: 9 },
  wordmark: { fontFamily: 'Oxanium_600SemiBold', fontSize: 17, letterSpacing: 4 },
  button: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  buttonText: { fontFamily: 'Raleway_600SemiBold', fontSize: 12, letterSpacing: 2 },
  field: { flex: 1, minHeight: 48, borderBottomWidth: 1, fontFamily: 'Raleway_400Regular', fontSize: 18, paddingVertical: 8 },
})
