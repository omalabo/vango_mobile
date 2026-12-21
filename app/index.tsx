import React, { useState, useEffect, useRef } from 'react'
import {
  StyleSheet,
  View,
  StatusBar,
  Platform,
  BackHandler,
  ActivityIndicator,
  Text,
  AppState,
  Alert
} from 'react-native'
import { WebView } from 'react-native-webview'
import * as FileSystem from 'expo-file-system'
import * as Network from 'expo-network'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Asset } from 'expo-asset'
import * as Notifications from 'expo-notifications'
import * as Sharing from 'expo-sharing'
import * as MediaLibrary from 'expo-media-library'
import Constants from 'expo-constants'
// 🆕 AJOUT CRUCIAL : Empêche Android de couper le micro/vidéo en arrière-plan
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { Linking } from 'react-native'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

const API_BASE_URL = 'https://api.sabil-al-ilm.org/api'
const LIVEKIT_DOMAIN = 'live.sabil-al-ilm.org'
const RELOAD_AFTER_BACKGROUND_MS = 5 * 60 * 1000
const isExpoGo = Constants.appOwnership === 'expo'

export default function Index() {
  const insets = useSafeAreaInsets()
  const webViewRef = useRef<WebView>(null)
  const [isOnline, setIsOnline] = useState(true)
  const [htmlContent, setHtmlContent] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const navigationHistory = useRef<string[]>([])
  const currentIndex = useRef(-1)

  const expoPushTokenRef = useRef<string | null>(null)
  const webviewReadyRef = useRef(false)
  const tokenSentRef = useRef(false)
  
  // 🆕 États pour protéger le partage d'écran
  const isSharingRef = useRef(false)
  const backgroundedAt = useRef<number | null>(null)
  const shareNotifId = useRef<string | null>(null)

  const sendToWeb = (obj: object) => {
    webViewRef.current?.injectJavaScript(
      `window.postMessage(${JSON.stringify(JSON.stringify(obj))}, '*'); true;`
    )
  }

  const trySendTokenToWeb = () => {
    if (tokenSentRef.current) return
    if (!expoPushTokenRef.current || !webviewReadyRef.current) return
    webViewRef.current?.injectJavaScript(`
      window.postMessage(JSON.stringify({ type: 'EXPO_TOKEN', token: '${expoPushTokenRef.current}' }), '*');
      true;
    `)
    tokenSentRef.current = true
  }

  useEffect(() => {
    const checkNetwork = async () => {
      try {
        const networkState = await Network.getNetworkStateAsync()
        setIsOnline(networkState.isConnected ?? false)
      } catch (err) {
        setIsOnline(false)
      }
    }
    checkNetwork()
    const subscription = Network.addNetworkStateListener((state) => {
      setIsOnline(state.isConnected ?? false)
    })
    return () => subscription.remove()
  }, [])

  // 🛡️ GESTION APP STATE BLINDÉE : Ne recharge JAMAIS la WebView pendant un partage
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'background') {
        backgroundedAt.current = Date.now()
      }
      if (nextAppState === 'active') {
        const away = backgroundedAt.current ? Date.now() - backgroundedAt.current : 0
        backgroundedAt.current = null
        
        // 🚨 NE RECHARGE QUE SI on ne partage pas ET qu'on est parti longtemps
        if (!isSharingRef.current && away > RELOAD_AFTER_BACKGROUND_MS) {
          webViewRef.current?.reload()
        }
      }
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    const loadLocalWebApp = async () => {
      try {
        const asset = Asset.fromModule(require('../assets/webapp/index.html'))
        if (!asset.localUri) {
          await asset.downloadAsync()
        }
        if (!asset.localUri) {
          throw new Error('Impossible de récupérer le chemin local du fichier HTML')
        }
        const htmlString = await FileSystem.readAsStringAsync(asset.localUri)
        setHtmlContent(htmlString)
      } catch (err) {
        console.error('Erreur chargement HTML local:', err)
        setError("Impossible de charger l'application. Vérifiez que le fichier index.html est bien dans assets/webapp/")
      }
    }
    loadLocalWebApp()
  }, [])

  useEffect(() => {
    registerForPushNotificationsAsync()
    const subscription = Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data
      if (data && data.url) {
        webViewRef.current?.injectJavaScript(`window.postMessage(JSON.stringify({ type: 'NAVIGATE', url: '${data.url}' }), '*'); true;`)
      }
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    if (Platform.OS === 'android') {
      Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#c0afdf',
      })
    }
  }, [])

  const registerForPushNotificationsAsync = async () => {
    try {
      const { status: existingStatus } = await Notifications.getPermissionsAsync()
      let finalStatus = existingStatus
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync()
        finalStatus = status
      }
      if (finalStatus !== 'granted') return

      const tokenData = await Notifications.getExpoPushTokenAsync()
      expoPushTokenRef.current = tokenData.data
      trySendTokenToWeb()
    } catch (error) {
      console.error('Erreur configuration notifications:', error)
    }
  }

  useEffect(() => {
    if (Platform.OS !== 'android') return
    const handleBackPress = () => {
      if (webViewRef.current && navigationHistory.current.length > 1) {
        webViewRef.current.goBack()
        return true
      }
      return false
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', handleBackPress)
    return () => sub.remove()
  }, [])

  /* const shouldStartLoadWithRequest = (navState: { url: string }): boolean => {
    const url = navState.url
    if (url.startsWith('file://') || url.startsWith('http://localhost')) return true
    try {
      const apiHostname = new URL(API_BASE_URL).hostname
      if (url.includes(apiHostname)) return true
    } catch {}
    if (url.startsWith('wss://') && url.includes(LIVEKIT_DOMAIN)) return true
    return false
  } */

  const shouldStartLoadWithRequest = (navState: { url: string; isTopFrame?: boolean }): boolean => {
  const url = navState.url

    // 📧 E-mail, téléphone, SMS, WhatsApp → ouvre l'application du téléphone
    if (/^(mailto:|tel:|sms:|whatsapp:)/i.test(url)) {
      Linking.openURL(url).catch(() => {
        Alert.alert('Impossible d\'ouvrir', 'Aucune application compatible n\'a été trouvée sur ce téléphone.')
      })
      return false // la WebView ne tente pas de charger ce lien elle-même
    }

    if (url.startsWith('file://') || url.startsWith('http://localhost')) return true
    try {
      const apiHostname = new URL(API_BASE_URL).hostname
      if (url.includes(apiHostname)) return true
    } catch {}
    if (url.startsWith('wss://') && url.includes(LIVEKIT_DOMAIN)) return true
    return false
  }


  const onNavigationStateChange = (navState: any) => {
    const { url } = navState
    if (navState.loading) {
      navigationHistory.current = navigationHistory.current.slice(0, currentIndex.current + 1)
      navigationHistory.current.push(url)
      currentIndex.current = navigationHistory.current.length - 1
    }
  }

  const injectedJavaScript = `(function() { const originalFetch = window.fetch; window.fetch = function(...args) { const url = args[0]; const options = args[1] || {}; const method = (options.method || 'GET').toUpperCase(); if (method === 'GET') { return originalFetch.apply(this, args) .then(response => { if (response.ok) { response.clone().json().then(data => { try { localStorage.setItem('cache:' + url, JSON.stringify({ data, timestamp: Date.now() })); } catch (e) {} }).catch(() => {}); } return response; }) .catch(error => { try { const cached = localStorage.getItem('cache:' + url); if (cached) { const { data, timestamp } = JSON.parse(cached); if (Date.now() - timestamp < 24 * 60 * 60 * 1000) { return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }); } } } catch (e) {} throw error; }); } return originalFetch.apply(this, args); }; window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'loaded' })); })(); true;`

  // 🆕 Fin du partage : réinitialise l'état, retire la notification, prévient le web
  const stopShareUI = async () => {
    isSharingRef.current = false
    if (shareNotifId.current) {
      await Notifications.dismissNotificationAsync(shareNotifId.current).catch(() => {})
      shareNotifId.current = null
    }
    // 🛡️ Libère le verrou de maintien d'éveil
    await deactivateKeepAwake().catch(() => {})
    sendToWeb({ type: 'SCREEN_SHARE_STOPPED' })
  }

  // 🛡️ GESTION DU PARTAGE D'ÉCRAN AVEC KEEP-AWAKE (Import dynamique)
  const handleScreenShareRequest = async (data: any) => {
    if (isExpoGo) {
      Alert.alert(
        'Mode Développement Requis',
        'Le partage d\'écran natif ne fonctionne pas dans Expo Go.\n\n' +
        'Pour tester cette fonctionnalité, tu dois créer un Development Build :\n' +
        'npx expo run:android  (ou eas build)'
      )
      sendToWeb({ type: 'SCREEN_SHARE_RESULT', success: false })
      return
    }

    try {
      console.log('📦 [Index] Chargement dynamique du module natif...')
      const { startNativeScreenShare, stopNativeScreenShare } = await import('./ScreenShareManager')
      
      if (data.type === 'START_SCREEN_SHARE') {
        console.log('🚀 [Index] Lancement de startNativeScreenShare...')
        
        // 🛡️ 1. Active le maintien d'éveil AVANT de lancer le partage (empêche la coupure micro)
        await activateKeepAwakeAsync()
        isSharingRef.current = true

        const success = await startNativeScreenShare(
          data.roomName,
          data.token,
          data.serverUrl,
          () => { stopShareUI() },
          !!data.micEnabled,
        )

        if (success) {
          try {
            shareNotifId.current = await Notifications.scheduleNotificationAsync({
              content: {
                title: "Partage d'écran en cours",
                body: 'Touchez pour revenir à Sabil',
                sticky: true,
              },
              trigger: { channelId: 'default' },
            })
          } catch (notifErr) {
            console.warn('Notification de partage impossible:', notifErr)
          }
        } else {
          isSharingRef.current = false
          await deactivateKeepAwake().catch(() => {})
        }
        sendToWeb({ type: 'SCREEN_SHARE_RESULT', success })
      } 
      else if (data.type === 'STOP_SCREEN_SHARE') {
        console.log('🛑 [Index] Arrêt du partage...')
        await stopNativeScreenShare()
        await stopShareUI()
      }
    } catch (err: any) {
      console.error('💥 [Index] ERREUR FATALE PARTAGE:', err)
      isSharingRef.current = false
      await deactivateKeepAwake().catch(() => {})
      Alert.alert(
        'Échec du partage',
        `Une erreur native s'est produite :\n${err.message || 'Erreur inconnue'}\n\nVérifie que tu as bien les permissions dans app.json.`
      )
      sendToWeb({ type: 'SCREEN_SHARE_RESULT', success: false })
    }
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar barStyle="light-content" backgroundColor="#7C3AED" />

      {!isOnline && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineText}>⚠️ Mode hors ligne - Certaines fonctionnalités sont limitées</Text>
        </View>
      )}

      {error ? (
        <View style={styles.errorContainer}>
          <Text style={styles.errorTitle}>Erreur de chargement</Text>
          <Text style={styles.errorMessage}>{error}</Text>
        </View>
      ) : !htmlContent ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#fff" />
          <Text style={styles.loadingText}>Chargement de l'application...</Text>
        </View>
      ) : (
        <WebView
          ref={webViewRef}
          source={{ html: htmlContent, baseUrl: 'file://' }}
          style={styles.webview}
          mediaCapturePermissionGrantType="grant"
          
          // 🛡️ Autorisation explicite du partage d'écran (MediaProjection)
          // @ts-ignore - onPermissionRequest existe sur Android natif
          onPermissionRequest={(request) => {
            console.log('🔐 WebView demande permission:', request.nativeEvent.resources)
            // @ts-ignore - grantPermissions existe sur Android natif
            ;(webViewRef.current as any)?.grantPermissions(
              request.nativeEvent.resources,
              true
            )
          }}

          allowsInlineMediaPlayback={true}
          mediaPlaybackRequiresUserAction={false}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          thirdPartyCookiesEnabled={true}
          injectedJavaScript={injectedJavaScript}
          onShouldStartLoadWithRequest={shouldStartLoadWithRequest}
          onNavigationStateChange={onNavigationStateChange}
          scalesPageToFit={Platform.OS === 'android'}
          bounces={false}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          cacheEnabled={true}
          startInLoadingState={true}
          allowFileAccess={true}
          allowUniversalAccessFromFileURLs={true}
          allowFileAccessFromFileURLs={true}
          originWhitelist={['*']}
          renderLoading={() => (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#fff" />
            </View>
          )}
          
          // 🛡️ INTERCEPTION DES MESSAGES DE LA WEBVIEW
          onMessage={async (event) => {
            try {
              const data = JSON.parse(event.nativeEvent.data)
              
              if (data.type === 'SET_NATIVE_MIC') {
                const { setNativeMic } = await import('./ScreenShareManager')
                await setNativeMic(!!data.enabled)
                return
              }
              // 1. PARTAGE D'ÉCRAN NATIF
              if (data.type === 'START_SCREEN_SHARE' || data.type === 'STOP_SCREEN_SHARE') {
                await handleScreenShareRequest(data)
                return
              }
              
              // 2. TÉLÉCHARGEMENTS
              if (data.type === 'DOWNLOAD_FILE') {
                const { base64, filename, mimeType } = data
                const fileUri = FileSystem.documentDirectory + filename
                await FileSystem.writeAsStringAsync(fileUri, base64, {
                  encoding: FileSystem.EncodingType.Base64,
                })
                if (await Sharing.isAvailableAsync()) {
                  await Sharing.shareAsync(fileUri, { mimeType })
                } else {
                  const { status } = await MediaLibrary.requestPermissionsAsync()
                  if (status === 'granted') {
                    await MediaLibrary.saveToLibraryAsync(fileUri)
                  }
                }
                return
              }
              
              // 3. SIGNAL DE CHARGEMENT TERMINÉ
              if (data.type === 'loaded') {
                webviewReadyRef.current = true
                trySendTokenToWeb()
              }
            } catch (err) {
              console.error('Erreur parsing message WebView:', err)
            }
          }}
          
          onError={(syntheticEvent) => {
            const { nativeEvent } = syntheticEvent
            setError(`Erreur WebView: ${nativeEvent.description || 'inconnue'}`)
          }}
          mixedContentMode="compatibility"
          onRenderProcessGone={() => {
            webViewRef.current?.reload()
          }}

          
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#7C3AED' },
  webview: { flex: 1, backgroundColor: '#fff' },
  offlineBanner: {
    position: 'absolute', top: 0, left: 0, right: 0,
    backgroundColor: 'rgba(245, 158, 11, 0.95)',
    paddingHorizontal: 16, paddingVertical: 8, zIndex: 1000,
  },
  offlineText: { color: '#fff', fontSize: 12, textAlign: 'center', fontWeight: '500' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#7C3AED' },
  loadingText: { color: '#fff', marginTop: 16, fontSize: 16 },
  errorContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fee', padding: 24 },
  errorTitle: { fontSize: 18, fontWeight: 'bold', color: '#c00', marginBottom: 8 },
  errorMessage: { fontSize: 14, color: '#666', textAlign: 'center' },
})
