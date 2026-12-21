// plugins/withMicForegroundService.js
// Déclare le service de react-native-background-actions avec le type "microphone"
// (Android exige que le type soit déclaré dans le manifeste).
const { withAndroidManifest } = require('expo/config-plugins')

const SERVICE_NAME = 'com.asterinet.react.bgactions.RNBackgroundActionsTask'

module.exports = function withMicForegroundService(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0]
    if (!app) return cfg

    app.service = app.service || []
    const existing = app.service.find((s) => s.$?.['android:name'] === SERVICE_NAME)

    if (existing) {
      existing.$['android:foregroundServiceType'] = 'microphone'
      existing.$['android:exported'] = 'false'
    } else {
      app.service.push({
        $: {
          'android:name': SERVICE_NAME,
          'android:foregroundServiceType': 'microphone',
          'android:exported': 'false',
        },
      })
    }
    return cfg
  })
}
