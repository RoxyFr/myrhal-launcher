package fr.myrhal.client.mixin;

import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.model.player.PlayerModel;
import net.minecraft.client.renderer.entity.state.AvatarRenderState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Têtes des autres joueurs invisibles après l'inventaire (bug de Spatial GUI).
 *
 * Spatial GUI cache la tête du modèle joueur quand sa caméra passe près de la
 * nôtre (ouverture de l'inventaire en 1re personne), mais ne la réaffiche qu'au
 * prochain rendu de NOTRE joueur — jamais en 1re personne. Le modèle étant
 * partagé, tous les autres joueurs restaient sans tête jusqu'à F5.
 * Le jeu remet déjà corps, bras, jambes et calques visibles à chaque rendu,
 * mais pas la tête : on la remet visible ici, avant que les mods (Spatial GUI
 * compris, injecté en fin de méthode) ne décident de la cacher pour ce rendu.
 */
@Mixin(PlayerModel.class)
public abstract class PlayerHeadMixin {
    @Inject(method = "setupAnim(Lnet/minecraft/client/renderer/entity/state/AvatarRenderState;)V", at = @At("HEAD"))
    private void myrhal$showHead(AvatarRenderState state, CallbackInfo ci) {
        ((HumanoidModel<?>) (Object) this).head.visible = true;
    }
}
