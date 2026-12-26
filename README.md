# Banco

Le blackjack entre amis, en web app à installer sur l’écran d’accueil. En français, sans pub, jetons fictifs.

- **Tables** jusqu’à 5 joueurs, qu’on rejoint avec un code de 5 caractères ou un lien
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
npm run deploy            # mise en ligne sur Cloudflare
```

L’adresse de l’image d’aperçu des liens est dans `index.html` (`og:image`) : à changer avec le nom de domaine.

Figures des cartes : [Dmitry Fomin](https://commons.wikimedia.org/wiki/Category:SVG_English_pattern_playing_cards), domaine public (CC0). Police : Bricolage Grotesque (OFL).
