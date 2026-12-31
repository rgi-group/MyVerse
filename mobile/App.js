import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, BackHandler, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { useAssets } from 'expo-asset'
import { useKeepAwake } from 'expo-keep-awake'
import * as Speech from 'expo-speech'
import Storage from 'expo-sqlite/kv-store'
import { baseAddress, pageHost, samePage } from './lib/address'
import { question, passes } from './lib/gate'
import { hear, kept, message, missed, put, start } from './lib/pages'

const BASE_KEY = 'app-base' // the base station's address, when a grown-up has given one
const NIGHT = '#0d0a14', ORANGE = '#ff5a36', YELLOW = '#ffc933', PAPER = '#fff8ea'

// The adventure as the app has kept it. Read once, then kept up to date as the pages save.
function readSaved() {
  const saved = {}
  try {
    for (const k of Storage.getAllKeysSync()) if (/^myverse-/.test(k)) { const v = Storage.getItemSync(k); if (v !== null) saved[k] = v }
  } catch { /* nothing kept yet, or it cannot be read: the page then starts from its own copy */ }
  return saved
}
const readBase = () => { try { return baseAddress(Storage.getItemSync(BASE_KEY)) } catch { return null } }

export default function App() {
  return <SafeAreaProvider><Shell /></SafeAreaProvider>
}

