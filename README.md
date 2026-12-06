# Neurona · Voie ou train ?

[Ouvrir la démonstration](https://neurona-demo.vercel.app/) · [Explorer la ligne](https://neurona-demo.vercel.app/#ligne) · [Rejouer l’apprentissage](https://neurona-demo.vercel.app/#apprentissage)

[Quel modèle pour une nouvelle rame ?](https://neurona-demo.vercel.app/#modele)

Une enquête de maintenance ferroviaire pour le Data Challenge IA Pau, sujet Alstom. Les flèches permettent de parcourir les scènes. Les deux curseurs fonctionnent aussi au clavier. Le site statique se sert depuis la racine, sans build ni calcul distant.

## Reproduire les résultats affichés

Depuis ce dépôt et un checkout du [projet scientifique](https://github.com/EwenBourgeat/neurona), utiliser la révision indiquée dans `resultats.json` et lancer la commande suivante.

```sh
python3 tools/export_results.py ../neurona
python3 -m http.server 8000
```

Pour ouvrir la présentation depuis un fichier local, films inclus, générer le secours avec `python3 tools/build_offline.py Neurona.html`.

Le script lit uniquement les définitions et résultats versionnés. Il projette explicitement les champs utilisés par le site.

- La ligne est une abscisse schématique. Chaque case présente la médiane des rapports mesuré/attendu de la carte, pour la voie et le sens choisis, avec au moins deux passages distincts. Les interruptions de la courbe indiquent un support insuffisant. Les chocs comptent les passages distincts avec confirmation à la tolérance publiée. Les fiches proviennent de `reports/final/top.csv`. Leurs médianes de Vrms portent sur les observations concordantes du lieu et peuvent différer de celles d’une seule case.
- Les rapports des moteurs B2 proviennent de `experiments/ft3-decouverte/b2_secteurs.csv` (tous les passages). Les scores du rejeu proviennent de `apprentissage_horizons.csv`, apprentissage conjoint, et sont vérifiés contre `apprentissage_tableau.csv`. La table dispose en plus d’une mesure à chaque passage dans `jumeau_horizon.csv`, méthode `adapte`. L’export vérifie le même horizon et la concordance aux budgets communs. Les deux autres modèles affichent un tiret aux budgets non évalués. Le chiffre énergétique couvre le rejeu complet du produit Docker sur l’hôte Ubuntu dans `reports/final/energie.md`.
- La scène « Quel modèle ? » reprend les deux tableaux de la section « Le modèle d’IA retenu » du carnet `notebooks/comparaison_ia.ipynb`. La scène des rames relit `reports/final/profils_vitesse.csv` pour B2-TM1 avec les critères de `notebooks/neurona_alstom.ipynb`. La courbe commune est la moyenne des deux médianes aux classes de vitesse partagées.
- Les trois modèles du rejeu sont la table auto-calibrée, HistGradientBoostingRegressor de scikit-learn et le réseau profond réappris. La source et la portée de chaque résultat sont accessibles à la dernière étape.

## Images et mouvement

Les films et affiches proviennent de la maquette Three.js fournie dans `maquette/`. Le décor est illustratif. Le rendu est précalculé pour que le visiteur puisse ouvrir la démo sans WebGL. La préférence de mouvement réduit, l’économie de données signalée par le navigateur et une cadence insuffisante activent le mode images fixes.

Pour régénérer les médias, installer Playwright pour Python dans un environnement local et disposer de Chrome, de FFmpeg avec libx264/libwebp et du paquet npm three@0.165.0. Le script sert uniquement les ressources locales pendant le rendu.

```sh
npm install --prefix /tmp/neurona-render three@0.165.0
python tools/render_scene.py /tmp/neurona-render/node_modules/three --chrome /usr/bin/google-chrome
```

Décor et textures CC0 de Poly Haven. [Alps Field](https://polyhaven.com/a/alps_field), [Leafy Grass](https://polyhaven.com/a/leafy_grass), [Rocks Ground 02](https://polyhaven.com/a/rocks_ground_02). Les retouches sont documentées dans [les crédits de la maquette](maquette/assets/SOURCES.md).
