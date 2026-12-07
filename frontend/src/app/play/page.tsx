'use client';

import React from 'react';
import { QrCode, Smartphone, Sparkles, ShieldCheck } from 'lucide-react';

export default function PlayLandingPage() {
  return (
    <div className="min-h-[100dvh] bg-slate-950 text-white flex flex-col items-center justify-center p-5 relative overflow-hidden selection:bg-emerald-500/30">
      {/* Ambient glow */}
      <div className="absolute -top-24 -left-24 w-72 h-72 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -right-24 w-72 h-72 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-sm bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-3xl p-6 sm:p-7 text-center space-y-5 shadow-2xl relative z-10">
        {/* Brand */}
        <div className="flex items-center justify-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center font-black text-slate-950 text-lg shadow-lg shadow-emerald-500/20">
            V
          </div>
          <div className="text-left">
            <p className="text-xs font-black tracking-wider uppercase text-white leading-none">
              VOC BILLIARD
            </p>
            <p className="text-[9px] font-bold tracking-widest uppercase text-emerald-400 mt-0.5">
              Self-Service Table &amp; Cafe
            </p>
          </div>
        </div>

        {/* Icon */}
        <div className="w-20 h-20 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/10">
          <QrCode className="w-10 h-10 text-emerald-400" />
        </div>

        {/* Copy */}
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <Sparkles className="w-3 h-3" /> Akses Meja Mandiri
          </span>
          <h1 className="text-xl font-black tracking-tight text-white">
            Silakan Scan QR Code Meja
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            Untuk memulai permainan, melihat sisa waktu, atau memesan makanan &amp; minuman, silakan scan ulang{' '}
            <span className="text-slate-200 font-bold">QR Code resmi</span> yang tertera di meja billiard Anda.
          </p>
        </div>

        {/* Steps */}
        <div className="bg-slate-950/80 border border-slate-800/80 rounded-2xl p-3.5 text-left space-y-2.5 text-[11px] text-slate-300">
          <div className="flex items-start gap-2.5">
            <Smartphone className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>Arahkan kamera HP Anda ke stiker QR Code di sudut meja billiard.</span>
          </div>
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
            <span>Halaman ini hanya dapat diakses melalui tautan QR meja yang valid demi keamanan &amp; privasi sesi Anda.</span>
          </div>
        </div>

        <p className="text-[10px] text-slate-500 pt-1">
          Butuh bantuan? Silakan hubungi staf atau kasir kami di lokasi.
        </p>
      </div>
    </div>
  );
}
