[English](SECURITY.md) · **Français**

# Politique de sécurité

## Versions prises en charge

Seul le dernier commit de `main` est pris en charge. Merci de reproduire le problème dessus avant de le signaler.

## Signaler une vulnérabilité

Signale-la en privé avec le signalement privé de vulnérabilité de GitHub : ouvre l'onglet **Security** du dépôt, puis **Report a vulnerability**. N'ouvre pas d'issue ni de pull request publique pour une vulnérabilité, et n'inclus pas de vraies données personnelles dans un signalement.

Détails utiles : composant concerné, étapes pour reproduire, impact, version ou commit.

## Périmètre

Sage est une application de bureau locale. Elle n'a ni serveur ni compte, et ses données restent sur ta machine.

Dans le périmètre : l'application et son service voix, le chiffrement des fichiers de données personnelles, la gestion des clés et de la phrase de secours, le service WebSocket local, et l'extension VS Code.

Hors périmètre : les vulnérabilités des dépendances tierces sans impact démontré sur Sage (à signaler en amont), les problèmes qui supposent une machine ou un compte déjà compromis, et les voix et modèles que tu installes toi-même.

## Réponse

C'est un projet personnel maintenu au mieux de ses possibilités. Les signalements sont lus et accusés réception quand c'est possible, et les correctifs sont traités selon le temps disponible ; aucun délai de réponse ni de correction n'est garanti.
