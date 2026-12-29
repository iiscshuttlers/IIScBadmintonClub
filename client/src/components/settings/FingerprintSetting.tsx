import { useEffect, useState } from "react";
import { Fingerprint } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Switch } from "@/components/ui/switch";
import {
  BIOMETRIC_ENABLE_ERRORS,
  disableBiometricLogin,
  enableBiometricLogin,
  getBiometricEmail,
  isBiometricAvailable,
  isBiometricEnabled,
  isBiometricEnabledFor,
} from "@/lib/biometricAuth";

/**
 * Settings → Sign-in → "Fingerprint sign-in": on or off for this account on
 * this phone. The only way to turn it on after signing in with Google. Renders
 * nothing on the website, signed out, or without an enrolled finger or face.
 */
export function FingerprintSetting() {
  const { session } = useAuth();
  const user = session?.user ?? null;
  const [available, setAvailable] = useState(false);
  const [on, setOn] = useState(() => isBiometricEnabledFor(user));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    void isBiometricAvailable().then((v) => mounted && setAvailable(v));
    return () => {
      mounted = false;
    };
  }, []);
  useEffect(() => setOn(isBiometricEnabledFor(user)), [user]);

  // Still shown while on, so it can be turned off after removing every finger.
  if (!user || (!available && !on)) return null;

  const otherAccount = !on && isBiometricEnabled() ? getBiometricEmail() : null;

  const toggle = async (next: boolean) => {
    setBusy(true);
    try {
      if (next) {
        const result = await enableBiometricLogin(session);
        if (result === "ok") toast.success("Fingerprint sign-in is on");
        else if (result !== "cancelled") toast.error(BIOMETRIC_ENABLE_ERRORS[result]);
      } else {
        await disableBiometricLogin();
        toast.success("Fingerprint sign-in is off");
      }
    } finally {
      setOn(isBiometricEnabledFor(user));
      setBusy(false);
    }
  };

  return (
    <section>
      <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 px-1 flex items-center gap-1.5">
        <Fingerprint className="w-3.5 h-3.5 text-primary" aria-hidden /> Sign-in
      </h2>
      <div className="bg-card rounded-2xl shadow-sm border border-border p-4 flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <h3 id="fingerprint-setting" className="text-sm font-semibold text-foreground">Fingerprint sign-in</h3>
          <p className="text-xs text-muted-foreground mt-0.5 break-words">
            {otherAccount
              ? `On for ${otherAccount}. Turning it on here replaces that account.`
              : "After you sign out, get back in on this phone without your password. Anyone whose finger or face unlocks this phone can use it."}
          </p>
        </div>
        <Switch checked={on} disabled={busy} onCheckedChange={(v) => void toggle(v)} aria-labelledby="fingerprint-setting" />
      </div>
    </section>
  );
}
