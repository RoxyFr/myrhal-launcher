package fr.myrhal.client.mixin;

import fr.myrhal.client.LockedPacks;
import net.minecraft.server.packs.PackSelectionConfig;
import net.minecraft.server.packs.repository.Pack;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Les packs MYRHAL sont « requis » (impossible de les désactiver) et à
 * « position fixe » en haut de la liste (impossible de les déplacer).
 */
@Mixin(Pack.class)
public abstract class PackMixin {
    private static final PackSelectionConfig MYRHAL_LOCKED = new PackSelectionConfig(true, Pack.Position.TOP, true);

    private boolean myrhal$locked() {
        return LockedPacks.isLocked(((Pack) (Object) this).getId());
    }

    @Inject(method = "selectionConfig", at = @At("HEAD"), cancellable = true)
    private void myrhal$selectionConfig(CallbackInfoReturnable<PackSelectionConfig> cir) {
        if (myrhal$locked()) cir.setReturnValue(MYRHAL_LOCKED);
    }

    @Inject(method = "isRequired", at = @At("HEAD"), cancellable = true)
    private void myrhal$isRequired(CallbackInfoReturnable<Boolean> cir) {
        if (myrhal$locked()) cir.setReturnValue(true);
    }

    @Inject(method = "isFixedPosition", at = @At("HEAD"), cancellable = true)
    private void myrhal$isFixedPosition(CallbackInfoReturnable<Boolean> cir) {
        if (myrhal$locked()) cir.setReturnValue(true);
    }

    @Inject(method = "getDefaultPosition", at = @At("HEAD"), cancellable = true)
    private void myrhal$getDefaultPosition(CallbackInfoReturnable<Pack.Position> cir) {
        if (myrhal$locked()) cir.setReturnValue(Pack.Position.TOP);
    }
}