function Shell() {
  useKeepAwake()
  const [assets] = useAssets([require('./assets/web/game.html'), require('./assets/web/companion.html')])
  const saved = useRef(null)
  if (saved.current === null) saved.current = readSaved()
  const [base, setBase] = useState(readBase)
  const [found, setFound] = useState(true) // false once the base station did not answer
  const [screen, setScreen] = useState('game') // game, gate, grownups, robot
  const [again, setAgain] = useState(0) // counts up to load the pages afresh
  const game = useRef(null), companion = useRef(null)

  const remote = !!base && found
  const own = useMemo(() => (assets ?? []).map((a) => a.localUri).filter(Boolean), [assets])
  const pages = remote ? { game: `http://${pageHost(base)}/`, companion: `http://${pageHost(base)}/companion.html` } : { game: own[0], companion: own[1] }

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s !== 'active') Speech.stop() })
    return () => sub.remove()
  }, [])
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'game') return false
      setScreen(screen === 'robot' ? 'grownups' : 'game')
      return true
    })
    return () => sub.remove()
  }, [screen])

  // Saves the app's storage would not take. They are tried again, and the pages are told, so that
  // a page's newer copy is not replaced by the app's older one at the next start.
  const waiting = useRef(new Map())
  const [unsaved, setUnsaved] = useState(false)
  const [stuck, setStuck] = useState(false) // the kept adventure would not go into a page: play waits
  const everyPage = (code) => { for (const r of [game, companion]) r.current?.injectJavaScript(code) }
  const keep = useCallback((k, v) => {
    try {
      v === null ? Storage.removeItemSync(k) : Storage.setItemSync(k, v)
      // Told every time: a page may still hold a note of a save missed before the app last started.
      waiting.current.delete(k)
      everyPage(kept(k))
    } catch {
      if (!waiting.current.has(k)) everyPage(missed(k))
      waiting.current.set(k, v)
    }
    setUnsaved(waiting.current.size > 0)
  }, [])
  useEffect(() => {
    if (!unsaved) return undefined
    const t = setInterval(() => { for (const [k, v] of [...waiting.current]) keep(k, v) }, 5000)
    return () => clearInterval(t)
  }, [unsaved, keep])

  const restarts = useRef(0) // how often a page was started again because the kept adventure did not reach it
  const onMessage = useCallback((from, e) => {
    const m = message(e.nativeEvent.data, { remote })
    if (!m) return
    const mine = (from === 'game' ? game : companion).current, other = (from === 'game' ? companion : game).current
    if (m.t === 'say') {
      Speech.stop()
      if (m.text) Speech.speak(m.text, { language: 'en', pitch: 1.4, rate: 0.95 })
    } else if (m.t === 'grownups') {
      if (from === 'game') setScreen('gate')
    } else if (m.t === 'save') {
      if (m.v === null) delete saved.current[m.k]
      else saved.current[m.k] = m.v
      keep(m.k, m.v)
      other?.injectJavaScript(put(m.k, m.v))
    } else if (m.t === 'cast') other?.injectJavaScript(hear(m.name, m.data))
    else if (m.t === 'ready') {
      // What was saved while this page was starting, and what the app still has to keep.
      restarts.current = 0
      for (const [k, v] of Object.entries(saved.current)) mine?.injectJavaScript(put(k, v))
      for (const k of waiting.current.keys()) mine?.injectJavaScript(missed(k))
    } else if (m.t === 'norestore') {
      // The page does not hold the kept adventure, and saves nothing to the app. Start it again, twice at most, then stop play and ask.
      if (restarts.current++ < 2) setAgain((n) => n + 1)
      else setStuck(true)
    }
  }, [remote, keep])

  // Only the app's own pages and the chosen base station are ever shown. The grown-up screen's
  // link back to the game closes that screen instead of loading the game a second time.
  const guard = useCallback((from, req) => {
    if (req.isTopFrame === false) return false
    if (from === 'companion' && !samePage(req.url, pages.companion) && /\/(index\.html)?$/.test(req.url.split(/[?#]/)[0])) { setScreen('game'); return false }
    return samePage(req.url, pages[from])
  }, [pages.game, pages.companion])

  if (!pages.game) return <View style={styles.fill}><StatusBar hidden /></View>

  const page = (name, ref, extra) => (
    <WebView
      ref={ref}
      key={`${name}-${remote ? base : 'own'}-${again}`}
      source={{ uri: pages[name] }}
      style={styles.fill}
      containerStyle={styles.fill}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(req) => guard(name, req)}
      onMessage={(e) => onMessage(name, e)}
      injectedJavaScriptObject={remote ? undefined : { saved: saved.current }}
      injectedJavaScriptBeforeContentLoaded={remote ? 'true;' : start(saved.current)}
      // The base station did not answer: play on with the adventure kept here.
      onError={() => { if (remote) setFound(false) }}
      onHttpError={() => { if (remote) setFound(false) }}
      // The device stopped the page to free memory: start it again from what was saved.
      onContentProcessDidTerminate={() => setAgain((n) => n + 1)}
      onRenderProcessGone={() => setAgain((n) => n + 1)}
      javaScriptEnabled
      domStorageEnabled
      allowFileAccess
      allowingReadAccessToURL={remote ? undefined : pages[name]}
      mediaPlaybackRequiresUserAction={false}
      allowsInlineMediaPlayback
      allowsBackForwardNavigationGestures={false}
      allowsLinkPreview={false}
      dataDetectorTypes="none"
      bounces={false}
      overScrollMode="never"
      pullToRefreshEnabled={false}
      setSupportMultipleWindows={false}
      setBuiltInZoomControls={false}
      textZoom={100}
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustContentInsets={false}
      autoManageStatusBarEnabled={false}
      webviewDebuggingEnabled={__DEV__}
      {...extra}
    />
  )

  return (
    <View style={styles.fill}>
      <StatusBar hidden />
      {page('game', game, { scrollEnabled: false })}
      {!!base && !found && screen === 'game' && (
        <SafeAreaView style={styles.notice} pointerEvents="box-none">
          <Pressable style={styles.noticeBox} onPress={() => { setFound(true); setAgain((n) => n + 1) }} accessibilityRole="button">
            <Text style={styles.noticeText}>Nova's base station did not answer. Playing without the robot. Tap to try again.</Text>
          </Pressable>
        </SafeAreaView>
      )}
      {unsaved && screen === 'game' && (
        <SafeAreaView style={styles.notice} pointerEvents="none">
          <View style={styles.noticeBox}><Text style={styles.noticeText}>The app could not save the adventure just now. It keeps trying. Ask a grown-up to check that the device has free space.</Text></View>
        </SafeAreaView>
      )}
      {screen === 'gate' && <Gate onPass={() => setScreen('grownups')} onBack={() => setScreen('game')} />}
      {(screen === 'grownups' || screen === 'robot') && (
        <SafeAreaView style={styles.cover}>
          <View style={styles.bar}>
            <Button text="Back to the game" onPress={() => setScreen('game')} />
            <Button text="Robot" quiet onPress={() => setScreen('robot')} />
          </View>
          {page('companion', companion)}
          {screen === 'robot' && (
            <Robot
              base={base}
              found={found}
              onBack={() => setScreen('grownups')}
              onSet={(next) => {
                try { next ? Storage.setItemSync(BASE_KEY, next) : Storage.removeItemSync(BASE_KEY) } catch { /* then it is asked for again next time */ }
                setBase(next); setFound(true); setAgain((n) => n + 1); setScreen('grownups')
              }}
            />
          )}
        </SafeAreaView>
      )}
      {/* Last, so that it lies over every other screen. */}
      {stuck && (
        <SafeAreaView style={[StyleSheet.absoluteFill, styles.stuck]}>
          <Text style={styles.stuckText}>Nova could not open your saved adventure. It is still safe in the app. Ask a grown-up to check that the device has free space, then try again.</Text>
          <Pressable style={styles.noticeBox} onPress={() => { restarts.current = 0; setStuck(false); setAgain((n) => n + 1) }} accessibilityRole="button">
            <Text style={styles.noticeText}>Try again</Text>
          </Pressable>
        </SafeAreaView>
      )}
    </View>
  )
}

function Button({ text, onPress, quiet }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.button, quiet && styles.quiet, pressed && styles.pressed]}>
      <Text style={styles.buttonText}>{text}</Text>
    </Pressable>
  )
}

