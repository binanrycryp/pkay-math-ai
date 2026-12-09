import { useEffect, useState } from "react";
import { Download, Fingerprint, LogOut, Server, Share2, ShieldCheck } from "lucide-react";
import { appInfo, defaultApiBase, getApiBase, type NativeAppInfo } from "../../lib/platform";
import type { Settings } from "../../lib/settings";

interface Props {
  info: { rag_chunks: number; llm_mode: string } | null;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onSignOut: () => void;
  onShareApp: () => void;
  onExportChat?: () => void;
  canExport?: boolean;
}

function Row({
  icon,
  title,
  hint,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 px-1 py-2.5">
      <span className="text-secondary grid size-8 shrink-0 place-items-center">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-primary text-[13.5px] font-medium">{title}</p>
        {hint ? <p className="text-tertiary text-[11px] leading-4">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${
        checked ? "bg-accent" : "bg-field"
      }`}
    >
      <span
        className={`absolute top-0.5 size-5 rounded-full bg-white transition-all ${
          checked ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

/** Mobile settings body: account, connection, security, sharing and version. */
export function MobileSettings({
  info,
  settings,
  onChange,
  onSignOut,
  onShareApp,
  onExportChat,
  canExport,
}: Props) {
  const [base, setBase] = useState(settings.apiBase || getApiBase());
  const [saved, setSaved] = useState(false);
  const [native, setNative] = useState<NativeAppInfo | null>(null);

  useEffect(() => {
    void appInfo().then(setNative);
  }, []);

  // If the stored origin changes elsewhere (or loads after mount), follow it.
  useEffect(() => {
    setBase(settings.apiBase);
  }, [settings.apiBase]);

  return (
    <div className="space-y-4">
      <section className="border-line/50 bg-field/30 rounded-xl border p-3">
        <p className="text-primary text-[13.5px] font-semibold">សិស្ស</p>
        <p className="text-tertiary mt-0.5 text-[11.5px]">
          {info?.llm_mode ?? "offline"} · {info?.rag_chunks ?? 0} កថាខណ្ឌ
        </p>
      </section>

      <section>
        <h3 className="text-secondary mb-1 px-1 text-[11px] font-semibold tracking-wide uppercase">
          ការតភ្ជាប់
        </h3>
        <div className="border-line/50 bg-field/25 rounded-xl border px-3">
          <Row
            icon={<Server className="size-4" />}
            title="ម៉ាស៊ីនមេ (HTTPS)"
            hint="ប្រើសម្រាប់សាកល្បងលើទូរស័ព្ទ"
          >
            <span className="sr-only">URL</span>
          </Row>
          <div className="flex items-center gap-2 pb-2.5">
            <input
              value={base}
              onChange={(event) => {
                setBase(event.target.value);
                setSaved(false);
              }}
              placeholder="https://math.pkay.fun"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="border-line bg-chat text-primary placeholder:text-tertiary min-w-0 flex-1 rounded-lg border px-2.5 py-2 text-[12.5px] outline-none"
            />
            <button
              type="button"
              onClick={() => {
                onChange({ apiBase: base.trim() || defaultApiBase() });
                setSaved(true);
              }}
              className="bg-primary text-on-primary shrink-0 cursor-pointer rounded-lg px-3 py-2 text-[12px] font-semibold"
            >
              {saved ? "បានរក្សា" : "រក្សាទុក"}
            </button>
          </div>
        </div>
      </section>

      <section>
        <h3 className="text-secondary mb-1 px-1 text-[11px] font-semibold tracking-wide uppercase">
          សុវត្ថិភាព
        </h3>
        <div className="border-line/50 bg-field/25 divide-line/30 rounded-xl border px-3 divide-y">
          <Row
            icon={<Fingerprint className="size-4" />}
            title="ចាក់សោដោយស្នាមម្រាមដៃ"
            hint="ស្នើសុំស្នាមម្រាមដៃរាល់ពេលបើកកម្មវិធី"
          >
            <Toggle
              checked={settings.biometricLock}
              onChange={(v) => onChange({ biometricLock: v })}
              label="ចាក់សោដោយស្នាមម្រាមដៃ"
            />
          </Row>
          <Row
            icon={<ShieldCheck className="size-4" />}
            title="សម្ងាត់ផ្ទុកក្នុង Android Keystore"
            hint={native?.secure_storage ?? "keystore"}
          >
            <span className="text-tertiary text-[11px]">បានបើក</span>
          </Row>
        </div>
      </section>

      <section>
        <h3 className="text-secondary mb-1 px-1 text-[11px] font-semibold tracking-wide uppercase">
          កម្មវិធី
        </h3>
        <div className="border-line/50 bg-field/25 divide-line/30 rounded-xl border px-3 divide-y">
          <Row icon={<Share2 className="size-4" />} title="ចែករំលែកកម្មវិធី">
            <button
              type="button"
              onClick={onShareApp}
              className="text-primary cursor-pointer text-[12px] font-semibold"
            >
              ចែករំលែក
            </button>
          </Row>
          {onExportChat ? (
            <Row icon={<Download className="size-4" />} title="ទាញយកការសន្ទនានេះ">
              <button
                type="button"
                onClick={onExportChat}
                disabled={!canExport}
                className="text-primary cursor-pointer text-[12px] font-semibold disabled:opacity-40"
              >
                ទាញយក
              </button>
            </Row>
          ) : null}
          <Row icon={<LogOut className="size-4" />} title="ចាកចេញពីគណនី">
            <button
              type="button"
              onClick={onSignOut}
              className="text-primary cursor-pointer text-[12px] font-semibold"
            >
              ចាកចេញ
            </button>
          </Row>
        </div>
      </section>

      <p className="text-tertiary px-1 text-center text-[11px] leading-relaxed">
        Pkay Math AI {native?.version ?? "0.2.0"} · {native?.platform ?? "web"} ·{" "}
        {native?.identifier ?? "fun.pkay.mathai"}
      </p>
      <p className="text-tertiary px-1 pb-1 text-center text-[10.5px] leading-relaxed">
        រក្សាទុកដោយសុវត្ថិភាពក្នុងឧបករណ៍ · ភ្ជាប់តាម HTTPS
      </p>
    </div>
  );
}
