# Neurona · Atelier d’analyse vibratoire

Application pour importer une acquisition ferroviaire et comparer la table statistique au gradient boosting adaptatif des notebooks Neurona. Les archives de tronçons M1 et DM2 et la carte statistique proviennent du sous-module scientifique, à la révision fixée par Git.

## Utiliser la version web

[Ouvrir Neurona sur Vercel](https://neurona-demo.vercel.app/). Glisser un fichier ou choisir **Lancer l’exemple** pour analyser quatre passages réels de DM2. Au premier calcul, le navigateur télécharge le moteur scientifique. Il traite les mesures sur l’appareil et conserve les rapports dans ce navigateur. Le bouton de téléchargement exporte les prédictions en CSV. Pour une campagne de plusieurs gigaoctets, utiliser la station Python décrite ci-dessous.

Le navigateur utilise scikit-learn 1.7.0 avec Pyodide 0.28.3 et la station utilise scikit-learn 1.9.1. Sur les quatre passages de l’exemple, la table donne 76,20 mg dans les deux cas. Le boosting donne 64,50 mg dans le navigateur et 64,48 mg sur la station.

## Lancer la station

Dans la version à télécharger, décompresser le dossier puis lancer `python3.12 lancer.py`. Le premier démarrage installe les dépendances et ouvre le navigateur. Les démarrages suivants réutilisent l’environnement installé.

Depuis la racine du dépôt, avec Python 3.12 et Git :

```sh
git submodule update --init --depth 1
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py
```

Ouvrir http://127.0.0.1:43075. Le calcul et les imports restent sur la station. Les résultats se trouvent dans `~/.local/share/neurona-atelier`. La variable `NEURONA_APP_DATA` permet de changer ce répertoire. Utiliser `--port` pour changer le port.

## Importer

Glisser une acquisition dans la zone de dépôt lance son analyse. Un CSV capteur brut au format Alstom, un groupe de CSV simultanés ou un ZIP de la même acquisition sont acceptés. Les noms officiels indiquent le capteur. Pour un unique CSV brut renommé, sélectionner sa position moteur. Les positions prises en charge sont B1-TM1, B1-TM2, B2-TM1 et B2-TM2. La chaîne GPS du notebook extrait les passages et les tronçons admissibles de 20 m. Une acquisition doit comporter une traversée GPS exploitable. L’import est limité à 10 Gio.

Le CSV de tronçons téléchargeable dans l’application contient quatre passages réels de DM2. Il sert également de modèle de format pour une nouvelle rame : `leg,sensor,speed,delta,vrms,bin,voie,direction,start,stop`, avec `train` facultatif. Les temps sont les bornes du support en millisecondes Unix, `bin` l’indice du tronçon de 20 m, `vrms` en g, `speed` et `delta` en km/h. Un fichier représente une rame. Les CSV bruts sont supprimés après le calcul.

## Calcul

L’application appelle les fonctions Encoder, fit_classic et infer_classic de l’expérience de boosting et réutilise la géométrie ainsi que l’extraction du projet scientifique. À la date des données importées, seules les campagnes entièrement antérieures sont disponibles pour démarrer. Les fenêtres déjà acquises forment l’historique de flotte, et les passages terminés de l’import forment le préfixe propre à la rame. Les deux modèles prédisent avant d’intégrer le passage courant. Sans historique antérieur, le premier passage sert uniquement au calage. Chaque import est une analyse indépendante.

Les résultats comprennent l’erreur absolue moyenne (mg) par passage, la moyenne de ces erreurs, les tronçons observés plusieurs fois dans le même sens, et toutes les prédictions exportables en CSV. Le tableau des rapports par tronçon est descriptif. Le classement d’inspection validé du notebook sur les archives est consultable dans Références. Les performances sur une troisième rame doivent être établies sur ses mesures.

Quand M1 est chronologiquement disponible, l’application applique aussi la table gelée du projet et ses seuils P90 et P99. Le champ facultatif `peak` du CSV de tronçons permet de tester les pics. Les dénominateurs du rapport comptent uniquement les mesures pour lesquelles le seuil est défini.
