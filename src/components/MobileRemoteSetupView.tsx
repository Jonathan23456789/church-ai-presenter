import React, { useEffect, useState } from 'react';
import { RefreshCw, Smartphone, ExternalLink, Copy, Check } from 'lucide-react';
import { useT } from '../i18n';
import type { PresentationState, UILanguage } from '../shared/types';

interface MobileRemoteSetupViewProps {
  lang: UILanguage;
  state: PresentationState;
}

interface RemoteInfo {
  pairingCode: string;
  lanIp: string;
  localWifiUrl: string;
  activeRemoteUrl: string;
  qrDataUrl: string;
}

export const MobileRemoteSetupView: React.FC<MobileRemoteSetupViewProps> = ({ lang, state }) => {
  const t = useT(lang);
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [copied, setCopied] = useState(false);

  const loadInfo = async () => {
    const res = await fetch('/api/remote/info');
    if (res.ok) setInfo(await res.json());
  };

  useEffect(() => {
    loadInfo();
  }, [state.pairingCode]);

  const handleRegenerate = async () => {
    await fetch('/api/remote/regenerate', { method: 'POST' });
    await loadInfo();
  };

  const handleCopy = async () => {
    if (!info) return;
    await navigator.clipboard.writeText(info.activeRemoteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      <section className="lg:col-span-7 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">{t.remote.title}</h2>
          <p className="text-sm text-slate-400 mt-1">{t.remote.subtitle}</p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-6 p-5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-xl">
          {info?.qrDataUrl ? (
            <img
              src={info.qrDataUrl}
              alt="Mobile Remote Pairing QR Code"
              className="w-44 h-44 rounded-lg bg-white p-2 shrink-0"
            />
          ) : (
            <div className="w-44 h-44 rounded-lg bg-[#1C2B50] shrink-0" />
          )}

          <div className="space-y-4 flex-1 min-w-0">
            <div>
              <div className="text-xs text-slate-400">{t.remote.pairingCode}</div>
              <div
                data-testid="pairing-code-display"
                className="font-mono-tabular text-3xl font-bold tracking-[0.2em] text-[#D6B56D] mt-1"
              >
                {info?.pairingCode || state.pairingCode}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-400 mb-1">{t.remote.wifiUrl}</div>
              <div className="text-xs font-mono-tabular text-slate-200 bg-[#141F3D] px-3 py-2 rounded border border-[rgba(214,181,109,0.18)] truncate">
                {info?.localWifiUrl || '...'}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={`/remote?code=${info?.pairingCode || state.pairingCode}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t.actions.openRemote}</span>
              </a>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 rounded-lg whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? t.actions.copied : t.actions.copy}</span>
              </button>
              <button
                type="button"
                onClick={handleRegenerate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 rounded-lg whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t.actions.regenerateCode}</span>
              </button>
            </div>

            <div className="p-3 rounded-lg bg-[#141F3D] border border-[rgba(214,181,109,0.18)] text-[11px] text-[#AAB4C9] leading-relaxed">
              {lang === 'ar'
                ? 'ملاحظة: يجب أن يكون الهاتف وجهاز العرض متصلين بنفس شبكة الواي فاي المحلية (LAN) حتى يعمل التحكم عن بُعد الفوري.'
                : 'Note: Your phone and operator computer must be connected to the same local Wi-Fi network for instant remote control.'}
            </div>
          </div>
        </div>
      </section>

      <section className="lg:col-span-5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-100">{t.remote.connectedDevices}</h3>
          <span className="font-mono-tabular text-xs text-slate-400">{state.connectedRemotes.length}</span>
        </div>

        {state.connectedRemotes.length === 0 ? (
          <div className="py-10 text-center space-y-2 text-slate-400">
            <Smartphone className="w-8 h-8 mx-auto opacity-50" />
            <p className="text-xs">
              {lang === 'ar'
                ? 'لا توجد هواتف متصلة حالياً. افتح الرابط على هاتفك للبدء.'
                : 'No mobile remotes connected yet. Scan the QR code from your phone.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {state.connectedRemotes.map((rem) => (
              <div
                key={rem.id}
                className="p-3 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  <Smartphone className="w-4 h-4 text-[#D6B56D]" />
                  <div>
                    <div className="text-xs font-medium text-slate-100">{rem.deviceName}</div>
                    <div className="text-[11px] font-mono-tabular text-slate-400">{rem.id}</div>
                  </div>
                </div>
                <span className="text-xs text-emerald-400">{t.status.connected}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
