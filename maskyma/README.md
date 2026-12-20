# Maskyma V1.3.5 Universal

[Notes de version](PATCH-NOTES.md) · [Licence](https://github.com/Erliwan/Maskyma/blob/main/LICENSE)

Version commune à Foundry VTT 12, 13 et 14, basée sur la version officielle 1.3.4. Les filtres expérimentaux sont exclus. Les réglages, les clés des profils et l’identifiant du module restent identiques. Aucune migration supplémentaire n’est introduite.

## Installation manuelle

Back up your world and assets, stop Foundry, extract the ZIP into Data/modules and restart Foundry. Keep your media outside the module folder.

1. Sauvegarder le monde et les médias. Tester sur une copie du monde adaptée à la génération de Foundry utilisée.
2. Arrêter Foundry. Conserver la version précédente du module hors de Data/modules.
3. Extraire le ZIP dans Data/modules. Vérifier le chemin `Data/modules/reactive-portraits/module.json`.
4. Redémarrer Foundry, activer Maskyma et vérifier le numéro de version dans le menu.

Ne jamais ouvrir un monde migré par une version plus récente dans une ancienne version de Foundry. Pour revenir en arrière, restaurer la sauvegarde correspondante.

## Vérifications complémentaires

1. Recharger les clients après la mise à jour. Ouvrir HUD → Portraits du HUD. Masquer un spectateur, le reconnecter et vérifier que le choix reste local. Essayer aussi le MJ détaché et les cases générales.
2. Sur un compte joueur, déplacer deux expressions avec les flèches, rouvrir le menu et comparer les touches Expression du Stream Deck et la barre. Vérifier la miniature et le point de sélection après une pression, puis après reconnexion.
3. Enregistrer Rebond ×8 avec Inclinaison. Fermer le menu et parler. Comparer les deux écrans avec un second personnage réglé uniquement sur Glissement. Changer d’expression et vérifier que le voisin conserve son mouvement.

## Vérifications en jeu

- Sur chaque génération, contrôler les profils, catégories, raccourcis, images, animations et expressions existants avec un MJ et un joueur.
- Tester les deux boutons Importer, la navigation dans les dossiers, les droits de téléversement sur The Forge et la réouverture après sauvegarde.
- Contrôler la sélection des tokens liés et non liés, le verrouillage du narrateur et les exclusions. Tester notamment les dresseurs et Pokémon sur V13 avec PTR.
- Vérifier le microphone, les états CLOSED et TALK, la synchronisation avec un second client et la reconnexion.
- Valider les intégrations OBS et Stream Deck sur les postes équipés.

La compatibilité déclarée dans le manifeste indique les versions ciblées. Les contrôles automatisés utilisent des API Foundry simulées.

## Downloads

- [Maskyma V1.3.5 Universal · Foundry VTT 12–14](https://github.com/Erliwan/Maskyma/raw/refs/heads/main/maskyma/releases/Maskyma-Foundry-v1.3.5-universal.zip)
  - SHA-256 `f0fb7ddb4d37064c52372e60ac28a490566ec2fab2468c96baf5aeaef3dd6f35`

- [Previous version 1.3.4](https://github.com/Erliwan/Maskyma/releases/tag/foundry/v1.3.4) · [Download ZIP](releases/Maskyma-Foundry-v1.3.4.zip)
  - SHA-256 `90322992476c80c591563f5f38e17fe17bc5b0cd4d1669ea96348f05da9651d3`

- [Previous version 1.3.3](https://github.com/Erliwan/Maskyma/releases/tag/foundry/v1.3.3) · [Download ZIP](releases/Maskyma-Foundry-v1.3.3.zip)
  - SHA-256 `f652e38ed80b356e7fd791c3ca416883816e942bd53ebdd12dc76711eb885817`

- [Stable fallback 1.3.2](https://github.com/Erliwan/Maskyma/releases/tag/foundry/v1.3.2) · [Download ZIP](releases/Maskyma-Foundry-v1.3.2.zip)
  - SHA-256 `9b490601ac8624878dadc9c2726dec6a60e24d4f59aa4244c4b76738e660d039`
