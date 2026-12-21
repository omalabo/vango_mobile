# Sabil Al Ilm - Application Mobile (Expo + WebView)

Application mobile embarquant l'app React web dans une WebView native via Expo.

## 📦 Dépendances à installer

Dans le dossier `expo-app/`, exécutez :

```bash
npx expo install react-native-webview expo-file-system @react-native-async-storage/async-storage expo-network react-native-safe-area-context
```

Ou avec npm :

```bash
npm install react-native-webview expo-file-system @react-native-async-storage/async-storage expo-network react-native-safe-area-context
```

### Liste complète des dépendances (package.json)

```json
{
  "dependencies": {
    "@react-native-async-storage/async-storage": "^2.1.0",
    "expo": "~53.0.0",
    "expo-constants": "~17.1.0",
    "expo-file-system": "~18.1.0",
    "expo-linking": "~7.1.0",
    "expo-network": "~7.1.0",
    "expo-router": "~5.1.0",
    "expo-status-bar": "~2.2.0",
    "react": "18.3.1",
    "react-dom": "18.3.1",
    "react-native": "0.79.2",
    "react-native-safe-area-context": "^5.4.0",
    "react-native-screens": "~4.11.1",
    "react-native-webview": "^13.13.0"
  }
}
```

## 🚀 Démarrage rapide

1. **Installer les dépendances** :
   ```bash
   cd expo-app
   npm install
   ```

2. **Builder l'app web** (depuis la racine du projet React) :
   ```bash
   npm run build
   ```

3. **Copier le build dans assets/webapp/** :
   ```bash
   cp -r dist/* expo-app/assets/webapp/
   ```

4. **Lancer Expo** :
   ```bash
   npx expo start
   ```

5. **Tester sur appareil** :
   - Scanner le QR code avec Expo Go (iOS/Android)
   - Ou appuyer sur `a` pour Android emulator, `i` pour iOS simulator

## 📱 Structure du projet

```
expo-app/
├── app/
│   ├── _layout.tsx      # Layout racine (navigation)
│   └── index.tsx        # Écran principal avec WebView
├── assets/
│   ├── webapp/          # Build Vite de l'app React (à copier après build)
│   ├── icon.png         # Icône de l'app
│   └── splash-icon.png  # Écran de chargement
├── app.json             # Configuration Expo
├── package.json         # Dépendances
└── tsconfig.json        # Configuration TypeScript
```

## 🔧 Configuration de l'API Django

L'URL de base de l'API est définie dans `app/index.tsx` :

```typescript
const API_BASE_URL = 'http://localhost:8000/api'
```

Pour la production, modifiez cette constante ou utilisez une variable d'environnement.

## 🎥 LiveKit - Permissions requises

### iOS (app.json)
```json
"ios": {
  "infoPlist": {
    "NSCameraUsageDescription": "Cette application a besoin d'accéder à la caméra pour les cours en visioconférence.",
    "NSMicrophoneUsageDescription": "Cette application a besoin d'accéder au microphone pour les cours en visioconférence."
  }
}
```

### Android (app.json)
```json
"android": {
  "permissions": [
    "CAMERA",
    "RECORD_AUDIO",
    "MODIFY_AUDIO_SETTINGS"
  ]
}
```

## 🔄 Workflow de mise à jour

Quand le frontend web évolue :

1. **Builder la nouvelle version** :
   ```bash
   cd /workspace  # Racine du projet React
   npm run build
   ```

2. **Copier dans assets/webapp/** :
   ```bash
   rm -rf expo-app/assets/webapp/*
   cp -r dist/* expo-app/assets/webapp/
   ```

3. **Rebuild/reload l'app Expo** :
   - En développement : secouer l'appareil → "Reload"
   - En production : créer un nouveau build EAS

## ⚠️ Points de vigilance

### LiveKit/WebRTC dans WebView

1. **Permissions** : Vérifiez que les permissions caméra/micro sont accordées dans les paramètres de l'appareil.

2. **Contexte sécurisé** : Le chargement local (`file://`) peut être considéré comme non sécurisé par certains navigateurs embarqués. Si `getUserMedia` échoue :
   - Solution actuelle : `mediaCapturePermissionGrantType="grant"` sur Android
   - Alternative : Utiliser un mini-serveur HTTP local (plus complexe)

3. **Écran noir** : Si la connexion LiveKit réussit mais que la vidéo reste noire :
   - Vérifier les permissions OS (Paramètres → App → Permissions)
   - Vérifier que `mediaCapturePermissionGrantType` est bien positionné
   - Tester avec `allowsInlineMediaPlayback={true}` et `mediaPlaybackRequiresUserAction={false}`

4. **WebSocket (wss://)** : Les connexions WebSocket sécurisées sont autorisées via `onShouldStartLoadWithRequest`.

### Cache offline

- Les réponses GET de l'API sont cachées dans `localStorage` pendant 24h
- En cas d'échec réseau, les données cachées sont servies automatiquement
- Le cache est géré par injection JavaScript dans la WebView

### Navigation verrouillée

Seules ces URLs sont autorisées :
- Fichiers locaux (`file://`, `http://localhost`)
- API Django (hostname configuré)
- LiveKit (`wss://*.livekit.cloud`)

Tout autre lien est bloqué (pas de navigation vers Google, YouTube, etc.).

### Bouton retour Android

Le bouton retour physique navigue dans l'historique de la WebView. Si aucun historique, il ne se passe rien (l'app ne se ferme pas).

## 🛠️ Build de production

Pour créer un build standalone :

1. **Installer EAS CLI** :
   ```bash
   npm install -g eas-cli
   eas login
   ```

2. **Configurer EAS** :
   ```bash
   eas build:configure
   ```

3. **Build Android** :
   ```bash
   eas build --platform android
   ```

4. **Build iOS** (nécessite compte Apple Developer) :
   ```bash
   eas build --platform ios
   ```

## 📝 Notes techniques

- **Vite config** : `base: './'` pour chemins relatifs (chargement local)
- **BrowserRouter** : Fonctionne car la WebView charge un fichier local unique
- **Safe areas** : Gérées via `react-native-safe-area-context` autour de la WebView
- **Zoom** : Désactivé avec `scalesPageToFit` (Android) et `bounces={false}` (iOS)
