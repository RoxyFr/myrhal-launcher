package fr.myrhal.client.mixin;

import fr.myrhal.client.LockedPacks;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import net.minecraft.server.packs.repository.Pack;
import net.minecraft.server.packs.repository.PackRepository;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Garde les packs MYRHAL tout en haut de la liste (priorité maximale),
 * dans l'ordre : Sapixcraft puis Myrhal (le menu Myrhal passe au-dessus).
 */
@Mixin(PackRepository.class)
public abstract class PackRepositoryMixin {
    @Inject(method = "rebuildSelected", at = @At("RETURN"), cancellable = true)
    private void myrhal$orderLockedPacks(Collection<String> ids, CallbackInfoReturnable<List<Pack>> cir) {
        List<Pack> selected = cir.getReturnValue();
        if (selected.stream().noneMatch(p -> LockedPacks.isLocked(p.getId()))) return;
        List<Pack> result = new ArrayList<>();
        List<Pack> locked = new ArrayList<>();
        for (Pack p : selected) (LockedPacks.isLocked(p.getId()) ? locked : result).add(p);
        locked.sort(Comparator.comparingInt(p -> LockedPacks.rank(p.getId())));
        result.addAll(locked);
        cir.setReturnValue(result);
    }
}
