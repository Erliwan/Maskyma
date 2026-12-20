# Maskyma Foundry V1.3.5 Universal

Version commune à Foundry VTT 12, 13 et 14.

## Portraits

- Au début de la parole, le portrait neutre reste visible pendant le décodage de l’image parlante. Si le décodage échoue ou si la parole s’arrête, le portrait neutre reste à l’écran.
- Système → Préchargement permet de désactiver la relance des GIF et WebP à chaque prise de parole. Ce réglage est local à chaque navigateur. Le préchargement conserve au maximum huit images GIF ou WebP dans son cache dédié. Le navigateur gère sa propre mémoire.
- Le menu Profil signale les fichiers de plus de 10 Mio lorsque le navigateur communique la taille transférée. Certaines ressources externes ou mises en cache ne donnent aucune mesure.
- Double-cliquer sur un portrait joueur ouvre la fiche correspondante. Associer le profil depuis HUD → Expressions des tokens. Chaque joueur peut consulter les fiches pour lesquelles Foundry lui accorde au moins le niveau Observateur. Les MJ ont accès à toutes les fiches liées. Les droits d’édition restent ceux de Foundry. La fonction est inactive en mode placement, sur les portraits MJ et en cas d’association absente ou ambiguë. Si un seul token de cet acteur est présent, sa fiche est privilégiée. Sinon, la fiche de l’acteur du monde est utilisée.

## Animations de fond

Dans Profils → Animations → Arrière-plan → Configurer, choisir le mode d’activation de chaque animation.

- **Booster pendant la parole** augmente progressivement la luminosité, la saturation, la taille et la vitesse. Puissance de 0 à 300 %, avec retour progressif au repos.
- **Apparition** joue une séquence limitée. Les cases permettent de choisir la première apparition, le changement de personnage, la sélection du token associé au portrait actif, le changement d’expression, le début de parole, la reprise après silence ou le déclenchement manuel.
- Régler le délai, la durée de chaque passage, le nombre de répétitions, le temps de recharge, l’intensité et le fondu. Le mode « Entrées en scène uniquement » réserve les déclenchements automatiques aux arrivées du personnage après une absence suffisante. Le déclenchement manuel reste disponible si sa case est cochée.
- Utiliser « Rejouer dans l’aperçu » pour tester une couche. La baguette du HUD rejoue les apparitions manuelles du portrait actif en respectant la recharge. Les animations de fond restent locales comme dans la version précédente.
- Pour une macro Foundry, utiliser `window.Maskyma.replayAppearance()`. Pour le Stream Deck, attribuer un raccourci à « Rejouer l’apparition » dans Foundry puis utiliser l’action Raccourci clavier du Stream Deck avec Foundry au premier plan. Le plugin existant reste inchangé.

## Validation en partie

1. Vérifier la transition avec un GIF lourd, des prises de parole brèves et un changement de personnage en cours de chargement. Essayer les deux réglages de relance.
2. Contrôler le double-clic avec un MJ et deux joueurs, avec et sans permission. Vérifier une expression, un token non lié et un profil sans association.
3. Enregistrer et rouvrir les réglages Booster et Apparition. Comparer aperçu et HUD. Vérifier l’absence de redéclenchement sur une simple reconstruction du HUD.
4. Vérifier les touches d’expression et le raccourci de lecture sur un Stream Deck physique.

# Maskyma Foundry 1.3.5-universal.5

## Expressions du joueur sur le Stream Deck

- Si un token contrôlé n’a ni association ni correspondance de nom, le portrait actif conserve ses expressions. Une association explicite reste prioritaire. Les sélections multiples, ambiguës ou non autorisées restent protégées.
- Le HUD affiche le profil utilisé, le nombre de touches et le nombre de miniatures transmises au plugin. Le bouton « Resynchroniser le Stream Deck » relance aussi les miniatures indisponibles.
- Les miniatures sont encodées en PNG ou en JPEG selon leur taille. Le module vérifie périodiquement si la dernière liste envoyée au plugin correspond encore au personnage et réessaie si nécessaire.

## Validation sur poste équipé

