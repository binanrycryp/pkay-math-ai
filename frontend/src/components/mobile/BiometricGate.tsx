import { useEffect, useState } from "react";
import { Fingerprint, Loader2 } from "lucide-react";
import { authenticate, biometricStatus } from "../../lib/platform";

interface Props {
  locked: boolean;
  onUnlock: () => void;
}

/**
 * Shown before the app content when the user turned on the biometric lock.
 * Authentication is attempted once on mount; if the device has no enrolled
 * biometrics the gate explains why and offers a retry instead of trapping them.
 */
export function BiometricGate({ locked, onUnlock }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!locked) return;
    let alive = true;
    setBusy(true);
    void (async () => {
      const status = await biometricStatus();
      if (!alive) return;
      if (!status.available || !status.enrolled) {
        setBusy(false);
        setMessage("ឧបករណ៍នេះមិនមានស្នាមម្រាមដៃដែលបានចុះឈ្មោះទេ។ អ្នកអាចបិទការចាក់សោនៅក្នុងការកំណត់។");
        onUnlock();
        return;
      }
      const ok = await authenticate("ដោះសោ Pkay Math AI");
      if (!alive) return;
      setBusy(false);
      if (ok) onUnlock();
      else setMessage("ការផ្ទៀងផ្ទាត់មិនបានជោគជ័យ។ សូមព្យាយាមម្ដងទៀត។");
    })();
    return () => {
      alive = false;
    };
  }, [locked, onUnlock]);

  if (!locked) return null;

  return (
    <div className="bg-page fixed inset-0 z-70 flex flex-col items-center justify-center gap-4 px-8">
      <span className="border-line bg-field text-primary grid size-16 place-items-center rounded-3xl border">
        <Fingerprint className="size-8" aria-hidden />
      </span>
      <div className="text-center">
        <p className="text-primary text-[15px] font-semibold">Pkay Math AI</p>
        <p className="text-secondary mt-1 text-[12.5px]">
          {busy ? "កំពុងផ្ទៀងផ្ទាត់…" : (message ?? "ចុចដើម្បីដោះសោ")}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          setMessage(null);
          setBusy(true);
          void authenticate("ដោះសោ Pkay Math AI").then((ok) => {
            setBusy(false);
            if (ok) onUnlock();
            else setMessage("ការផ្ទៀងផ្ទាត់មិនបានជោគជ័យ។");
          });
        }}
        disabled={busy}
        className="bg-primary text-on-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[13px] font-semibold disabled:opacity-60"
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Fingerprint className="size-4" aria-hidden />}
        ដោះសោ
      </button>
    </div>
  );
}
