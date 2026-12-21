import { Asset } from 'expo-asset'
import * as FileSystem from 'expo-file-system'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import * as Network from 'expo-network'
import * as Notifications from 'expo-notifications'
import * as Sharing from 'expo-sharing'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'

/** Adresse de ton Django, sans "/" à la fin. À changer dans le fichier .env. */
const SITE_URL = (process.env.EXPO_PUBLIC_SITE_URL ?? '').replace(/\/+$/, '')
const MAP_URL = 'https://www.openstreetmap.org/export/embed.html'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
})

/** Demande l'autorisation et renvoie le jeton Expo de ce téléphone. */
async function getPushToken() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Avisos', importance: Notifications.AndroidImportance.HIGH, lightColor: '#009739',
    })
  }
  let { status } = await Notifications.getPermissionsAsync()
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status
  return status === 'granted' ? (await Notifications.getExpoPushTokenAsync()).data : null
}

export default function Index() {
  const insets = useSafeAreaInsets()
  const webView = useRef<WebView>(null)
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [online, setOnline] = useState(true)
  const [session, setSession] = useState(0) // changer cette clé recrée la WebView
  const canGoBack = useRef(false)
  const ready = useRef(false)
  const token = useRef<string | null>(null)
  const pendingUrl = useRef<string | null>(null)

  const send = useCallback((message: object) => {
    webView.current?.injectJavaScript(`window.postMessage(${JSON.stringify(JSON.stringify(message))}, '*'); true;`)
  }, [])

  /** Envoie ce qui attendait que React soit chargé. */
  const flush = useCallback(() => {
    if (!ready.current) return
    if (token.current) send({ type: 'PUSH_TOKEN', token: token.current })
    if (pendingUrl.current) send({ type: 'NAVIGATE', url: pendingUrl.current })
    pendingUrl.current = null
  }, [send])

  const load = useCallback(async () => {
    setError('')
    try {
      if (!SITE_URL) throw new Error('EXPO_PUBLIC_SITE_URL ausente no arquivo .env')
      const asset = await Asset.fromModule(require('../assets/webapp/index.html')).downloadAsync()
      setHtml(await FileSystem.readAsStringAsync(asset.localUri!))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro desconhecido')
    }
  }, [])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    Network.getNetworkStateAsync().then((s) => setOnline(s.isConnected !== false)).catch(() => {})
    const subscription = Network.addNetworkStateListener((s) => setOnline(s.isConnected !== false))
    return () => subscription.remove()
  }, [])

  // Notifications : jeton du téléphone, et ouverture de la bonne page quand on touche un aviso.
  useEffect(() => {
    getPushToken().then((value) => { token.current = value; flush() }).catch((e) => console.warn('Push indisponível:', e))
    const open = (response: Notifications.NotificationResponse | null) => {
      const url = response?.notification.request.content.data?.url
      if (typeof url !== 'string' || !url.startsWith('/')) return
      pendingUrl.current = url
      flush()
    }
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => {}) // application fermée
    const subscription = Notifications.addNotificationResponseReceivedListener(open)
    return () => subscription.remove()
  }, [flush])

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack.current) return false // première page : on quitte l'application
      webView.current?.injectJavaScript('window.history.back(); true;')
      return true
    })
    return () => subscription.remove()
  }, [])

  const openOutside = (url: string) => {
    if (/^(https?|tel|mailto|sms|whatsapp):/i.test(url)) {
      Linking.openURL(url).catch(() => Alert.alert('Não foi possível abrir', 'Nenhum aplicativo compatível neste celular.'))
    }
  }

  /** La WebView ne garde que VanGo. Mercado Pago, cartes, téléphone... s'ouvrent dans leur application. */
  const shouldLoad = ({ url, isTopFrame }: { url: string; isTopFrame?: boolean }) => {
    if (isTopFrame === false || /^(about|blob|data):/i.test(url) || url.startsWith(MAP_URL)) return true
    if (url === SITE_URL || url === `${SITE_URL}/`) return true
    if (url.startsWith(`${SITE_URL}/`)) {
      const path = url.slice(SITE_URL.length)
      if (path.startsWith('/admin/')) openOutside(url)
      else send({ type: 'NAVIGATE', url: path })
    } else openOutside(url)
    return false
  }

  const onMessage = async ({ nativeEvent }: WebViewMessageEvent) => {
    try {
      const message = JSON.parse(nativeEvent.data)
      if (message.type === 'READY') {
        ready.current = true
        flush()
      } else if (message.type === 'KEEP_AWAKE') {
        if (message.enabled) await activateKeepAwakeAsync('gps')
        else await deactivateKeepAwake('gps')
      } else if (message.type === 'DOWNLOAD_FILE') {
        const name = String(message.filename).replace(/[^\p{L}\p{N}._-]+/gu, '-')
        const uri = FileSystem.cacheDirectory + name
        await FileSystem.writeAsStringAsync(uri, message.base64, { encoding: FileSystem.EncodingType.Base64 })
        await Sharing.shareAsync(uri, { mimeType: message.mimeType })
      }
    } catch (e) {
      console.warn('Mensagem da WebView:', e)
      Alert.alert('Não foi possível concluir', 'Tente novamente.')
    }
  }

  /** Android peut fermer la WebView quand il manque de mémoire. */
  const restart = () => {
    ready.current = false
    canGoBack.current = false
    setSession((n) => n + 1)
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <StatusBar style="dark" />
      {!online && <Text style={styles.offline}>Sem conexão com a internet</Text>}
      {error ? (
        <View style={styles.center}>
          <Text style={styles.title}>Não foi possível abrir o VanGo</Text>
          <Text style={styles.text}>{error}</Text>
          <Pressable style={styles.button} onPress={load}><Text style={styles.buttonText}>Tentar novamente</Text></Pressable>
        </View>
      ) : !html ? (
        <View style={styles.center}><ActivityIndicator size="large" color="#009739" /></View>
      ) : (
        <WebView
          key={session}
          ref={webView}
          style={styles.web}
          // baseUrl : la page se comporte comme si elle venait du site (GPS, caméra, API et session fonctionnent).
          source={{ html, baseUrl: `${SITE_URL}/` }}
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={shouldLoad}
          setSupportMultipleWindows={false}
          onNavigationStateChange={(state) => { canGoBack.current = state.canGoBack }}
          onMessage={onMessage}
          domStorageEnabled
          geolocationEnabled
          mediaCapturePermissionGrantType="grant"
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          bounces={false}
          overScrollMode="never"
          webviewDebuggingEnabled={__DEV__}
          onRenderProcessGone={restart}
          onContentProcessDidTerminate={restart}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  web: { flex: 1, backgroundColor: '#f5f7fb' },
  offline: { backgroundColor: '#fff4d6', color: '#5e4200', textAlign: 'center', paddingVertical: 8, fontSize: 13, fontWeight: '600' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 18, fontWeight: '700', color: '#0d1b3d', textAlign: 'center' },
  text: { fontSize: 14, color: '#6b7590', textAlign: 'center' },
  button: { backgroundColor: '#009739', borderRadius: 8, paddingHorizontal: 20, paddingVertical: 12 },
  buttonText: { color: '#fff', fontWeight: '700' },
})
