# VanGo — réservation de trajets et envoi de colis en van

Application Django 5.2 (interface en portugais du Brésil). Passagers, chauffeurs et administration.

## Démarrage local

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env              # DEBUG=1, paiements et SMS simulés
python manage.py migrate          # charge aussi les 5 571 villes IBGE
python manage.py seed_demo        # comptes + départs de démonstration avec arrêts
python manage.py runserver
```

Comptes de test créés par `seed_demo` (connexion par nom d'utilisateur **ou** e-mail) :

| Compte | Mot de passe | Rôle |
|---|---|---|
| `admin` | `Admin-VanGo-2026!` | superutilisateur, finance + support (`/administracao/`, `/admin/`) |
| `motorista` | `Motorista-VanGo-2026!` | chauffeur validé : photo, CNH et CRLV (PDF) approuvés, van avec 4 photos |
| `cliente` | `Cliente-VanGo-2026!` | passager, téléphone vérifié |

Tâche périodique (expiration des réservations, envoi SMS/e-mail, purge GPS) — à lancer chaque minute :

```bash
python manage.py tick
```

Tests : `python manage.py test ops`

## Nouveautés de cette version

### Recherche façon compagnie aérienne
- Champs « De » / « Para » avec liste déroulante : au focus, la liste des villes desservies s'affiche ; en tapant les premières lettres, les villes sont filtrées (insensible aux accents, ex. `sao lu` → São Luís), les villes avec départs apparaissent en premier, navigation clavier ↑ ↓ Entrée Échap, bouton ⇄ pour inverser.
- API `GET /api/cidades/?q=` : classement préfixe exact → début de mot → contient ; `q` vide = villes desservies.
- Résultats avec heure de départ/arrivée, durée, nombre d'arrêts, prix du tronçon.

### Arrêts intermédiaires saisis par le chauffeur
- Page « Publicar viagem » : ville de départ, liste d'arrêts (ville, point de rendez-vous, minutes après le départ, prix depuis l'origine), destination. Ajout, suppression et réordonnancement ↑ ↓, heure estimée calculée en direct.
- Le passager peut chercher et réserver **n'importe quel tronçon** (ex. Miranda do Norte → Santa Inês) ; prix du tronçon = prix(arrivée) − prix(montée).
- Les places sont comptées sur tout le trajet (jamais de surréservation). Optimisation possible plus tard : compter les places par tronçon.
- Feuille de route du chauffeur : itinéraire avec nombre de montées/descentes à chaque arrêt.
- Migration `0014_departure_stops_and_segments`.

### Connexion et comptes (corrections)
- Les modèles `login.html`, inscription, mot de passe oublié étaient **vides** dans l'archive : refaits.
- Connexion par nom d'utilisateur ou e-mail ; message d'erreur en portugais.
- Correction d'une fuite d'information : quand la limitation de tentatives était active, la page révélait si le mot de passe était correct.
- Limitation des e-mails « mot de passe oublié » (anti-spam), lien valable 3 h.
- Retour automatique à la page demandée après connexion (`?next=`), déconnexion en POST uniquement.
- Inscription : choix Passager / Chauffeur en cartes, e-mail unique normalisé en minuscules.

### Autres réparations
- `ops/services/adjustments.py` était vide alors qu'il est importé par chaque réservation → réécrit (ajustement de poids des colis).
- Commandes `tick`, `seed_demo`, `import_cities` et le fichier des villes IBGE étaient vides → réécrits / restaurés.
- Tous les gabarits de pages (≈ 35) étaient vides → refaits avec un nouveau design (charte VanGo : bleu marine, vert, jaune), responsive mobile, compatible avec la CSP stricte (aucun style ni script en ligne).

## Production
`DEBUG=0` exige `SECRET_KEY`, `DATABASE_URL` PostgreSQL, Mercado Pago et Twilio (voir `.env.example`). Image Docker fournie (`Dockerfile`).

## Version 3 — tarifs, embarquement rapide, arrêt sur la route

- **Embarque rápido** (feuille de route du chauffeur) : montée, descente, nombre de personnes, paiement (espèces / Pix au chauffeur / à encaisser). Les places sont déduites immédiatement. Pour l'argent reçu directement, la commission VanGo est automatiquement retenue sur le prochain virement.
- **Prix minimum par tronçon** et **tableau des prix** (page « Preços por trecho ») : prix automatique = différence des prix « depuis l'origine », relevé au minimum, plafonné au prix de la ligne ; le chauffeur peut remplacer n'importe quelle case, et appliquer aux départs futurs identiques.
- **Ponto na estrada** : le passager choisit « Na estrada entre X e Y », envoie son GPS tout de suite ou plus tard (bouton GPS ou coordonnées collées depuis Google Maps / WhatsApp). Il paie depuis l'arrêt précédent.
- **Vérification GPS** (`ops/services/geo.py`) : coordonnées des 217 communes du Maranhão chargées (migration 0016). Le point doit se projeter entre les deux arrêts et rester dans un couloir de max(6 km, 30 % de la longueur du tronçon). Si le point est sur un autre tronçon, l'application l'indique. Heure de passage estimée par interpolation. Autres États : saisir lat/lng des villes dans l'admin.
