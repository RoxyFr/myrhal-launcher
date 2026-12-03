# MYRHAL Launcher

Launcher officiel du serveur Minecraft **MYRHAL** (MMORPG, en développement).

Il installe Minecraft, Fabric, Java et tous les mods du serveur, puis lance le jeu.
Le joueur n'a rien d'autre à installer.

- Site : https://roxyfr.github.io/myrhal-site/
- Discord : https://discord.gg/7UWvUwyk9R

> **Statut :** serveur en développement. L'adresse du serveur n'existe pas
> encore : tant qu'elle n'est pas renseignée, le launcher ouvre le menu
> principal du jeu sans connexion automatique.

## Télécharger

Dernière version dans l'onglet [Releases](https://github.com/RoxyFr/myrhal-launcher/releases/latest).

| Système | Fichier | État |
|---|---|---|
| Linux 64 bits | `MYRHAL-Launcher-x.y.z.AppImage` | disponible |
| Windows 10/11 64 bits | `MYRHAL-Launcher-Setup-x.y.z.exe` | disponible |

Sous Windows : lancer l'installateur. Il s'installe sans droits administrateur
et crée un raccourci sur le bureau. Le fichier n'étant pas signé, Windows
peut afficher « Windows a protégé votre ordinateur » : cliquer sur
« Informations complémentaires » puis « Exécuter quand même ».

Sous Linux : rendre le fichier exécutable (clic droit → Propriétés → Exécutable,
ou `chmod +x MYRHAL-Launcher-*.AppImage`), puis le lancer.

**Mises à jour** : à chaque démarrage, le launcher vérifie les Releases GitHub.
Si une nouvelle version existe, une fenêtre propose « Faire la mise à jour » :
la nouvelle AppImage remplace l'ancienne (même dossier), puis le launcher
redémarre. Vérification manuelle : Réglages → « Rechercher une mise à jour ».

## Ce que fait le launcher

1. Connexion avec un compte **Microsoft** possédant Minecraft Java Edition.
2. Lecture du manifeste [`modpack/manifest.json`](modpack/manifest.json).
3. Installation ou mise à jour de :
   - Minecraft **26.3** et Fabric Loader **0.20.1** ;
   - Java officiel de Mojang (version demandée par le jeu) ;
   - les mods, packs de ressources et le shader du modpack.
4. Lancement du jeu (connexion directe au serveur dès que son adresse existe).

Dossier du jeu : `~/.local/share/myrhal` (Linux), `%APPDATA%\.myrhal` (Windows).
Il est séparé du `.minecraft` habituel.

Logs : Réglages → « Ouvrir les logs » (dossier `logs` du jeu : `latest.log` de
Minecraft, `jeu-launcher.txt`, `launcher.txt`).

⚠ Le dossier `mods` est géré par le launcher : un mod ajouté à la main y est
supprimé au lancement suivant.

## Réglages du launcher

- **Minecraft** : résolution de la fenêtre, plein écran, connexion automatique au serveur, jeu détaché (le launcher se ferme au lancement ; sinon il revient à la fin de la partie et fermer le launcher ferme le jeu).
- **Mods** : mods optionnels à activer/désactiver (liste « optionalMods » de `modpack/source.json`, aujourd'hui Simple Voice Chat), shader actif (bouton + pour ajouter un .zip), « Vérifier / réparer » les fichiers.
- **Java** : RAM max et RAM min, avec la mémoire totale et disponible de l'ordinateur.
- La connexion automatique utilise `server.address` du manifeste, sinon `serverAddress` de `src/main/config.ts` (PROVISOIRE : hypixel.net).

## Contenu du modpack

- **Mods** : MMORPG Core (mod du serveur) + 28 mods publics (Fabric API, Sodium,
  Iris, Simple Voice Chat…). Liste exacte dans le manifeste.
- **Packs de ressources activés** : A Good Place Sample Pack, AppleSkin x
  Sapixcraft, Sapixcraft 32x.
- **Shader** : Complementary Unbound, installé mais désactivé (à activer dans
  Options → Vidéo → Shaders si le PC le permet).

Les mods publics sont téléchargés directement depuis Modrinth ou CurseForge.
Seuls le mod MYRHAL et le petit pack « A Good Place Sample Pack » sont hébergés
dans la Release [`modpack`](https://github.com/RoxyFr/myrhal-launcher/releases/tag/modpack).

Le mod MYRHAL y est **chiffré** (AES-256-GCM). Cela empêche seulement de le
récupérer directement depuis GitHub : une fois installé, il est en clair dans
le dossier `mods` du joueur.

## Mod client MYRHAL (`client-mod/`)

Petit mod Fabric ajouté au modpack : retire « Solo » et « Realms », remplace
« Multijoueur » par « Jouer » (traduit) qui rejoint directement le serveur
(adresse provisoire : `SERVER_ADDRESS` dans `MyrhalClient.java`), cache la liste
des serveurs, et verrouille les packs Myrhal (1er) et Sapixcraft (2e).
Compilation : `cd client-mod && gradle build` (puis changer le nom du .jar dans
`modpack/source.json` → `extraMods`).

## Mettre à jour le modpack

Depuis l'instance Prism Launcher de référence :

```bash
npm run modpack -- ~/.var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/instances/Baltmods
gh release upload modpack modpack/out/* --clobber
git add modpack && git commit -m "Modpack : …" && git push
```

Réglages (mods exclus, packs activés, version, adresse du serveur) :
[`modpack/source.json`](modpack/source.json). Les joueurs reçoivent la mise à
jour au prochain clic sur « Jouer » (sans nouvelle version du launcher).

La clé de chiffrement n'est jamais dans le dépôt : elle est dans
`~/.config/myrhal-launcher/mod-key` (machine de RoxyFr) et dans le secret
GitHub `MYRHAL_MOD_KEY`.

## Publier une version du launcher

1. Changer `version` dans `package.json` et écrire les nouveautés dans
   `build/release-notes.md` (affichées dans la fenêtre de mise à jour).
2. `git tag vX.Y.Z && git push --tags`

GitHub Actions teste l'installation (Linux et Windows), compile l'AppImage
et l'installateur `.exe`, puis les publie dans la même Release.

3. **Toujours** mettre à jour le site : `~/Projets/myrhal-site/src/config/launcher.ts`
   (`url`, `version`, `size` de chaque fichier + `version` et `releaseNotesUrl`),
   puis publier le site.

## Développement

Node 22. Electron + TypeScript, bundle esbuild.

```bash
npm ci
npm start                 # compile et ouvre le launcher
npm run typecheck
npm run dist:linux        # AppImage locale dans release/
```

Test sans compte Microsoft (local uniquement, solo hors ligne) :
`MYRHAL_OFFLINE_TEST=Pseudo npm start`.

## À faire / provisoire

- Adresse du serveur : **non définie** (`server.address` dans `modpack/source.json`).
- Connexion Microsoft : utilise pour l'instant l'identifiant d'application par
  défaut de la bibliothèque `msmc`. À remplacer par une application Azure MYRHAL
  validée par Mojang (`src/main/config.ts`).
- Signature de code Windows : absente (avertissement SmartScreen au premier lancement).
