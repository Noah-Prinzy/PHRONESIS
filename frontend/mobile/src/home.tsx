import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { en, takeSentences, ugx, whenInKampala, type Card, type Turn } from '@phronesis/shared'
import { api, authClient } from './backend'
import { Button, Field, Rise, Sentence, VoiceLine, Wordmark, type, usePalette, useReducedMotion, type Palette } from './ui'
import { useVoice } from './voice'

type Spoken = { id: number; text: string; ms: number }
let nextId = 0

function partOfDay(hour = new Date().getHours()) {
  return hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
}

/** What he put on screen with his reply, as short cards (the full cards and hologram come later). */
function CardLine({ card, c }: { card: Card; c: Palette }) {
  const t = en.cards
  const [label, title, detail] =
    card.type === 'finding'
      ? [t.finding, card.title, t.urgency[card.urgency]]
      : card.type === 'garage'
        ? [t.garage, card.garage.name, `${card.garage.area} · ${card.garage.distance_km} km${card.garage.estimate_ugx ? ` · ${ugx(card.garage.estimate_ugx)}` : ''}`]
        : card.type === 'booking'
          ? [t.booked, whenInKampala(card.booking.slot), `${card.booking.garage}, ${card.booking.area}`]
          : [null, null, null]
  if (!label) return null
  return (
    <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
      <Text style={[type.label, { color: c.brand }]}>{label.toUpperCase()}</Text>
      <Text style={[type.ask, { color: c.foreground, fontFamily: 'Oxanium_600SemiBold' }]}>{title}</Text>
      <Text style={[type.small, { color: c.mutedForeground }]}>{detail}</Text>
    </View>
  )
}

/**
 * Home on the phone: him. His greeting, then the conversation: you type, he answers aloud, his words
 * written as he says them. Today's conversation carries on where you left it.
 */