1. Dans Système, vérifier la connexion au plugin Stream Deck sur le poste du joueur.
2. Placer plusieurs actions « Expression du personnage » avec les emplacements 1, 2 et 3. Utiliser un profil avec deux expressions. Le premier emplacement contient le portrait par défaut.
3. Sélectionner un token dont le nom diffère, vérifier le profil actif puis associer un autre profil. Comparer les noms et images des touches au HUD. Vérifier la commande, la désélection, la reconnexion et la resynchronisation.
4. Si le compteur reste incomplet, vérifier l’accès du navigateur aux images et les autorisations CORS de leur hébergeur. Un compteur complet confirme la transmission au plugin, sans garantir l’affichage matériel.

# Maskyma Foundry 1.3.5-universal.4

Sept animations de fond ont été retravaillées dans le HUD et l’aperçu, avec WebGL 2 et Canvas 2D.

- Braises flottantes — Les étincelles fines montent avec le vent et les fragments plus larges tournoient. La lumière décroît plus progressivement.
- Flamme spectrale — Les volutes translucides se détachent davantage du fond et le cœur de la flamme devient plus lumineux.
- Aura de flamme — Les variations de chaleur dessinent des langues de feu distinctes avec des pointes plus fines.
- Aura de givre — Les flocons dérivent davantage autour du portrait. Des reflets facettés traversent la brume.
- Ombre vivante — Un second mouvement de brume déforme les bords et creuse des zones plus sombres.
- Aura électrique — Les éclairs se rétrécissent vers leur extrémité. Les branches et le halo coloré sont plus visibles.
- Désintégration spectrale — Des éclats anguleux se détachent du contour, remontent et rétrécissent progressivement.

Les valeurs enregistrées restent inchangées. Le résultat peut paraître plus intense avec les anciens réglages. Vérifier en partie les portraits clairs et sombres, au repos et en parole, ainsi que les deux plans de rendu.

# Maskyma Foundry 1.3.5-universal.3

- Dans le HUD, « Taille joueurs » règle la hauteur visible commune au repos et en parole. Les mouvements et le zoom restent actifs. La taille MJ est indépendante.
- Les portraits sont centrés et alignés par le bas sans déformation. Les marges transparentes sont compensées quand le navigateur autorise la lecture des pixels. Pour les fichiers externes protégés, la hauteur du fichier sert de référence.
- Vérification en partie conseillée avec deux images de formats différents, une expression, un portrait MJ et les deux orientations du HUD.

# Maskyma Foundry 1.3.5-universal.2

- HUD — Chaque joueur et MJ peut masquer individuellement les utilisateurs connectés. La liste défile indépendamment et les sections restent alignées. Le choix est immédiat et mémorisé par monde, compte et navigateur. Les cases générales par rôle gardent la priorité. OBS et les autres utilisateurs conservent leur affichage.
- Expressions — Les flèches déplacent les expressions d’un même personnage et enregistrent immédiatement leur ordre. Le portrait par défaut reste en première position. La barre de raccourcis et les touches Expression du Stream Deck suivent ce classement.
- Stream Deck — Envoi de miniatures depuis Foundry lorsque le navigateur autorise leur lecture. L’URL reste disponible pour le plugin. Actualisation après reconnexion ou commande périmée.
- Animations — Réglages de parole et de mouvement propres à chaque portrait, y compris au MJ détaché. Les mouvements de parole se combinent et le rebond respecte la vitesse de l’aperçu. Les changements de profil en jeu évitent de relancer les animations des portraits voisins.
- Curseurs — Intensité de 0 à 300 % par pas de 1 %, vitesse de ×0,05 à ×15 par pas de ×0,01 pour les mouvements de portrait. Réglages plus fins pour les animations de fond.

# Maskyma Foundry 1.3.5-universal.1

- Archive de test commune aux générations 12, 13 et 14.
- Compatibilité du navigateur de fichiers avec les fenêtres classiques et ApplicationV2.
- Protection des textes insérés dans le HTML si la fonction Foundry correspondante est absente.
- Si l’image du token est indisponible, essai du portrait de la fiche.

# Maskyma Foundry 1.3.4

- Le HUD adapte ses colonnes à la largeur du menu. Les sections conservent leur hauteur et défilent sans se chevaucher.
- Un profil enregistré apparaît dans « Profil à associer » même sans image.
- Déplacez le menu par sa bannière ou sa bordure. Maskyma mémorise sa position sur cet appareil.
- Les boutons « Importer » des images neutre et parlante ouvrent le sélecteur de Foundry. Il reste devant Maskyma pendant la navigation. Sur The Forge, les droits du compte déterminent les possibilités de téléversement.

La version stable 1.3.2 reste disponible en cas de problème.
