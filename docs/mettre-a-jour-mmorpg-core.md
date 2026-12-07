# Mettre à jour mmorpg-core (depuis GitHub, sans rien installer)

1. Sur GitHub : **Releases** → brouillon **« Dépôt mmorpg-core »** → **Edit**.
2. Glisser le nouveau fichier `mmorpg-core-X.Y.Z.jar` dans la zone des fichiers, puis **Save draft**.
   Le brouillon n'est visible que des membres du dépôt : le jar en clair n'est jamais public.
3. **Actions** → **« Mettre à jour mmorpg-core »** → **Run workflow**.

Le workflow (`.github/workflows/update-core.yml`) :
- vérifie que le jar est bien le mod `mmorpg` (et affiche sa version de Minecraft) ;
- le chiffre avec le secret `MYRHAL_MOD_KEY` et l'envoie dans la Release `modpack` ;
- met à jour `modpack/manifest.json` (et augmente la version du modpack) sur `main` ;
- retire le jar en clair du brouillon.

Les joueurs reçoivent la nouvelle version au prochain clic sur **Jouer** : pas de nouvelle version du launcher.
Une mise à jour du mod ne déclenche pas l'avertissement de suppression.

En local (si besoin) : `node scripts/update-core.mjs <mmorpg-core-X.Y.Z.jar> --upload`, puis commit + push de `modpack/`.
