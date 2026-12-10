/**
 * Réglages fixes du launcher.
 * Ce qui n'est pas encore décidé pour le serveur est marqué « PROVISOIRE ».
 */
export const CONFIG = {
  /** Manifeste du modpack (liste des fichiers à installer). */
  manifestUrl:
    process.env.MYRHAL_MANIFEST_URL ||
    'https://raw.githubusercontent.com/RoxyFr/myrhal-launcher/main/modpack/manifest.json',
  /**
   * Réglages du site (Pages CMS). « launcher.enabled » à false = launcher
   * temporairement fermé (voir access.ts).
   */
  siteSettingsUrl:
    process.env.MYRHAL_SITE_SETTINGS_URL ||
    'https://raw.githubusercontent.com/RoxyFr/Myrhal/main/src/data/cms/site.json',
  /** Flux RSS des actualités du site officiel. */
  newsUrl: 'https://roxyfr.github.io/Myrhal/rss.xml',
  /** Dépôt GitHub du launcher (Releases). */
  githubRepo: 'RoxyFr/myrhal-launcher',
  links: {
    site: 'https://roxyfr.github.io/Myrhal/',
    download: 'https://roxyfr.github.io/Myrhal/telechargement/',
    conditions: 'https://roxyfr.github.io/Myrhal/conditions/',
    discord: 'https://discord.gg/7UWvUwyk9R',
  },
  /**
   * Identifiant d'application Microsoft utilisé pour la connexion.
   * Valeur par défaut de la bibliothèque msmc. À remplacer par l'identifiant
   * de l'application Azure MYRHAL une fois validée par Mojang.
   */
  microsoftClientId: '00000000402b5328',
  /**
   * Serveur rejoint par « Connexion automatique » (Réglages › Minecraft)
   * quand le manifeste n'en donne pas.
   */
  serverAddress: 'valkyrie.row-hosting.fr',
  serverPort: 25055,
  /** Mémoire par défaut donnée au jeu (Mo). */
  defaultMaxMemoryMb: 4096,
} as const;
