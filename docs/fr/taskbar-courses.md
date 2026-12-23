[English](../en/taskbar-courses.md) · [Français](taskbar-courses.md)

# Barre des tâches & emploi du temps

## Widget « Barre des tâches »

Affiche votre **prochaine tâche Notion** directement dans la barre des tâches Windows, à gauche (là où se trouve la météo). Quand un cours commence dans l'heure (ou est en cours), la deuxième ligne affiche ce cours : heure, nom, salle.

- **Activer** : Catalogue → *Barre des tâches*.
- **Survol** : liste des 10 prochaines tâches avec leur échéance.
- **Clic** : ouvre le **Calendrier** (l'active si besoin).
- **Clic droit** : ouvre un panneau avec les cours du jour (ou du prochain jour de cours) et les tâches ouvertes groupées par échéance (*En retard*, *Aujourd'hui*, *Demain*, *Cette semaine*…). Clic sur une tâche → même panneau de détail que le Calendrier. `Échap` ou clic ailleurs → fermer.
- **Météo Windows** : pour libérer l'emplacement, désactivez-la dans *Paramètres Windows → Personnalisation → Barre des tâches → Widgets*.
- Le widget se masque quand une appli est en plein écran (jeu, vidéo, présentation), comme la barre des tâches.

Pourquoi pas le panneau Widgets de Windows 11 : il n'accepte que des fournisseurs packagés MSIX, alors que Lattice est installé en NSIS. Lattice dessine donc une petite fenêtre transparente, non activable, posée sur la barre des tâches (voir D29).

## Emploi du temps (iCal / ADE)

1. ADE → *Export agenda* → copier le **lien** iCal (pour l'INSA : `https://ade-outils.insa-lyon.fr/ADE-Cal:…`). N'importe quel flux `.ics` fonctionne.
2. Systray → **Paramètres…** → *Emploi du temps* → coller → **Importer**.

Les cours apparaissent dans le **Calendrier** (bouton *Cours* pour les masquer) et dans le widget **Barre des tâches**.

- **Vue Semaine** : les cours sont placés sur une frise horaire à leur vraie heure (comme ADE), les tâches du jour en dessous ; les créneaux libres restent vides et un trait rouge marque l'heure actuelle. Vue Mois : puces compactes.
- **Modifier un cours** : clic sur le créneau → titre, horaires, type (ex. passer un « projet » en *Évaluation*), salle, **tâche liée** (affichée « ↳ tâche » dans le créneau, clic pour l'ouvrir). *Masquer* cache un cours, *Rétablir ADE* annule vos modifications. Les créneaux modifiés portent un ✎. Une tâche liée à un créneau n'apparaît plus en dessous (elle est dans le créneau).
- **Ajouter un créneau** : glisser sur une zone libre de la frise (ex. jeudi 14h → 15h), ou simple clic pour 1 h → titre, type, salle, tâche liée.
- Modifications et ajouts restent locaux (`%APPDATA%\lattice-desk\courses\user.json`), sauf si la synchro ci-dessous est activée, et survivent aux rafraîchissements ADE ; rien n'est renvoyé à ADE.
- **Nettoyage automatique** : cours, créneaux ajoutés et modifications terminés depuis plus de 2 semaines sont supprimés (et leur ligne part à la corbeille Notion si la synchro est active).
- Couleur selon le type de séance : CM, TD, TP, Éval, Projet. Survol d'un cours → profs, salle, précisions.
- Les créneaux réservés d'ADE (« Créneau EPS / LV ») masqués par un vrai cours sont ignorés.
- Rafraîchissement toutes les 4 h (bouton ↻ ou *Actualiser* pour forcer). Le dernier import est mis en cache sous `%APPDATA%\lattice-desk\courses\` : ça marche hors ligne.
- Le lien contient un jeton personnel : il est stocké dans `config.json` (`courses.icalUrl`) et n'est jamais réaffiché dans l'interface.

## Synchroniser les créneaux entre plusieurs PC (Notion)

1. Dans Notion, créer une **base de données vide** (pleine page), puis `•••` → *Connexions* → ajouter l'intégration utilisée par Lattice.
2. Sur le premier PC : **Paramètres…** → *Synchro des créneaux* → coller le lien de la base → **Synchroniser**. Lattice ajoute les colonnes nécessaires et envoie les créneaux.
3. Sur l'autre PC : même version de Lattice, même intégration Notion, même lien.

- Synchronisé : créneaux ajoutés et modifications des cours ADE (titre, horaires, type, salle, note, tâche liée, fait, masqué). Le lien ADE se configure sur chaque PC.
- Envoi quelques secondes après une modification, réception toutes les 2 minutes, au démarrage et au réveil. Hors ligne, tout part à la synchro suivante.
- Même créneau modifié des deux côtés : la modification la plus récente gagne (garder les deux horloges à l'heure).
- On peut aussi modifier, supprimer ou **ajouter une ligne** dans Notion (titre + *Horaire* avec une heure). Ne pas toucher à la colonne *Lattice*, et créer une nouvelle ligne plutôt que d'en dupliquer une.

## Dev

`LATTICE_TASKBAR_IGNORE_FULLSCREEN=1` désactive le masquage plein écran (utile quand un outil de capture ou de contrôle à distance pose un calque plein écran).
