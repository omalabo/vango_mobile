// ScreenShareManager.ts
import { PermissionsAndroid, Platform } from 'react-native'

let Room: any = null
let screenShareRoom: any = null

const ensureInit = () => {
  if (Room) return
  // Ordre important : globales + polyfills AVANT livekit-client
  const { registerGlobals } = require('@livekit/react-native')
  registerGlobals()
  Room = require('livekit-client').Room
}

const getBackgroundService = () => require('react-native-background-actions').default

// Tâche qui ne fait que garder le service de premier plan en vie
const keepAliveTask = async () => {
  const BackgroundService = getBackgroundService()
  await new Promise<void>((resolve) => {
    const id = setInterval(() => {
      if (!BackgroundService.isRunning()) {
        clearInterval(id)
        resolve()
      }
    }, 3000)
  })
}

// Service de premier plan de type "microphone" : sans lui, Android coupe le micro
// dès que l'app passe en arrière-plan. À démarrer quand l'app est AU PREMIER PLAN.
const startMicService = async () => {
  const BackgroundService = getBackgroundService()
  if (BackgroundService.isRunning()) return
  await BackgroundService.start(keepAliveTask, {
    taskName: 'SabilScreenShare',
    taskTitle: "Sabil – partage d'écran",
    taskDesc: 'Écran et micro partagés. Touchez pour revenir à Sabil.',
    taskIcon: { name: 'ic_launcher', type: 'mipmap' },
    color: '#7C3AED',
    linkingURI: 'sabil-al-ilm://',
    foregroundServiceType: ['microphone'],
  })
}

const stopMicService = async () => {
  try {
    const BackgroundService = getBackgroundService()
    if (BackgroundService.isRunning()) await BackgroundService.stop()
  } catch (e) {
    console.warn('[ScreenShare] arrêt du service micro:', e)
  }
}

const requestMicPermission = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') return true
  const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)
  return res === PermissionsAndroid.RESULTS.GRANTED
}

export const startNativeScreenShare = async (
  _roomName: string,
  token: string,
  serverUrl: string,
  onEnded?: () => void,
  withMic: boolean = false,
) => {
  ensureInit()
  const { Track, RoomEvent } = require('livekit-client')
  const { AudioSession } = require('@livekit/react-native')

  if (screenShareRoom) {
    await screenShareRoom.disconnect().catch(() => {})
    screenShareRoom = null
  }

  let micService = false

  try {
    // 1. Micro : autorisation + service de premier plan, AVANT de quitter l'app
    if (withMic) {
      const granted = await requestMicPermission()
      if (granted) {
        await startMicService()
        micService = true
        await AudioSession.startAudioSession()
      } else {
        console.warn('[ScreenShare] micro refusé : partage sans micro natif')
      }
    }

    // 2. Connexion de la room native
    const room = new Room()
    screenShareRoom = room

    room.on(RoomEvent.LocalTrackUnpublished, (pub: any) => {
      if (pub.source === Track.Source.ScreenShare) {
        stopMicService()
        onEnded?.()
      }
    })
    room.on(RoomEvent.Disconnected, () => {
      if (screenShareRoom === room) screenShareRoom = null
      stopMicService()
      onEnded?.()
    })

    await room.connect(serverUrl, token)

    // 3. Partage d'écran (affiche la fenêtre de choix Android)
    await room.localParticipant.setScreenShareEnabled(true, { audio: false })
    const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)
    console.log('[ScreenShare] piste écran publiée:', !!pub)
    if (!pub) throw new Error("La piste d'écran n'a pas été publiée")

    // 4. Micro natif
    if (micService) {
      await room.localParticipant.setMicrophoneEnabled(true)
      console.log('[ScreenShare] micro natif activé')
    }

    return true
  } catch (e) {
    await screenShareRoom?.disconnect().catch(() => {})
    screenShareRoom = null
    if (micService) await stopMicService()
    throw e
  }
}

// Couper / réactiver le micro natif pendant le partage (bouton micro de la page web)
export const setNativeMic = async (enabled: boolean) => {
  if (!screenShareRoom) return
  await screenShareRoom.localParticipant.setMicrophoneEnabled(enabled).catch((e: any) => {
    console.warn('[ScreenShare] setNativeMic:', e)
  })
}

export const stopNativeScreenShare = async () => {
  const room = screenShareRoom
  screenShareRoom = null
  if (room) {
    await room.localParticipant.setMicrophoneEnabled(false).catch(() => {})
    await room.localParticipant.setScreenShareEnabled(false).catch(() => {})
    await room.disconnect().catch(() => {})
  }
  try {
    const { AudioSession } = require('@livekit/react-native')
    await AudioSession.stopAudioSession()
  } catch {}
  await stopMicService()
}