export function Home({ name, voiceId, fromOnboarding }: { name?: string; voiceId?: string; fromOnboarding?: boolean }) {
  const { c } = usePalette()
  const insets = useSafeAreaInsets()
  const still = useReducedMotion()
  const [history, setHistory] = useState<Turn[]>([])
  const historyRef = useRef(history)
  const [restored, setRestored] = useState(0)
  const [spoken, setSpoken] = useState<Spoken[]>([])
  const [cards, setCards] = useState<Card[]>([])
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [holding, setHolding] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  const conversationId = useRef<string | null>(null)
  const input = useRef<TextInput>(null)
  const scroll = useRef<ScrollView>(null)
  useEffect(() => {
    historyRef.current = history
  })

  // Pick up where you left off today, so he remembers it.
  useEffect(() => {
    api.me.conversation().then((saved) => {
      if (!saved || historyRef.current.length) return
      conversationId.current = saved.id
      setHistory(saved.turns)
      setRestored(saved.turns.length)
    }, () => {})
  }, [])

  const voice = useVoice(
    useCallback((text: string, ms: number) => setSpoken((s) => [...s, { id: nextId++, text, ms }].slice(-3)), []),
    voiceId
  )

  const kind = fromOnboarding ? 'signedUp' : restored > 0 ? 'unfinished' : partOfDay()
  const hello = en.greeting.hello[kind](name)
  const ask = en.greeting.ask[kind]
  const started = history.length > restored || streaming

  // Straight from onboarding he's been talking, so he says hello too.
  const { say } = voice
  const greeted = useRef(false)
  useEffect(() => {
    if (!fromOnboarding || greeted.current) return
    greeted.current = true
    say(`${hello} ${ask}`)
  }, [fromOnboarding, hello, ask, say])

  const send = async (text: string) => {
    inFlight.current?.abort()
    voice.stop()
    const controller = new AbortController()
    inFlight.current = controller
    Haptics.selectionAsync().catch(() => {})
    const before = historyRef.current
    const turns: Turn[] = [...before, { role: 'user', content: text, said: text }]
    setHistory(turns)
    setSpoken([])
    setCards([])
    setError(null)
    setStreaming(true)
    let full = ''
    let unspoken = ''
    const shown: Card[] = []
    const memos: string[] = []
    const answer = (): Turn => ({ role: 'assistant', content: [full, ...memos].join('\n\n').trim(), said: full, ...(shown.length ? { cards: shown } : {}) })
    const save = (all: Turn[]) =>
      api.me.saveConversation(conversationId.current, all).then((id) => (conversationId.current = id), () => {})
    try {
      for await (const event of api.chat(turns, name, controller.signal)) {
        if (event.kind === 'card') {
          shown.push(event.card)
          setCards([...shown])
          continue
        }
        if (event.kind === 'memo') {
          memos.push(event.memo)
          continue
        }
        full += event.text
        unspoken += event.text
        const { sentences, rest } = takeSentences(unspoken)
        unspoken = rest
        sentences.forEach(voice.say)
      }
      if (unspoken.trim()) voice.say(unspoken.trim())
      const done = [...turns, answer()]
      setHistory(done)
      void save(done)
    } catch {
      if (controller.signal.aborted) {
        if (full || shown.length) setHistory([...turns, answer()])
      } else if (full || shown.length) {
        setHistory([...turns, answer()])
        setError(en.errors.interrupted)
      } else {
        // Nothing arrived: take your turn back so you can simply try again.
        setHistory(before)
        setDraft(text)
        setError(en.errors.unreachable)
      }
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null
        setStreaming(false)
      }
    }
  }

  const submit = () => {
    const text = draft.trim()
    if (!text) return
    setDraft('')
    void send(text)
  }

  // A tap on the line while he talks cuts him off; otherwise it opens the keyboard to answer.
  const onLine = () => {
    if (voice.speaking || streaming) {
      inFlight.current?.abort()
      voice.stop()
    }
    input.current?.focus()
  }

  const account = () =>
    Alert.alert(name ?? en.account.title, undefined, [
      { text: en.account.cancel, style: 'cancel' },
      { text: en.account.signOut, style: 'destructive', onPress: () => void authClient.signOut() },
    ])

  const lastUser = [...history].reverse().find((t) => t.role === 'user')
  const presence = voice.speaking ? 'speaking' : streaming ? 'thinking' : 'idle'

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.room, { backgroundColor: c.background, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 12 }]}
    >
      <View style={styles.header}>
        <Wordmark c={c} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={en.account.open}
          onPress={account}
          style={({ pressed }) => [styles.avatar, { borderColor: c.border, backgroundColor: pressed ? c.muted : 'transparent' }]}
        >
          <Text style={[styles.initial, { color: c.brand }]}>{(name ?? '?').charAt(0).toUpperCase()}</Text>
        </Pressable>
      </View>

      <ScrollView
        ref={scroll}
        style={styles.stage}
        contentContainerStyle={styles.stageContent}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: !still })}
        accessibilityLiveRegion="polite"
      >
        {!started ? (
          <>
            <Sentence text={hello} ms={hello.length * 28} after={fromOnboarding ? 0 : 300} still={still} style={[type.hello, { color: c.foreground }]} />
            <Sentence text={ask} ms={ask.length * 22} after={fromOnboarding ? 500 : 600 + hello.length * 28} still={still} style={[type.ask, { color: c.mutedForeground }]} />
            {error && <Text accessibilityRole="alert" style={[type.small, { color: c.destructive }]}>{error}</Text>}
            <Rise delay={still ? 0 : 1200} still={still}>
              <View style={styles.suggestions}>
                {[en.suggestions.problem, en.suggestions.buy].map((s) => (
                  <Button key={s} c={c} kind="outline" label={s} onPress={() => void send(s)} />
                ))}
              </View>
            </Rise>
          </>
        ) : (
          <>
            {cards.map((card, i) => (
              <Rise key={i} still={still}>
                <CardLine card={card} c={c} />
              </Rise>
            ))}
            {lastUser && (
              <Text style={[type.small, { color: c.mutedForeground }]}>
                <Text style={type.label}>{en.transcript.you.toUpperCase()}  </Text>
                {lastUser.said ?? lastUser.content}
              </Text>
            )}
            {spoken.map((s, i) => (
              <View key={s.id} style={{ opacity: i === spoken.length - 1 ? 1 : 0.6 }}>
                <Sentence text={s.text} ms={s.ms} still={still} style={[type.caption, { color: c.foreground }]} />
              </View>
            ))}
            {error && (
              <Rise still={still}>
                <Text accessibilityRole="alert" style={[type.small, { color: c.destructive }]}>{error}</Text>
              </Rise>
            )}
          </>
        )}
      </ScrollView>

      <View style={styles.compose}>
        <Field
          ref={input}
          c={c}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={submit}
          placeholder={en.controls.messagePlaceholder}
          accessibilityLabel={en.controls.messagePlaceholder}
          returnKeyType="send"
          style={{ fontSize: 16 }}
        />
        <Button c={c} label={en.controls.send} onPress={submit} disabled={!draft.trim()} />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={presence === 'idle' ? en.controls.type : en.controls.interrupt}
        onPressIn={() => {
          setHolding(true)
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
        }}
        onPressOut={() => setHolding(false)}
        onPress={onLine}
      >
        <VoiceLine c={c} still={still} presence={presence} pressed={holding} />
      </Pressable>
      <Text accessibilityRole="text" style={[type.hint, { color: c.mutedForeground }]}>
        {presence === 'speaking' ? en.voice.speaking : presence === 'thinking' ? en.voice.thinking : en.status.typeForNow}
      </Text>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  room: { flex: 1, paddingHorizontal: 24 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  avatar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  initial: { fontFamily: 'Oxanium_600SemiBold', fontSize: 16 },
  stage: { flex: 1 },
  stageContent: { flexGrow: 1, justifyContent: 'flex-end', gap: 12, paddingTop: 24, paddingBottom: 16 },
  suggestions: { gap: 8, marginTop: 16 },
  card: { gap: 4, padding: 16, borderWidth: StyleSheet.hairlineWidth },
  compose: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
})
