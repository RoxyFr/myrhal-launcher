package fr.myrhal.client;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.network.chat.contents.TranslatableContents;

public class MyrhalClient implements ClientModInitializer {
    @Override
    public void onInitializeClient() {
        // Retire les boutons « Solo » et « Minecraft Realms » de l'écran titre
        // et remonte les boutons suivants.
        ScreenEvents.AFTER_INIT.register((client, screen, width, height) -> {
            if (!(screen instanceof TitleScreen)) return;
            removeButton(screen, "menu.singleplayer");
            removeButton(screen, "menu.online");
        });
    }

    private static void removeButton(net.minecraft.client.gui.screens.Screen screen, String key) {
        var buttons = Screens.getWidgets(screen);
        AbstractWidget target = null;
        for (AbstractWidget w : buttons) {
            if (w.getMessage().getContents() instanceof TranslatableContents t && t.getKey().equals(key)) {
                target = w;
                break;
            }
        }
        if (target == null) return;
        int y = target.getY();
        int left = target.getX();
        int right = target.getX() + target.getWidth();
        int shift = target.getHeight() + 4;
        buttons.remove(target);
        // Ne remonte que les boutons de la colonne centrale (pas le texte
        // « Copyright Mojang » en bas à droite).
        for (AbstractWidget w : buttons) {
            boolean sameColumn = w.getX() < right && w.getX() + w.getWidth() > left;
            if (w.getY() > y && sameColumn) w.setY(w.getY() - shift);
        }
    }
}
