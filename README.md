# Neurona · À bord du métro

[Ouvrir l’animation](https://neurona-demo.vercel.app/)

Faites défiler la page pour suivre le train jusqu’au capteur, voir le repère sur la voie, puis reconnaître le bogie à faire examiner. Le bouton « Lire le récit » parcourt le même plan en une minute environ. Les flèches du clavier et le bouton en bas de l’écran permettent aussi d’avancer.

La caméra, le train et les repères partagent une seule scène Three.js issue de la maquette de l’équipe. Le déplacement des roues et des traverses suit le défilement. Les repères verts illustrent le raisonnement sur un décor schématique. Les deux valeurs affichées proviennent des résultats agrégés du [projet scientifique](https://github.com/EwenBourgeat/neurona), à la révision consignée dans `archive/resultats.json`.

## Ouvrir et emporter le récit

Le site se sert depuis la racine sans build. Pour le tester localement et créer un fichier de secours autonome, exécuter les commandes suivantes.

```sh
python3 tools/build_story.py --offline Neurona.html
python3 -m http.server 8000
```

Le fichier `Neurona.html` s’ouvre directement dans un navigateur. Les appareils sans accélération graphique, les machines dont la cadence reste basse et le fichier autonome utilisent un film précalculé avec la même caméra. La connexion et le processeur graphique restent facultatifs pour le secours.

## Reproduire le film

Avec Python, Playwright, Chrome et FFmpeg (libx264), lancer `python3 tools/render_film.py`. Sur un poste Linux avec affichage et GPU, l’option `--gpu` accélère le rendu. Le script sert les ressources en local et appelle le même moteur de scène à chaque position, dans l’ordre du défilement. `--cache <dossier>` permet de reprendre une génération interrompue en réutilisant ses images. Choisir un dossier vide pour un nouveau plan.

Décor et textures CC0 de Poly Haven. [Alps Field](https://polyhaven.com/a/alps_field), [Leafy Grass](https://polyhaven.com/a/leafy_grass), [Rocks Ground 02](https://polyhaven.com/a/rocks_ground_02). Les retouches sont documentées dans [la maquette](maquette/assets/SOURCES.md). Three.js r165 et ses modules sont distribués sous [licence MIT](vendor/LICENSE).

[L’ancienne présentation détaillée est conservée dans archive/](archive/).
