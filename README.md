# 🍽️ Menu de la Semaine — Planificateur Familial

Application web statique (HTML/CSS/JS pur, sans serveur ni base de données externe) conçue pour générer vos menus hebdomadaires du **samedi au vendredi** à partir de vos **90 semaines de menus archivés**.

## ✨ Fonctionnalités

- **Respect de vos habitudes familiales :**
  - Semaine calée de **Samedi à Vendredi**.
  - **Batch cooking intelligent :** les plats mijotés du Samedi et du Dimanche sont automatiquement réutilisés en restes le Mercredi et le Jeudi.
  - **Rituel du Mardi :** proposition automatique d'un plat à base de poisson ou fruits de mer.
  - **Saisonnalité automatique :** adapte les plats selon le numéro de semaine (Hiver, Printemps, Été, Automne).
- **Dosage de nouveautés :** curseur de `0%` (100% classiques habituels) à `50%` (recettes inspirées de vos goûts).
- **Verrouillage & ajustement :** verrouillez vos jours préférés (`🔒`), régénérez le reste (`🔄`), ou choisissez manuellement un plat (`✏️`).
- **Gestion des invités :** indiquez le nombre d'invités par jour pour ajuster automatiquement les quantités de la liste de courses.
- **Liste de courses automatique :** regroupe les ingrédients par rayon (Boucherie, Poissonnerie, Légumes, Crèmerie, Épicerie) sans compter en double les jours de restes.
- **Impression format frigo :** bouton d'impression dédié masquant l'interface pour afficher uniquement la grille de la semaine.

## 🚀 Déploiement sur GitHub Pages

1. Créez un nouveau dépôt sur GitHub (ex. `menu-famille`).
2. Ajoutez les fichiers (`index.html`, `css/style.css`, `js/app.js`, `data/dishes.json`, `data/history.json`, `README.md`).
3. Allez dans **Settings → Pages**.
4. Dans **Source**, sélectionnez `Deploy from a branch`, choisissez `main` et le dossier `/ (root)`, puis cliquez sur **Save**.
5. Votre application sera accessible en ligne sur `https://<votre-pseudo>.github.io/menu-famille/` (et installable sur l'écran d'accueil de votre téléphone).
