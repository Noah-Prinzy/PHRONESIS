import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Haptics from 'expo-haptics'
import { en, takeSentences, ugx, whenInKampala, type Card, type Turn } from '@phronesis/shared'
import { api, authClient } from './backend'
import {
  Button,
  Captions,
  Field,
  Horizon,
  IconButton,
  KeyboardGlyph,
  Rise,
  Sentence,
  VoiceLine,
  Wordmark,
  type,
  useBottomInset,
  useHorizon,
  usePalette,
  useReducedMotion,
  type Palette,
  type Spoken,
} from './ui'
import { useVoice } from './voice'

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
 * Home on the phone: him, laid out as on the web. His greeting, then the conversation: you type, he
 * answers aloud, his words written as he says them, his light rising from the bottom of the screen
 * as he speaks. Today's conversation carries on where you left it.
 */
export function Home({ name, voiceId, fromOnboarding }: { name?: string; voiceId?: string; fromOnboarding?: boolean }) {
  const { c } = usePalette()
  const insets = useSafeAreaInsets()
  const bottom = useBottomInset()
  const still = useReducedMotion()
  const horizon = useHorizon()
  const [history, setHistory] = useState<Turn[]>([])
  const historyRef = useRef(history)
  const [restored, setRestored] = useState(0)
  // The greeting waits (briefly) to know whether you have a conversation from earlier today, so it
  // is written once, in the right words, rather than starting over when the answer comes.
  const [checked, setChecked] = useState(Boolean(fromOnboarding))
  const [spoken, setSpoken] = useState<Spoken[]>([])
  const [cards, setCards] = useState<Card[]>([])
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [typing, setTyping] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  const conversationId = useRef<string | null>(null)
  const input = useRef<TextInput>(null)
  const scroll = useRef<ScrollView>(null)
  useEffect(() => {
    historyRef.current = history
  })

  // Pick up where you left off today, so he remembers it.
  useEffect(() => {
    const giveUp = setTimeout(() => setChecked(true), 1500)
    api.me
      .conversation()
      .then(
        (saved) => {
          if (!saved || historyRef.current.length) return
          conversationId.current = saved.id
          setHistory(saved.turns)
          setRestored(saved.turns.length)
        },
        () => {}
      )
      .finally(() => {
        clearTimeout(giveUp)
        setChecked(true)
      })
    return () => clearTimeout(giveUp)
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
        for (const sentence of sentences) voice.say(sentence)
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
        setTyping(true)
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
    setTyping(false)
    void send(text)
  }

  // A tap on the line while he talks cuts him off; otherwise (until he can hear you) it opens typing.
  const onLine = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    if (voice.speaking || streaming) {
      inFlight.current?.abort()
      voice.stop()
      return
    }
    setTyping(true)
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
    <KeyboardAvoidingView behavior="padding" style={[styles.room, { backgroundColor: c.background }]}>
      <Horizon c={c} horizon={horizon} />

      <View style={[styles.header, { marginTop: insets.top + 12 }]}>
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
        // Kept at his newest words without gliding about.
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        accessibilityLiveRegion="polite"
      >
        {!checked ? null : !started ? (
          <>
            <Sentence key={hello} text={hello} ms={hello.length * 28} after={fromOnboarding ? 0 : 300} still={still} style={[type.hello, { color: c.foreground }]} />
            <Sentence key={ask} text={ask} ms={ask.length * 22} after={fromOnboarding ? 500 : 600 + hello.length * 28} still={still} style={[type.ask, { color: c.mutedForeground }]} />
            {error && <Text accessibilityRole="alert" style={[type.small, { color: c.destructive }]}>{error}</Text>}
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
            <Captions spoken={spoken} still={still} style={[type.caption, { color: c.foreground }]} />
            {error && (
              <Rise still={still}>
                <Text accessibilityRole="alert" style={[type.small, { color: c.destructive }]}>{error}</Text>
              </Rise>
            )}
          </>
        )}
      </ScrollView>

      {checked && !started && !typing && (
        // Offered once he's said hello, not before.
        <Rise delay={still ? 0 : fromOnboarding ? 1400 : 1100} still={still}>
          <View style={styles.suggestions}>
            {[en.suggestions.problem, en.suggestions.buy].map((s) => (
              <Button key={s} c={c} kind="outline" label={s} onPress={() => void send(s)} />
            ))}
          </View>
        </Rise>
      )}

      {typing && (
        <Rise still={still}>
          <View style={styles.compose}>
            <Field
              ref={input}
              c={c}
              autoFocus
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
        </Rise>
      )}

      <View style={[styles.footer, { paddingBottom: bottom + 16 }]}>
        <View style={styles.controls}>
          <IconButton c={c} label={en.controls.type} pressed={typing} onPress={() => setTyping((v) => !v)}>
            <KeyboardGlyph color={c.foreground} />
          </IconButton>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={presence === 'idle' ? en.controls.type : en.controls.interrupt}
            onPress={onLine}
            style={styles.line}
          >
            <VoiceLine c={c} still={still} presence={presence} level={voice.level} horizon={horizon} />
          </Pressable>
          {/* Where the camera will go; until then it keeps the line centred. */}
          <View style={styles.spacer} />
        </View>
        <Text accessibilityRole="text" style={[type.hint, { color: c.mutedForeground }]}>
          {presence === 'speaking' ? en.voice.speaking : presence === 'thinking' ? en.voice.thinking : en.status.typeForNow}
        </Text>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  room: { flex: 1, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, paddingHorizontal: 24 },
  avatar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  initial: { fontFamily: 'Oxanium_600SemiBold', fontSize: 16 },
  stage: { flex: 1 },
  stageContent: { flexGrow: 1, justifyContent: 'flex-end', gap: 16, paddingTop: 40, paddingBottom: 24, paddingHorizontal: 24 },
  suggestions: { gap: 8, paddingHorizontal: 16, paddingBottom: 20 },
  card: { gap: 4, padding: 16, borderWidth: StyleSheet.hairlineWidth },
  compose: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, paddingHorizontal: 16, paddingBottom: 16 },
  footer: { alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' },
  line: { flex: 1, height: 56, alignItems: 'center', justifyContent: 'center' },
  spacer: { width: 48, height: 48 },
})
