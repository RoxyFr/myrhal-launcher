package fr.myrhal.client.mixin;

import fr.myrhal.client.LockedPacks;
import net.minecraft.server.packs.repository.Pack;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Les packs MYRHAL sont « requis » : impossible de les désactiver dans le menu. */
@Mixin(Pack.class)
public abstract class PackMixin {
    @Inject(method = "isRequired", at = @At("HEAD"), cancellable = true)
    private void myrhal$lockPack(CallbackInfoReturnable<Boolean> cir) {
        if (LockedPacks.isLocked(((Pack) (Object) this).getId())) cir.setReturnValue(true);
    }
}
