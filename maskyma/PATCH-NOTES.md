# Maskyma V1.3.1 RC2 — Foundry v14.365

Base : V1.3.1 RC1. La version stable 1.3.0 reste inchangée.

## Sécurité socket (défense en profondeur)
- Taille maximale d’un message socket : 12 000 caractères JSON.
- Limite globale de 100 messages reçus par seconde et par client, en complément des limites par utilisateur déclaré.
- Liste blanche stricte des champs de configuration reçus.
- Rejet des URL d’image distantes en data:, blob:, file:, javascript:, vbscript:, des protocoles inconnus et des URL protocol-relative.
- Validation de forme des nonces ping/pong.
- Aucun changement au chemin local de détection vocale ni aux intervalles OBS/Stream Deck.

## Limite de sécurité importante
Le socket de module Foundry ne prouve pas l’identité de l’émetteur : **un client malveillant peut toujours usurper un autre utilisateur dans les événements d’affichage**. Cette RC2 limite les effets et la surface d’attaque, mais ne constitue PAS une authentification complète. Aucun message reçu ne modifie directement les profils persistants des autres joueurs. Pour supprimer l’usurpation visuelle, un transport authentifié côté serveur est nécessaire.

## Tests recommandés
1. Changements de portraits Foundry et Stream Deck.
2. Détection vocale et latence OBS.
3. Connexion de plusieurs joueurs et affichage des portraits distants.
4. Arrêt/redémarrage des bridges OBS et Stream Deck.
