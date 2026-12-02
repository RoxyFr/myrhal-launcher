package fr.myrhal.client.mixin;

import net.minecraft.client.gui.Gui;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

/**
 * La liste des serveurs n'est jamais affichée : en quittant le serveur (ou
 * après une déconnexion), le joueur revient au menu principal. Impossible
 * donc d'ajouter un autre serveur.
 */
@Mixin(Gui.class)
public abstract class GuiMixin {
    @ModifyVariable(method = "setScreen", at = @At("HEAD"), argsOnly = true)
    private Screen myrhal$noServerList(Screen screen) {
        return screen instanceof JoinMultiplayerScreen ? new TitleScreen() : screen;
    }
}
