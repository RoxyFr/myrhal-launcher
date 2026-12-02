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
        // Retire le bouton « Solo » de l'écran titre et remonte les boutons suivants.
        ScreenEvents.AFTER_INIT.register((client, screen, width, height) -> {
            if (!(screen instanceof TitleScreen)) return;
            var buttons = Screens.getWidgets(screen);
            AbstractWidget solo = null;
            for (AbstractWidget w : buttons) {
                if (w.getMessage().getContents() instanceof TranslatableContents t
                        && t.getKey().equals("menu.singleplayer")) {
                    solo = w;
                    break;
                }
            }
            if (solo == null) return;
            int y = solo.getY();
            int shift = solo.getHeight() + 4;
            buttons.remove(solo);
            for (AbstractWidget w : buttons) {
                if (w.getY() > y) w.setY(w.getY() - shift);
            }
        });
    }
}
