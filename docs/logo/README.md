# Logo

Le logo part du principe d'agOO : ton SSD est rangé hors ligne, un bras va le chercher et le branche seulement quand tu en as besoin, et le disque comme ses données restent à toi.

| | Piste | Idée |
| --- | --- | --- |
| <img src="b-casier/icon.svg" width="96" alt="Piste B, Le casier"> | **B · Le casier** (celle de l'app) | Un rack de disques : le tien sort de son emplacement pour être branché, les autres restent rangés. Ses deux voyants forment le « OO » de agOO. |
| <img src="a-bras/icon.svg" width="96" alt="Piste A, Le bras"> | **A · Le bras** | Une pince descend et saisit ton SSD. Les deux voyants forment aussi le « OO » ; de près, ils peuvent donner au disque un air de visage. |
| <img src="c-serrure/icon.svg" width="96" alt="Piste C, La serrure"> | **C · La serrure** | Un SSD avec son connecteur et une serrure : ton disque, ta clé. De loin, la forme peut rappeler une pile. |

Les pistes A et C restent ici au cas où le propriétaire du dépôt, Sisiphus-o0, les préférerait. Une commande suffit pour changer :

```bash
sh docs/logo/export.sh a    # ou b, ou c
```

Le script remplace les icônes et l'écran de démarrage de `assets/`, et met à jour la couleur de fond de l'icône Android dans `app.json`. Prérequis : `rsvg-convert` (librsvg), `magick` (ImageMagick 7) et Node.

## Fichiers

Chaque piste a cinq sources SVG :

| Source | Fichier produit | Rôle |
| --- | --- | --- |
| `icon.svg` | `assets/icon.png` | Icône iOS et icône générale : 1024 px, fond plein, sans canal alpha |
| `android-foreground.svg` | `assets/android-icon-foreground.png` | Avant-plan de l'icône adaptative Android, fond transparent |
| `android-monochrome.svg` | `assets/android-icon-monochrome.png` | Icône à thème d'Android 13 et plus (seule l'opacité compte) |
| `splash.svg`, `splash-dark.svg` | `assets/splash-icon.png`, `assets/splash-icon-dark.png` | Écran de démarrage, thèmes clair et sombre : le dessin seul, sur fond transparent |

Le fond de l'icône adaptative est une couleur unie, `android.adaptiveIcon.backgroundColor` dans `app.json` : `#EEF2F1` pour B, `#0F5560` pour A, `#1B2A2F` pour C.

Le dessin tient dans un cadre de 100 × 100. L'avant-plan Android le place au centre du canevas de 108 dp, réduit à 80 %, pour rester dans la zone sûre de 66 dp que tous les masques (cercle, carré arrondi...) laissent visible.

L'écran de démarrage garde les fonds de l'app quelle que soit la piste (`#EEF2F1` en clair, `#121212` en sombre, plugin `expo-splash-screen` dans `app.json`) : le dessin y est en pétrole, ou dans le bleu du thème sombre.

Couleurs : celles de l'app (`src/theme.ts`), pétrole `#0F5560`, brume `#EEF2F1`, encre `#1B2A2F`, bleu du thème sombre `#8AB4F8`.
