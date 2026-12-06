'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  ChevronRight, 
  CheckCircle2, 
  Store, 
  Sparkles, 
  Loader2, 
  Radio, 
  Check, 
  ArrowRight,
  ShieldCheck
} from 'lucide-react';

interface SlideToCashierConfirmProps {
  onConfirm: () => Promise<void> | void;
  isConfirmed?: boolean;
  tableName?: string;
  disabled?: boolean;
}

export default function SlideToCashierConfirm({
  onConfirm,
  isConfirmed = false,
  tableName,
  disabled = false,
}: SlideToCashierConfirmProps) {
  const [confirmed, setConfirmed] = useState(isConfirmed);
  const [loading, setLoading] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const startXRef = useRef<number>(0);
  const maxDragRef = useRef<number>(0);
  const hasVibratedMilestoneRef = useRef<boolean>(false);

  useEffect(() => {
    setConfirmed(Boolean(isConfirmed));
    if (!isConfirmed) {
      setDragX(0);
    }
  }, [isConfirmed]);

  const updateMaxDrag = useCallback(() => {
    if (containerRef.current) {
      const containerWidth = containerRef.current.clientWidth;
      const handleWidth = 58; // Lebar handle yang pas untuk jempol
      maxDragRef.current = Math.max(0, containerWidth - handleWidth - 8);
    }
  }, []);

  useEffect(() => {
    updateMaxDrag();
    window.addEventListener('resize', updateMaxDrag);
    return () => window.removeEventListener('resize', updateMaxDrag);
  }, [updateMaxDrag]);

  // Haptic Feedback Helper
  const triggerHaptic = (pattern: number | number[]) => {
    if (typeof window !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Abaikan jika tidak didukung oleh browser/OS
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (confirmed || disabled || loading) return;
    updateMaxDrag();
    if (maxDragRef.current <= 0) return;

    setIsDragging(true);
    hasVibratedMilestoneRef.current = false;
    startXRef.current = e.clientX - dragX;
    e.currentTarget.setPointerCapture(e.pointerId);
    triggerHaptic(12);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || confirmed || disabled || loading) return;
    const currentX = e.clientX - startXRef.current;
    const clamped = Math.max(0, Math.min(currentX, maxDragRef.current));
    setDragX(clamped);

    // Haptic feedback saat mendekati ambang batas (75%)
    const progress = maxDragRef.current > 0 ? clamped / maxDragRef.current : 0;
    if (progress > 0.75 && !hasVibratedMilestoneRef.current) {
      hasVibratedMilestoneRef.current = true;
      triggerHaptic([15, 20]);
    }
  };

  const handlePointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);

    const threshold = maxDragRef.current * 0.78;
    if (dragX >= threshold) {
      // Snap to end & trigger confirm
      setDragX(maxDragRef.current);
      setLoading(true);
      triggerHaptic([20, 50, 30]);
      try {
        await onConfirm();
        setConfirmed(true);
      } catch (err) {
        console.error('Failed to notify cashier arrival:', err);
        setDragX(0);
      } finally {
        setLoading(false);
      }
    } else {
      // Snap back secara halus
      setDragX(0);
      triggerHaptic(10);
    }
  };

  const progress = maxDragRef.current > 0 ? dragX / maxDragRef.current : 0;

  // ─── TAMPILAN JIKA SUDAH TERVERIFIKASI DI KASIR ───
  if (confirmed) {
    return (
      <div className="relative w-full overflow-hidden bg-gradient-to-br from-emerald-950/90 via-slate-900 to-slate-950 border-2 border-emerald-400/60 rounded-2xl p-4 sm:p-5 text-center shadow-[0_0_40px_rgba(16,185,129,0.22)] animate-in zoom-in-95 duration-400">
        {/* Glow ambient background effect */}
        <div className="absolute -top-12 -right-12 w-32 h-32 bg-emerald-500/20 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -bottom-12 -left-12 w-32 h-32 bg-teal-500/15 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center space-y-2.5">
          {/* Animated Success Badge with Radar Rings */}
          <div className="relative flex items-center justify-center w-12 h-12">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-30" />
            <span className="animate-pulse absolute inline-flex h-10 w-10 rounded-full bg-emerald-500/20" />
            <div className="relative flex items-center justify-center w-11 h-11 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-400 text-slate-950 shadow-lg shadow-emerald-500/40">
              <Check className="w-6 h-6 stroke-[3.5]" />
            </div>
          </div>

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-black uppercase tracking-widest shadow-sm">
              <Radio className="w-3 h-3 text-emerald-400 animate-pulse" />
              <span>Sinyal Kasir Terkirim</span>
            </div>
            <h4 className="text-sm sm:text-base font-black text-white tracking-tight">
              Terverifikasi di Meja Kasir!
            </h4>
            <p className="text-[11px] text-slate-300 max-w-xs mx-auto leading-relaxed">
              Kasir telah menerima notifikasi bahwa Anda sudah di depan meja kasir. Silakan sebutkan nama meja:{' '}
              <span className="font-extrabold text-emerald-300 underline underline-offset-2">
                {tableName || 'Meja Anda'}
              </span>.
            </p>
          </div>

          <div className="pt-1 flex items-center justify-center gap-2 text-[10px] text-emerald-400/80 font-bold">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Kasir siap melayani pembayaran Anda</span>
          </div>
        </div>
      </div>
    );
  }

  // ─── TAMPILAN SLIDER GESER INTERAKTIF ───
  return (
    <div className="w-full space-y-1.5">
      <style jsx>{`
        @keyframes sweepLight {
          0% { transform: translateX(-150%); opacity: 0; }
          40% { opacity: 0.6; }
          60% { opacity: 0.6; }
          100% { transform: translateX(250%); opacity: 0; }
        }
        @keyframes pulseArrows {
          0%, 100% { opacity: 0.25; transform: translateX(0); }
          50% { opacity: 1; transform: translateX(4px); }
        }
        @keyframes ambientBorder {
          0%, 100% { border-color: rgba(245, 158, 11, 0.35); box-shadow: 0 0 15px rgba(245, 158, 11, 0.12); }
          50% { border-color: rgba(16, 185, 129, 0.45); box-shadow: 0 0 22px rgba(16, 185, 129, 0.22); }
        }
        .animate-sweep {
          animation: sweepLight 2.4s ease-in-out infinite;
        }
        .animate-ambient-border {
          animation: ambientBorder 3s ease-in-out infinite;
        }
        .animate-pulse-arrows {
          animation: pulseArrows 1.4s ease-in-out infinite;
        }
      `}</style>

      <div
        ref={containerRef}
        className={`relative w-full h-[60px] bg-slate-950/90 backdrop-blur-md rounded-2xl overflow-hidden select-none touch-none border-2 transition-all ${
          isDragging
            ? 'border-emerald-400/80 shadow-[0_0_30px_rgba(16,185,129,0.3)] ring-2 ring-emerald-500/20'
            : 'animate-ambient-border'
        }`}
      >
        {/* Animated Light Sweep Effect (Shimmer) */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          <div className="w-1/3 h-full bg-gradient-to-r from-transparent via-white/10 to-transparent skew-x-[-25deg] animate-sweep" />
        </div>

        {/* Dynamic Progress Fill with Glowing Edge */}
        <div
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-amber-500/25 via-emerald-500/35 to-emerald-400/50 pointer-events-none transition-[width] duration-75 flex items-center justify-end"
          style={{ width: `${Math.max(0, dragX + 58)}px` }}
        >
          {dragX > 10 && (
            <div className="w-2 h-full bg-emerald-400/80 blur-sm shadow-[0_0_12px_#34d399]" />
          )}
        </div>

        {/* Center Track Text with Directional Chevrons */}
        <div
          className="absolute inset-0 flex items-center justify-center pointer-events-none select-none px-14 transition-opacity duration-150"
          style={{ opacity: Math.max(0, 1 - progress * 1.6) }}
        >
          <div className="flex items-center gap-2">
            <span className="p-1 rounded-lg bg-amber-500/15 text-amber-400 shrink-0">
              <Store className="w-4 h-4" />
            </span>
            <span className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-slate-200 drop-shadow-sm flex items-center gap-1.5">
              <span>Geser jika sudah di kasir</span>
              <span className="flex items-center text-amber-400 animate-pulse-arrows">
                <ChevronRight className="w-3.5 h-3.5 -mr-1.5" />
                <ChevronRight className="w-3.5 h-3.5 -mr-1.5 opacity-75" />
                <ChevronRight className="w-3.5 h-3.5 opacity-50" />
              </span>
            </span>
          </div>
        </div>

        {/* Draggable Handle / Thumb */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`absolute top-1 bottom-1 w-[54px] rounded-xl flex items-center justify-center cursor-grab active:cursor-grabbing transition-transform ${
            isDragging ? 'duration-0 scale-[1.04]' : 'duration-200'
          } ${
            progress > 0.75
              ? 'bg-gradient-to-r from-emerald-400 via-teal-300 to-emerald-400 text-slate-950 shadow-[0_0_25px_rgba(16,185,129,0.7)]'
              : progress > 0.35
                ? 'bg-gradient-to-r from-amber-400 via-emerald-400 to-teal-400 text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.5)]'
                : 'bg-gradient-to-r from-amber-400 via-amber-300 to-emerald-400 text-slate-950 shadow-[0_0_18px_rgba(245,158,11,0.45)]'
          }`}
          style={{ transform: `translateX(${dragX + 4}px)` }}
        >
          {loading ? (
            <Loader2 className="w-6 h-6 animate-spin text-slate-950" />
          ) : progress > 0.75 ? (
            <div className="relative flex items-center justify-center">
              <span className="animate-ping absolute inline-flex h-7 w-7 rounded-full bg-slate-950/25" />
              <Check className="w-6 h-6 stroke-[3.5] text-slate-950" />
            </div>
          ) : (
            <div className="flex items-center justify-center -space-x-1.5 text-slate-950">
              <ChevronRight className="w-5 h-5 stroke-[3.5]" />
              <ChevronRight className="w-5 h-5 stroke-[3.5] opacity-70" />
            </div>
          )}
        </div>
      </div>

      <p className="text-[10px] text-slate-500 text-center font-medium">
        Geser tombol ke kanan saat Anda sudah berada tepat di depan meja kasir
      </p>
    </div>
  );
}
