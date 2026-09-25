import { useEffect, useState } from 'react'
import { StatusBar } from 'expo-status-bar'
import { StyleSheet, Text, View, useColorScheme } from 'react-native'
import { colors, createApi, en, type Health } from '@phronesis/shared'

// A placeholder until the real screens exist: proves the phone reaches the
// backend, and the backend reaches the database and the engine.
const api = createApi(process.env.EXPO_PUBLIC_BACKEND_URL ?? 'http://localhost:4000')

export default function App() {
  const c = colors[useColorScheme() === 'light' ? 'light' : 'dark']
  const [health, setHealth] = useState<Health | null>(null)

  useEffect(() => {
    api.health().then(setHealth, () => setHealth(null))
  }, [])

  const rows: [string, string][] = [
    [en.status.backend, health ? 'ok' : 'down'],
    [en.status.database, health?.database ?? 'unknown'],
    [en.status.engine, health?.engine ?? 'unknown'],
  ]

  return (
    <View style={[styles.screen, { backgroundColor: c.background }]}>
      <Text style={[styles.title, { color: c.brand }]}>{en.status.title.toUpperCase()}</Text>
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
        {rows.map(([name, state]) => (
          <View key={name} style={[styles.row, { borderColor: c.border }]}>
            <Text style={{ color: c.mutedForeground, fontSize: 14 }}>{name}</Text>
            <Text style={[styles.badge, { color: state === 'ok' ? c.brand : c.destructive }]}>
              {state.toUpperCase()}
            </Text>
          </View>
        ))}
      </View>
      <StatusBar style="auto" />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', padding: 24, gap: 24 },
  title: { fontSize: 13, fontWeight: '600', letterSpacing: 2.3 },
  // Sera: square corners.
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 0 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  badge: { fontSize: 10, fontWeight: '600', letterSpacing: 1 },
})
