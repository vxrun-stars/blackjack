# Banco

Le blackjack entre amis, en web app à installer sur l’écran d’accueil. En français, sans pub, jetons fictifs.

- **Contre le bot**, seul ou jusqu’à 5 joueurs, avec un code de 5 caractères ou un lien
- **En duel contre un ami** : chacun tient la banque à son tour
- **Mises annexes** : Paires (25, 12, 6 pour 1) et 21+3 (100, 40, 30, 10, 5 pour 1)
- **Un seul solde** de jetons, le même contre le bot et contre les amis
- **Se refaire** : une roue par jour, trois missions, et un défi qui se joue même à zéro jeton
- **Notifications** : deux par jour au plus, jamais la nuit, plus rien après trois restées sans suite
- **Connexion par mail** avec un code, si l’envoi est réglé (voir plus bas)
- **Parrainage** : 500 jetons pour le filleul, 1 000 pour le parrain après 5 mains, dos de cartes à débloquer
- **Amis** : code ami, demandes, présence, invitations, classement
- **Discussion** et réactions à la table
- **Règles** : 6 jeux, le croupier reste à 17, blackjack payé 3 pour 2, doubler, séparer jusqu’à 4 mains, assurance

## Organisation

| Dossier | Rôle |
| --- | --- |
| `shared/engine.ts` | Règles, mélange, paiements, conseil (pur, testé) |
| `shared/protocol.ts` | Messages échangés entre l’app et le serveur |
| `worker/player.ts` | Un Durable Object par joueur : compte, jetons, amis, présence |
| `worker/room.ts` | Un Durable Object par table : sabot, tours, discussion |
| `src/` | L’app (Preact) |

Le serveur décide de tout : la carte cachée et l’ordre du sabot ne quittent jamais la table.

## Commandes

```sh
npm install
npm test                  # règles, dont une simulation de 300 000 mains
npm run dev               # http://localhost:8787
node test/table.sim.mjs   # 5 joueurs automatiques (avec npm run dev lancé)
node test/duel.sim.mjs    # un duel et un parrainage complets (idem)
npm run deploy            # mise en ligne sur Cloudflare
```

L’adresse de l’image d’aperçu des liens est dans `index.html` (`og:image`) : à changer avec le nom de domaine.

Figures des cartes : [Dmitry Fomin](https://commons.wikimedia.org/wiki/Category:SVG_English_pattern_playing_cards), domaine public (CC0). Sons des cartes et des jetons : [Kenney](https://kenney.nl), pack Casino Audio (CC0). Police : Bricolage Grotesque (OFL).

## Activer la connexion par mail

1. Dans Cloudflare, activer l’envoi de mails pour un domaine (Email Service). Écrire à n’importe quelle adresse demande l’offre Workers payante.
2. Ajouter au Worker le secret `MAIL_FROM`, par exemple `banco@mail.mondomaine.fr`.

Sans `MAIL_FROM`, on entre avec un simple pseudo. Dès qu’il est posé, un nouveau compte demande une adresse vérifiée ; les comptes existants peuvent relier la leur dans Profil.
