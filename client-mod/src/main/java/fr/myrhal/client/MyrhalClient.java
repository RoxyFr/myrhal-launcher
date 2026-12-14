package fr.myrhal.client;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.screen.v1.ScreenEvents;
import net.fabricmc.fabric.api.client.screen.v1.Screens;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.SpriteIconButton;
import net.minecraft.client.gui.screens.ConfirmLinkScreen;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.resources.Identifier;

import java.net.URI;

public class MyrhalClient implements ClientModInitializer {
    /** Adresse du serveur rejoint par le bouton « Jouer ». */
    public static final String SERVER_ADDRESS = "valkyrie.row-hosting.fr:25055";
    public static final String SERVER_NAME = "MYRHAL";

    @Override
    public void onInitializeClient() {
        ScreenEvents.AFTER_INIT.register((client, screen, width, height) -> {
            if (!(screen instanceof TitleScreen)) return;
            // Retire « Solo » et « Minecraft Realms » et remonte les boutons suivants.
            removeButton(screen, "menu.singleplayer");
            removeButton(screen, "menu.online");
            // « Multijoueur » devient « Jouer » (traduit) et rejoint directement le serveur.
            replacePlayButton(screen);
            // Liens officiels en haut à gauche (fenêtre de confirmation vanilla avant d'ouvrir le navigateur).
            addSocialButton(screen, 0, "Discord", "discord", "https://discord.gg/7UWvUwyk9R");
            addSocialButton(screen, 1, "TikTok", "tiktok", "https://www.tiktok.com/@myrhal_");
            addSocialButton(screen, 2, "YouTube", "youtube", "https://www.youtube.com/@Myrhal");
        });
    }

    private static void addSocialButton(Screen screen, int index, String name, String icon, String url) {
        SpriteIconButton button = SpriteIconButton.builder(Component.literal(name), ConfirmLinkScreen.confirmLink(screen, URI.create(url)), true)
                .size(20, 20)
                .sprite(Identifier.fromNamespaceAndPath("myrhal-client", "icon/" + icon), 15, 15)
                .withTootip()
                .build();
        button.setPosition(4 + index * 24, 4);
        Screens.getWidgets(screen).add(button);
    }

    private static AbstractWidget find(Screen screen, String key) {
        for (AbstractWidget w : Screens.getWidgets(screen)) {
            if (w.getMessage().getContents() instanceof TranslatableContents t && t.getKey().equals(key)) return w;
        }
        return null;
    }

    private static void replacePlayButton(Screen screen) {
        var widgets = Screens.getWidgets(screen);
        AbstractWidget multiplayer = find(screen, "menu.multiplayer");
        if (multiplayer == null) return;
        Button play = Button.builder(Component.translatable("myrhal-client.menu.play"), b -> joinServer(screen))
                .bounds(multiplayer.getX(), multiplayer.getY(), multiplayer.getWidth(), multiplayer.getHeight())
                .build();
        widgets.set(widgets.indexOf(multiplayer), play);
    }

    private static void joinServer(Screen parent) {
        ServerData data = new ServerData(SERVER_NAME, SERVER_ADDRESS, ServerData.Type.OTHER);
        ConnectScreen.startConnecting(parent, Minecraft.getInstance(), ServerAddress.parseString(SERVER_ADDRESS), data, false, null);
    }

    private static void removeButton(Screen screen, String key) {
        var widgets = Screens.getWidgets(screen);
        AbstractWidget target = find(screen, key);
        if (target == null) return;
        int y = target.getY();
        int left = target.getX();
        int right = target.getX() + target.getWidth();
        int shift = target.getHeight() + 4;
        widgets.remove(target);
        // Ne remonte que les boutons de la colonne centrale. Le texte « Copyright Mojang »
        // reste collé en bas à droite : dans une petite fenêtre il est assez large pour
        // chevaucher la colonne, d'où le test sur le bas de l'écran.
        int bottom = screen.height - 20;
        for (AbstractWidget w : widgets) {
            boolean sameColumn = w.getX() < right && w.getX() + w.getWidth() > left;
            if (w.getY() > y && w.getY() < bottom && sameColumn) w.setY(w.getY() - shift);
        }
    }
}
