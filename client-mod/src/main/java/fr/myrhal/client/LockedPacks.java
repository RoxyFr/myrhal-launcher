package fr.myrhal.client;

import java.util.List;

/** Packs de ressources obligatoires, du moins au plus prioritaire. */
public final class LockedPacks {
    /** Préfixes d'identifiant (« file/ » + nom du fichier). */
    public static final List<String> PREFIXES = List.of("file/Sapixcraft", "file/Myrhal");

    private LockedPacks() {}

    /** Rang du pack dans la liste des packs obligatoires, ou -1. */
    public static int rank(String id) {
        for (int i = 0; i < PREFIXES.size(); i++) {
            if (id.startsWith(PREFIXES.get(i))) return i;
        }
        return -1;
    }

    public static boolean isLocked(String id) {
        return rank(id) >= 0;
    }
}
