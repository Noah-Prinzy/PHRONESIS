import { useCallback, useEffect, useState } from 'react'
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { en, firstName, toInternational } from '@phronesis/shared'
import { api, authClient, backendUrl, withSession } from './backend'
import { Button, Captions, Field, Horizon, Rise, VoiceLine, Wordmark, type, useBottomInset, useHorizon, usePalette, useReducedMotion, type Spoken } from './ui'
import { useVoice } from './voice'

const t = en.onboarding

type Step = 'name' | 'email' | 'code' | 'phone'

/** Better Auth's error codes, in his words (as on the web). */
function explain(error: { code?: string; status?: number }): string {
  const code = error.code ?? ''
  if (!error.status) return t.errors.unreachable
  if (code.includes('TOO_MANY') || error.status === 429) return t.errors.tooMany
  if (code.includes('EMAIL')) return t.errors.email
  if (code.includes('OTP') || code.includes('CODE')) return t.errors.code
  return t.errors.unreachable
}

/**
 * Onboarding on the phone: he asks your name, then for your email and the code he sends, then your
 * number (or later). One question at a time, said aloud and written as he says it, your answer rising
 * in under it once he's asked. `signedIn` skips to the number for someone already signed in.
 */
export function Onboarding({ signedIn, onDone }: { signedIn?: string; onDone: (name: string, later: boolean) => void }) {
  const { c } = usePalette()
  const insets = useSafeAreaInsets()
  const bottom = useBottomInset()
  const still = useReducedMotion()
  const [step, setStep] = useState<Step>(signedIn ? 'phone' : 'name')
  // What he says at this step, so a tap on the line can show it all at once.
  const [said, setSaid] = useState<string[]>(() =>
    signedIn
      ? [t.askPhone(signedIn)]
      : [en.greeting[new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'], t.intro, t.askName]
  )
  const [lines, setLines] = useState<Spoken[]>([])
  // How much of it he has said: lines can be voiced together, so it's counted in characters.
  const [heard, setHeard] = useState(0)
  const horizon = useHorizon()
  const [skipped, setSkipped] = useState(false)
  const [name, setName] = useState(signedIn ?? '')
  const [email, setEmail] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [demo, setDemo] = useState(false)

  const voice = useVoice(
    useCallback((text: string, ms: number) => {
      setLines((l) => [...l, { id: Date.now() + Math.random(), text, ms }].slice(-3))
      setHeard((n) => n + text.length)
    }, [])
  )
  const { say, stop } = voice

  // He speaks as he arrives at each step; your answer appears once he has asked.
  const ask = useCallback(
    (next: Step, said: string[]) => {
      stop()
      setLines([])
      setHeard(0)
      setSkipped(false)
      setError(null)
      setDraft('')
      setStep(next)
      setSaid(said)
      said.forEach(say)
    },
    [say, stop]
  )
  // His first lines, as you arrive.
  useEffect(() => {
    said.forEach(say)
    return stop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Once he has said it all (or you skipped ahead), you answer.
  const asked = skipped || (!voice.speaking && heard >= said.reduce((n, line) => n + line.length, 0))

  // In demo mode codes aren't sent anywhere; say so on the code step.
  useEffect(() => {
    withSession(`${backendUrl}/auth-config`)
      .then((r) => r.json() as Promise<{ email?: boolean }>)
      .then((cfg) => setDemo(!cfg.email), () => {})
  }, [])

  const submit = async () => {
    const value = draft.trim()
    if (!value || busy) return
    setError(null)
    if (step === 'name') {
      const first = firstName(value)
      setName(first)
      return ask('email', [t.askEmail])
    }
    if (step === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setError(t.errors.email)
      setBusy(true)
      const { error } = await authClient.emailOtp.sendVerificationOtp({ email: value, type: 'sign-in' })
      setBusy(false)
      if (error) return setError(explain(error))
      setEmail(value)
      return ask('code', [t.askCode(value)])
    }
    if (step === 'code') {
      setBusy(true)
      const { data, error } = await authClient.signIn.emailOtp({ email, otp: value, name })
      setBusy(false)
      if (error || !data) return setError(error ? explain(error) : t.errors.unreachable)
      const known = firstName(data.user.name) || name
      setName(known)
      const phone = (data.user as { phoneNumber?: string | null }).phoneNumber
      if (phone) return finish(known, false)
      return ask('phone', [t.askPhoneAgain])
    }
    if (step === 'phone') {
      const number = toInternational(value)
      if (!number) return setError(t.errors.phone)
      setBusy(true)
      const saved = await api.me.savePhone(number)
      setBusy(false)
      if (saved !== 'saved') return setError(saved === 'taken' ? t.errors.taken : t.errors.unreachable)
      return finish(name, false)
    }
  }

  const finish = (who: string, later: boolean) => {
    stop()
    onDone(who, later)
  }

  const field = {
    name: { label: t.namePlaceholder, placeholder: t.namePlaceholder, go: t.next, keyboard: 'default', auto: 'given-name' },
    email: { label: t.emailLabel, placeholder: t.emailPlaceholder, go: t.sendCode, keyboard: 'email-address', auto: 'email' },
    code: { label: t.codeLabel, placeholder: t.codePlaceholder, go: t.confirm, keyboard: 'number-pad', auto: 'one-time-code' },
    phone: { label: t.phoneLabel, placeholder: t.phonePlaceholder, go: t.save, keyboard: 'phone-pad', auto: 'tel' },
  } as const
  const f = field[step]
  const skip = () => {
    if (asked) return
    stop()
    setLines(said.slice(-3).map((text, i) => ({ id: Date.now() + i, text, ms: 0 })))
    setSkipped(true)
  }

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.room, { backgroundColor: c.background, paddingTop: insets.top + 16, paddingBottom: bottom + 16 }]}
    >
      <Horizon c={c} horizon={horizon} />
      <View style={styles.header}>
        <Wordmark c={c} />
      </View>

      <View style={styles.stage}>
        <Captions spoken={lines} still={still} style={[type.caption, { color: c.foreground }]} />

        {asked && (
          <Rise still={still}>
            <View style={styles.answer}>
              <View style={styles.row}>
                {step === 'phone' && <Text style={[type.ask, styles.prefix, { color: c.mutedForeground, borderColor: c.input }]}>+256</Text>}
                <Field
                  key={step}
                  c={c}
                  autoFocus
                  value={draft}
                  onChangeText={(v) => {
                    setDraft(step === 'code' ? v.replace(/\D/g, '').slice(0, 6) : v)
                    setError(null)
                  }}
                  onSubmitEditing={() => void submit()}
                  accessibilityLabel={f.label}
                  placeholder={f.placeholder}
                  keyboardType={f.keyboard}
                  autoComplete={f.auto}
                  autoCapitalize={step === 'name' ? 'words' : 'none'}
                  returnKeyType="go"
                />
              </View>
              <Button c={c} label={f.go} onPress={() => void submit()} busy={busy} disabled={!draft.trim()} />
              {error && (
                <Rise still={still}>
                  <Text accessibilityRole="alert" style={[type.small, { color: c.destructive }]}>
                    {error}
                  </Text>
                </Rise>
              )}
              {step === 'code' && !error && (
                <Text style={[type.small, { color: c.mutedForeground }]}>{demo ? t.demoHint : t.codeHint}</Text>
              )}
              {step === 'code' && <Button c={c} kind="quiet" label={t.changeEmail} onPress={() => ask('email', [t.askEmail])} />}
              {step === 'phone' && <Button c={c} kind="quiet" label={t.later} onPress={() => finish(name, true)} />}
            </View>
          </Rise>
        )}
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel={en.controls.interrupt} onPress={skip} style={styles.line}>
        <VoiceLine c={c} still={still} presence={voice.speaking ? 'speaking' : busy ? 'thinking' : 'idle'} level={voice.level} horizon={horizon} />
      </Pressable>
      <Text style={[type.hint, { color: c.mutedForeground }]}>{voice.speaking ? en.voice.skip : ' '}</Text>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  room: { flex: 1, paddingHorizontal: 24, overflow: 'hidden' },
  line: { height: 56, alignItems: 'center', justifyContent: 'center' },
  header: { minHeight: 44, justifyContent: 'center' },
  stage: { flex: 1, justifyContent: 'flex-end', gap: 12, paddingBottom: 16 },
  answer: { gap: 12, marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  prefix: { minHeight: 48, textAlignVertical: 'center', borderBottomWidth: 1, paddingVertical: 10 },
})