function Gate({ onPass, onBack }) {
  const [q, setQ] = useState(question)
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState(false)
  const check = () => {
    if (passes(q, typed)) return onPass()
    setWrong(true); setTyped(''); setQ(question())
  }
  return (
    <SafeAreaView style={[styles.cover, styles.centre]}>
      <View style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">For grown-ups</Text>
        <Text style={styles.words}>{wrong ? 'That was not it. Here is another one.' : 'Please ask a grown-up to answer this.'}</Text>
        <Text style={styles.sum}>{q.words} = ?</Text>
        <TextInput
          style={styles.input} value={typed} onChangeText={setTyped} onSubmitEditing={check}
          keyboardType="number-pad" inputMode="numeric" maxLength={4} autoFocus returnKeyType="done" accessibilityLabel={`What is ${q.words}?`}
        />
        <View style={styles.row}>
          <Button text="Back to the game" quiet onPress={onBack} />
          <Button text="Open" onPress={check} />
        </View>
      </View>
    </SafeAreaView>
  )
}

function Robot({ base, found, onBack, onSet }) {
  const [typed, setTyped] = useState(base ?? '')
  const [bad, setBad] = useState(false)
  const save = () => {
    const next = baseAddress(typed)
    if (!next) return setBad(true)
    onSet(next)
  }
  return (
    <View style={[StyleSheet.absoluteFill, styles.centre, styles.shade]}>
      <View style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">Nova the robot</Text>
        <Text style={styles.words}>
          If you have built Nova, type the address its base station shows when it starts. The game and the adventure then live on the base station.
        </Text>
        <TextInput
          style={styles.input} value={typed} onChangeText={(t) => { setTyped(t); setBad(false) }} onSubmitEditing={save}
          placeholder="192.168.1.20:8080" placeholderTextColor="#9a8fa8" autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="done"
          accessibilityLabel="Base station address"
        />
        {bad && <Text style={styles.warn}>That is not an address on a home network. It looks like 192.168.1.20:8080 or nova.local:8080.</Text>}
        {!!base && !found && <Text style={styles.warn}>The base station at {base} did not answer last time.</Text>}
        <View style={styles.row}>
          <Button text="Back" quiet onPress={onBack} />
          {!!base && <Button text="Play without the robot" quiet onPress={() => onSet(null)} />}
          <Button text="Save" onPress={save} />
        </View>
      </View>
    </View>
  )
}

const round = Platform.select({ ios: 'ui-rounded', default: undefined })
const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: NIGHT },
  cover: { ...StyleSheet.absoluteFill, backgroundColor: NIGHT },
  centre: { alignItems: 'center', justifyContent: 'center', padding: 16 },
  shade: { backgroundColor: 'rgba(13,10,20,0.92)' },
  bar: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 8 },
  card: { width: '100%', maxWidth: 460, backgroundColor: PAPER, borderRadius: 24, padding: 20, gap: 12 },
  title: { fontFamily: round, fontSize: 26, fontWeight: '800', color: '#241a2e' },
  words: { fontFamily: round, fontSize: 17, lineHeight: 24, color: '#3b3047' },
  sum: { fontFamily: round, fontSize: 34, fontWeight: '800', color: '#241a2e', textAlign: 'center' },
  warn: { fontFamily: round, fontSize: 16, lineHeight: 22, color: '#a3260f' },
  input: { fontFamily: round, fontSize: 22, minHeight: 52, borderRadius: 14, borderWidth: 3, borderColor: '#241a2e', backgroundColor: '#fff', color: '#241a2e', paddingHorizontal: 14 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10 },
  button: { minHeight: 48, minWidth: 48, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 24, backgroundColor: YELLOW, borderWidth: 3, borderColor: '#241a2e' },
  quiet: { backgroundColor: '#fff' },
  pressed: { opacity: 0.7 },
  buttonText: { fontFamily: round, fontSize: 18, fontWeight: '800', color: '#241a2e' },
  notice: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', padding: 12 },
  noticeBox: { maxWidth: 520, backgroundColor: ORANGE, borderRadius: 18, borderWidth: 3, borderColor: '#241a2e', paddingHorizontal: 16, paddingVertical: 10 },
  stuck: { backgroundColor: '#0b0d24', alignItems: 'center', justifyContent: 'center', padding: 24, gap: 20 },
  stuckText: { maxWidth: 520, fontFamily: round, fontSize: 20, lineHeight: 28, fontWeight: '700', color: '#fff', textAlign: 'center' },
  noticeText: { fontFamily: round, fontSize: 16, lineHeight: 22, fontWeight: '700', color: '#241a2e' },
})
