'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import {
    Coffee,
    Power,
    ChevronDown,
    ChevronUp,
    Play,
    Square,
    CreditCard,
    Lightbulb,
    Utensils,
    Timer,
    Wrench,
    Receipt,
    Clock,
    Loader2,
    X,
    Ban,
    AlertCircle,
    AlertTriangle,
    XCircle,
    CheckCircle2,
    ArrowLeftRight,
    ArrowLeftRight as MoveIcon,
    Trash2,
    ChevronRight,
    Circle,
    Wallet,
    WifiOff,
    MessageSquare,
    Send,
    Megaphone,
    Plus,
    Edit2,
    QrCode,
    Store
} from 'lucide-react';
import TableQrModal from './TableQrModal';

const PS_MESSAGE_PRESETS = [
    { label: '⏱️ Sisa 10 menit', value: 'Waktu bermain Anda tersisa 10 menit lagi!' },
    { label: '⏱️ Sisa 5 menit', value: 'Waktu bermain Anda tersisa 5 menit lagi. Segera hubungi kasir.' },
    { label: '🎮 Jangan matikan PS', value: 'Mohon jangan matikan PlayStation. Hubungi kasir terlebih dahulu.' },
    { label: '🔊 Kecilkan volume', value: 'Mohon kecilkan volume TV Anda. Terima kasih.' },
    { label: '🍔 Menu tersedia', value: 'Promo makanan & minuman tersedia! Pesan di kasir sekarang.' },
    { label: '💳 Perpanjang waktu', value: 'Ingin tambah waktu? Hubungi kasir untuk perpanjangan sesi.' },
];

function TvMessageModal({ tableName, durationStr, billStr, onClose, onSend }: { tableName: string; durationStr: string; billStr: string; onClose: () => void; onSend: (msg: string) => Promise<void> }) {
    const [selected, setSelected] = useState('');
    const [custom, setCustom] = useState('');
    const [sending, setSending] = useState(false);
    const msg = selected || custom;

    const [presets, setPresets] = useState<{label: string, value: string}[]>([]);
    const [isEditMode, setIsEditMode] = useState(false);
    const [showForm, setShowForm] = useState(false);
    const [editIndex, setEditIndex] = useState<number | null>(null);
    const [formData, setFormData] = useState({ label: '', value: '' });

    useEffect(() => {
        const saved = localStorage.getItem('tv_message_presets');
        if (saved) {
            try { setPresets(JSON.parse(saved)); } catch(e) { setPresets(PS_MESSAGE_PRESETS); }
        } else {
            setPresets(PS_MESSAGE_PRESETS);
        }
    }, []);

    const savePresets = (newPresets: {label: string, value: string}[]) => {
        setPresets(newPresets);
        localStorage.setItem('tv_message_presets', JSON.stringify(newPresets));
    };

    const handleDelete = (index: number) => {
        const newPresets = presets.filter((_, i) => i !== index);
        savePresets(newPresets);
    };

    const handleSaveForm = () => {
        if (!formData.label.trim() || !formData.value.trim()) return;
        const newPresets = [...presets];
        if (editIndex !== null) {
            newPresets[editIndex] = formData;
        } else {
            newPresets.push(formData);
        }
        savePresets(newPresets);
        setShowForm(false);
        setEditIndex(null);
        setFormData({ label: '', value: '' });
    };

    const openEdit = (index: number) => {
        setFormData(presets[index]);
        setEditIndex(index);
        setShowForm(true);
    };

    const openAdd = () => {
        setFormData({ label: '', value: '' });
        setEditIndex(null);
        setShowForm(true);
    };

    const handleSend = async () => {
        if (!msg.trim()) return;
        setSending(true);
        await onSend(msg.trim());
        setSending(false);
        onClose();
    };

    return (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/80" onClick={onClose} />
            <div className="relative bg-slate-900 border border-white/10 rounded-3xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
                {/* Header */}
                <div className="px-6 py-4 border-b border-white/[0.06] flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-indigo-500/20 flex items-center justify-center">
                            <Megaphone className="w-4 h-4 text-indigo-400" />
                        </div>
                        <div>
                            <p className="text-sm font-black text-white">Kirim Pesan ke TV</p>
                            <p className="text-[10px] sm:text-[12px] text-white/40 font-semibold">{tableName}</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center transition-colors">
                        <X className="w-4 h-4 text-white/40" />
                    </button>
                </div>

                <div className="p-5 space-y-4 max-h-[60vh] overflow-y-auto">
                    <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold text-white/40 uppercase tracking-widest">Pilih Template Cepat</p>
                        <button 
                            onClick={() => { setIsEditMode(!isEditMode); setShowForm(false); }} 
                            className="text-[10px] sm:text-[12px] font-bold text-indigo-400 hover:text-indigo-300 transition-colors flex items-center gap-1"
                        >
                            {isEditMode ? 'Selesai Edit' : <><Edit2 className="w-3 h-3"/> Edit Template</>}
                        </button>
                    </div>

                    {!showForm ? (
                        <div className="flex flex-wrap gap-2">
                            {presets.map((p, index) => (
                                <div key={index} className="relative group flex items-center">
                                    <button
                                        onClick={() => {
                                            if (isEditMode) {
                                                openEdit(index);
                                            } else {
                                                const parsedValue = p.value.replace(/{{DURASI}}/g, durationStr).replace(/{{TAGIHAN}}/g, `Rp ${billStr}`);
                                                setSelected(selected === parsedValue ? '' : parsedValue); 
                                                setCustom('');
                                            }
                                        }}
                                        className={`text-[11px] font-bold px-3 py-2 rounded-2xl border-2 transition-all text-left leading-tight active:scale-95 ${
                                            selected === p.value && !isEditMode
                                                ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300 shadow-lg shadow-indigo-500/10 scale-105'
                                                : isEditMode
                                                    ? 'bg-white/[0.04] border-dashed border-white/20 text-white/60 hover:border-indigo-400/50 hover:bg-indigo-500/10'
                                                    : 'bg-white/[0.04] border-white/[0.08] text-white/60 hover:border-white/20 hover:bg-white/[0.07]'
                                        }`}
                                    >
                                        {p.label}
                                    </button>
                                    
                                    {isEditMode && (
                                        <button 
                                            onClick={(e) => { e.stopPropagation(); handleDelete(index); }}
                                            className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg scale-90 hover:scale-100"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    )}
                                </div>
                            ))}
                            {isEditMode && (
                                <button 
                                    onClick={openAdd}
                                    className="text-[11px] font-bold px-3 py-2 rounded-2xl border-2 border-dashed border-emerald-500/30 text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 transition-all flex items-center gap-1"
                                >
                                    <Plus className="w-3 h-3" /> Tambah
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 space-y-3 animate-in fade-in slide-in-from-top-2">
                            <p className="text-[11px] font-bold text-white/60 uppercase">{editIndex !== null ? 'Edit Template' : 'Template Baru'}</p>
                            <div>
                                <input 
                                    type="text" 
                                    value={formData.label} 
                                    onChange={e => setFormData({...formData, label: e.target.value})}
                                    placeholder="Label Singkat (Cth: ⏱️ Sisa 2 menit)"
                                    className="w-full bg-white/[0.05] border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder:text-white/20 focus:outline-none focus:border-indigo-500/50"
                                />
                            </div>
                            <div>
                                <textarea 
                                    value={formData.value} 
                                    onChange={e => setFormData({...formData, value: e.target.value})}
                                    placeholder="Isi pesan lengkap... (Gunakan {{DURASI}} & {{TAGIHAN}})"
                                    rows={2}
                                    className="w-full bg-white/[0.05] border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder:text-white/20 focus:outline-none focus:border-indigo-500/50 resize-none"
                                />
                            </div>
                            <div className="flex items-center justify-end gap-2 pt-1">
                                <button onClick={() => setShowForm(false)} className="px-3 py-1.5 text-xs sm:text-sm font-bold text-white/40 hover:text-white/80 transition-colors">Batal</button>
                                <button onClick={handleSaveForm} disabled={!formData.label.trim() || !formData.value.trim()} className="px-4 py-1.5 text-xs sm:text-sm font-bold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors">Simpan</button>
                            </div>
                        </div>
                    )}

                    <div className="h-px bg-white/[0.06]" />

                    <div>
                        <p className="text-[11px] font-bold text-white/40 uppercase tracking-widest mb-2">Atau Ketik Sendiri</p>
                        <textarea
                            value={custom}
                            onChange={e => { setCustom(e.target.value); setSelected(''); }}
                            placeholder="Ketik pesan khusus di sini..."
                            rows={3}
                            className="w-full bg-white/[0.05] border border-white/[0.09] rounded-2xl px-4 py-3 text-sm text-white/80 placeholder:text-white/20 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500/50 transition-all resize-none font-medium"
                        />
                    </div>
                </div>

                <div className="px-5 pb-5">
                    <button
                        onClick={handleSend}
                        disabled={!msg.trim() || sending}
                        className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-white/5 disabled:text-white/20 text-white font-black py-3.5 rounded-2xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20 active:scale-[0.98]">
                        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        {sending ? 'Mengirim...' : 'Kirim Sekarang'}
                    </button>
                </div>
            </div>
        </div>
    );
}
import TableInvoicePreviewModal from './TableInvoicePreviewModal';
import TableOrderDetailsModal from './TableOrderDetailsModal';
import { useAuth } from '@/context/AuthContext';
import { useAlert } from '@/components/ui/AlertProvider'; // 🛠️ Fix: Add missing import
import { useRealtimeData } from '@/context/RealtimeDataContext';

// ... (TableStatus enum and TableProps interface remain unchanged)
export enum TableStatus {
    AVAILABLE = 'available',
    IN_USE = 'in_use',
    WARNING = 'warning',
    WAITING_PAYMENT = 'waiting_payment',
    MAINTENANCE = 'maintenance',
}

interface TableProps {
    table: {
        id: number;
        tableName: string;
        status: TableStatus;
        isLightOn: boolean;
        category?: string;
        categoryRelation?: any;
        stationType?: 'BILLIARD' | 'PLAYSTATION';
        ipAddress?: string;
        sessionType?: 'prepaid' | 'open';
        startTime?: string;
        endTime?: string;
        remainingMinutes?: number;
        grandTotal?: number;
        isOffline?: boolean;
        isBooked?: boolean;
        bookedByName?: string;
        activeTransaction?: {
            id?: number;
            customerName?: string;
            fareName?: string;
            billiardTotal?: number;
            cafeTotal?: number;
            billingDetails?: Array<{
                slot?: string;
                title?: string;
                name?: string; // Fallback
                duration?: number;
                subtotal?: number;
                price?: number; // Fallback
                ratePerHour?: number;
            }>;
            orderItems?: Array<{
                id: number;
                quantity: number;
                status: string;
                station?: string;
                isPaid?: boolean;
                menuItem: {
                    name: string;
                }
            }>;
            paidAmount?: number;
        };
    };
    onToggleLight: (id: number, isOn: boolean) => void;
    onStartSession: (id: number) => void;
    onStopSession: (id: number) => void;
    onBilling: (id: number, txId?: number) => void;
    onExtend: (id: number) => void;
    onMove?: (id: number) => void;
    onOrder: (id: number) => void;
    onCancelItem?: (item: any) => void;
    onForceReset?: (id: number) => void;
}

// ═══════════════════════════════════════════════════════════════
// 2026 Elegant Flat Design — State-based Color System
// ═══════════════════════════════════════════════════════════════
const stateThemes = {
    [TableStatus.AVAILABLE]: {
        card: 'bg-white border-slate-200/80',
        headerBg: '',
        accent: 'text-emerald-600',
        accentBg: 'bg-emerald-50',
        dot: 'bg-emerald-500',
        label: 'AVAILABLE',
        labelStyle: 'bg-emerald-50 text-emerald-700 border-emerald-200/60',
    },
    [TableStatus.IN_USE]: {
        card: 'bg-slate-900 border-slate-700/50',
        headerBg: '',
        accent: 'text-sky-400',
        accentBg: 'bg-sky-500/10',
        dot: 'bg-sky-400',
        label: 'IN USE',
        labelStyle: 'bg-sky-500/15 text-sky-300 border-sky-500/20',
    },
    [TableStatus.WARNING]: {
        card: 'bg-amber-950/90 border-amber-500/40 shadow-lg shadow-amber-950/40',
        headerBg: '',
        accent: 'text-amber-400',
        accentBg: 'bg-amber-500/10',
        dot: 'bg-amber-400',
        label: 'ENDING',
        labelStyle: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
    },
    [TableStatus.WAITING_PAYMENT]: {
        card: 'bg-violet-950 border-violet-700/40',
        headerBg: '',
        accent: 'text-violet-400',
        accentBg: 'bg-violet-500/10',
        dot: 'bg-violet-400',
        label: 'BILLING',
        labelStyle: 'bg-violet-500/15 text-violet-300 border-violet-500/20',
    },
    [TableStatus.MAINTENANCE]: {
        card: 'bg-slate-100 border-slate-200',
        headerBg: '',
        accent: 'text-slate-400',
        accentBg: 'bg-slate-100',
        dot: 'bg-slate-400',
        label: 'MAINT.',
        labelStyle: 'bg-slate-100 text-slate-500 border-slate-200',
    },
};

const TableCard: React.FC<TableProps> = ({ table, onToggleLight, onStartSession, onStopSession, onBilling, onExtend, onMove, onOrder, onCancelItem, onForceReset }) => {
    const router = useRouter();
    const { hasPermission } = useAuth();
    const { showConfirm, showAlert } = useAlert();
    const { settings } = useRealtimeData();
    const [timeLeft, setTimeLeft] = useState<string>('--:--');
    const [isDetailsOpen, setIsDetailsOpen] = useState(false);
    const [isOffline, setIsOffline] = useState(false);
    const [currentTotal, setCurrentTotal] = useState<number>(0);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [selectedItemIds, setSelectedItemIds] = useState<number[]>([]);
    const [isMsgModalOpen, setIsMsgModalOpen] = useState(false);
    const [showQrModal, setShowQrModal] = useState(false);
    const [tvLocked, setTvLocked] = useState(false);
    const [tvToggling, setTvToggling] = useState(false);

    const handleEmergencyToggle = async () => {
        if (tvToggling) return;
        const willLock = !tvLocked;
        const confirmed = await showConfirm(
            willLock ? '🔒 Kunci Layar TV?' : '🔓 Buka Kunci Layar TV?',
            willLock
                ? `Layar TV ${table.tableName} akan dimatikan secara darurat. Customer tidak bisa melanjutkan sesi.`
                : `Layar TV ${table.tableName} akan dinyalakan kembali. Customer bisa melanjutkan sesi.`,
            { confirmLabel: willLock ? 'KUNCI SEKARANG' : 'BUKA KUNCI', cancelLabel: 'BATAL' }
        );
        if (!confirmed) return;
        setTvToggling(true);
        try {
            const endpoint = willLock ? 'sleep' : 'wakeup';
            const params = !willLock ? '?title=Lanjutkan%20Bermain&duration=Manual%20Unlock' : '';
            await axios.get(`/billiard/tables/${table.id}/tv-${endpoint}${params ? params : ''}`);
            setTvLocked(willLock);
            showAlert(
                willLock ? '🔒 Layar Dikunci' : '🔓 Layar Dibuka',
                willLock ? `TV ${table.tableName} berhasil dikunci darurat.` : `TV ${table.tableName} berhasil dibuka kembali.`,
                { variant: willLock ? 'warning' : 'success' }
            );
        } catch (e: any) {
            showAlert('Gagal', `Tidak bisa menghubungi TV: ${e.response?.data?.message || e.message}`, { variant: 'error' });
        }
        setTvToggling(false);
    };

    const handleSendTvMessage = async (msg: string) => {
        try {
            await axios.post(`/billiard/tables/${table.id}/send-message`, { message: msg });
            showAlert("Berhasil", "Pesan berhasil dikirim ke TV PlayStation.", { variant: "success" });
        } catch (error: any) {
            showAlert("Gagal", error.response?.data?.message || "Gagal menghubungi TV PlayStation.", { variant: "error" });
        }
    };

    useEffect(() => {
        const checkBypass = () => {
            const bypass = settings?.isIotBypassed === true;
            setIsOffline(bypass ? false : !!table.isOffline);
        };
        
        checkBypass();
    }, [table.isOffline, settings?.isIotBypassed]);

    // Sticky Total: Memory for grandTotal to prevent 0-flickering
    useEffect(() => {
        const total = Number(table.grandTotal || 0);
        if (total > 0 && !isNaN(total)) {
            setCurrentTotal(total);
        }
    }, [table.grandTotal]);

    useEffect(() => {
        if (table.status === TableStatus.IN_USE || table.status === TableStatus.WARNING) {
            let tickCount = 0;
            
            const updateTimerAndPrice = () => {
                // Jangan update sama sekali jika halaman sedang tersembunyi
                // (misalnya modal menu terbuka di atas) → kurangi beban GPU Android
                if (document.hidden) return;
                
                tickCount++;
                const now = new Date().getTime();

                // ── Timer Logic ──────────────────────────────────────
                if (table.sessionType === 'prepaid' && table.endTime) {
                    const end = new Date(table.endTime).getTime();
                    const diff = Math.max(0, end - now);
                    const hours = Math.floor(diff / 3600000);
                    const mins = Math.floor((diff % 3600000) / 60000);
                    const secs = Math.floor((diff % 60000) / 1000);
                    setTimeLeft(`${hours > 0 ? hours + ':' : ''}${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
                    // Prepaid: tagihan tidak berubah (sudah fixed dari server)

                } else if (table.startTime) {
                    const start = new Date(table.startTime).getTime();
                    const diff = Math.max(0, now - start);
                    const hours = Math.floor(diff / 3600000);
                    const mins = Math.floor((diff % 3600000) / 60000);
                    const secs = Math.floor((diff % 60000) / 1000);
                    setTimeLeft(`${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);

                    // ── REAL-TIME BILLING: update hanya tiap 5 detik ──
                    // Mengurangi re-render dari 60x/menit menjadi 12x/menit
                    // untuk mencegah GPU tearing pada Android tablet
                    if (tickCount % 5 !== 0) return;

                    // ── REAL-TIME BILLING (Open Session) ─────────────
                    // Hitung tagihan estimasi dari ratePerHour × elapsed time
                    const billingDetails = table.activeTransaction?.billingDetails;
                    if (billingDetails && billingDetails.length > 0) {
                        let liveEstimate = 0;
                        let previousSlotsDurationMs = 0;

                        // Untuk setiap slot kecuali slot terakhir → pakai nilai subtotal dari server (sudah selesai)
                        // Slot terakhir = slot yang sedang aktif → hitung real-time
                        for (let i = 0; i < billingDetails.length; i++) {
                            const slot = billingDetails[i] as any;
                            const isLastSlot = i === billingDetails.length - 1;
                            const slotSubtotal = Number(slot.subtotal || 0);
                            const rate = Number(slot.ratePerHour || slot.price || 0);

                            if (!isLastSlot) {
                                // Slot sudah selesai → pakai nilai server langsung
                                liveEstimate += slotSubtotal;
                                
                                // Calculate previous slots duration to subtract from total diff
                                const rawDuration = slot.duration || 0;
                                let totalMins = 0;
                                if (typeof rawDuration === 'string') {
                                    if (rawDuration.includes(':')) {
                                        const parts = rawDuration.split(':').map((val: string) => parseInt(val, 10) || 0);
                                        if (parts.length >= 2) {
                                            totalMins = (parts[0] * 60) + parts[1];
                                        }
                                    } else {
                                        totalMins = parseFloat(rawDuration) || 0;
                                    }
                                } else {
                                    totalMins = Number(rawDuration) || 0;
                                }
                                previousSlotsDurationMs += totalMins * 60 * 1000;
                            } else {
                                // Slot terakhir (aktif) → hitung dari startTime meja × rate
                                if (rate > 0 && table.startTime) {
                                    // Durasi dari awal sesi sampai sekarang (total elapsed)
                                    // Dikurangi estimasi durasi slot-slot sebelumnya agar tidak double-count
                                    const currentSlotElapsedMs = Math.max(0, diff - previousSlotsDurationMs);
                                    const slotElapsedHours = currentSlotElapsedMs / 3600000;
                                    const slotCost = slotElapsedHours * rate;
                                    // Gunakan nilai terbesar antara estimasi lokal vs subtotal server
                                    liveEstimate += Math.max(slotCost, slotSubtotal);
                                } else {
                                    liveEstimate += slotSubtotal;
                                }
                            }
                        }

                        // Tambah cafe orders (sudah fixed, tidak perlu hitung ulang)
                        const cafeTotal = Number(table.activeTransaction?.cafeTotal || 0);
                        liveEstimate += cafeTotal;

                        // Anti-flicker: selalu ambil yang lebih besar antara estimasi lokal vs server
                        const serverTotal = Number(table.grandTotal || 0);
                        const bestEstimate = Math.max(liveEstimate, serverTotal);

                        if (bestEstimate > 0 && !isNaN(bestEstimate)) {
                            setCurrentTotal(Math.round(bestEstimate));
                        }
                    }
                }
            };

            updateTimerAndPrice();
            const interval = setInterval(updateTimerAndPrice, 1000);
            return () => clearInterval(interval);
        } else {
            setTimeLeft('--:--');
        }
    }, [table.status, table.endTime, table.startTime, table.sessionType, table.activeTransaction, table.grandTotal]);


    const isCustomerAtCashier = Boolean(
        table.status !== TableStatus.AVAILABLE &&
        table.activeTransaction &&
        Boolean((table as any).customerAtCashier) &&
        (
            !(table as any).customerAtCashierTxId ||
            (table as any).customerAtCashierTxId === table.activeTransaction?.id
        )
    );

    // Cek apakah kedatangan customer di kasir adalah untuk EXTEND / Tambah Waktu
    // Yaitu jika meja masih aktif bermain (IN_USE / WARNING) dan bukan antrean pelunasan sesi (WAITING_PAYMENT)
    const isExtendCashierRequest = Boolean(
        isCustomerAtCashier &&
        (
            table.status === TableStatus.IN_USE ||
            table.status === TableStatus.WARNING ||
            Boolean((table as any).customerAtCashierIsExtend)
        )
    );

    // Frontend Guard: Jika status meja masih aktif tapi transaksi sudah hilang (sudah dibayar/checkout),
    // paksa status menjadi AVAILABLE untuk menghindari delay/kartu nyangkut.
    // TAPI jangan pernah paksa AVAILABLE jika status adalah WAITING_PAYMENT atau pelanggan sedang di kasir!
    const effectiveStatus = (
        (table.status === TableStatus.IN_USE || table.status === TableStatus.WARNING)
        && !table.activeTransaction
        && !isCustomerAtCashier
    ) ? TableStatus.AVAILABLE : table.status;

    const theme = stateThemes[effectiveStatus] || stateThemes[TableStatus.MAINTENANCE];
    const isDark = [TableStatus.IN_USE, TableStatus.WARNING, TableStatus.WAITING_PAYMENT].includes(effectiveStatus);
    const activeOrderItems = table.activeTransaction?.orderItems?.filter(i => i.status?.toUpperCase() !== 'CANCELLED') || [];
    const hasOrders = activeOrderItems.length > 0;
    const orderCount = activeOrderItems.reduce((acc, item) => acc + Number(item.quantity || 0), 0) || 0;

    // Strict Null-Check logic (Frontend Guard)
    let member = (table.activeTransaction as any)?.member;
    // If both the transaction and the table say there is no member, IGNORE any lingering global member object
    if (!(table.activeTransaction as any)?.memberId && !(table as any).memberId) {
        member = null;
    }
    const isMember = !!member;
    const tierName = member?.tier?.name?.toUpperCase() || 'MEMBER';
    const isSelfServiceTable = Boolean(
        (table as any).lastSessionData?.isSelfService ||
        (table.activeTransaction as any)?.remarks?.includes('[SELF-SERVICE QRIS]') ||
        (table.activeTransaction as any)?.billingDetails?.selfService
    );

    // Balance Guard Logic
    const [balanceState, setBalanceState] = useState<'NORMAL' | 'LOW' | 'URGENT'>('NORMAL');
    const [effectiveBalance, setEffectiveBalance] = useState<number>(0);

    useEffect(() => {
        if (effectiveStatus === TableStatus.AVAILABLE) {
            setCurrentTotal(0);
            setTimeLeft('--:--');
        }
    }, [effectiveStatus]);

    useEffect(() => {
        if (isMember && (effectiveStatus === TableStatus.IN_USE || effectiveStatus === TableStatus.WARNING)) {
            const bill = Number(table.grandTotal || 0);
            const paid = Number(table.activeTransaction?.paidAmount || 0);
            const bal = Number(member.balance || 0);

            // Effective debt is the unpaid portion
            const unpaid = Math.max(0, bill - paid);
            const remaining = bal - unpaid;

            setEffectiveBalance(remaining);

            // Thresholds:
            // URGENT: < 5,000 (roughly < 6 mins at 50k/hr)
            // LOW: < 15,000 (roughly < 18 mins at 50k/hr)
            if (remaining < 5000) {
                setBalanceState('URGENT');
            } else if (remaining < 15000) {
                setBalanceState('LOW');
            } else {
                setBalanceState('NORMAL');
            }
        } else {
            setBalanceState('NORMAL');
        }
    }, [isMember, member?.balance, table.grandTotal, table.activeTransaction?.paidAmount, effectiveStatus]);

    // ═══════════════════════════════════════════════════════════════
    // MAINTENANCE STATE — Simple, muted card
    // ═══════════════════════════════════════════════════════════════
    if (effectiveStatus === TableStatus.MAINTENANCE) {
        return (
            <div className="relative bg-slate-50 rounded-2xl overflow-hidden border border-slate-200/80 h-full min-h-[200px] flex flex-col items-center justify-center opacity-60">
                <div className="absolute inset-0 opacity-[0.03] pointer-events-none"
                    style={{
                        backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 10px, currentColor 10px, currentColor 11px)',
                        color: '#94a3b8'
                    }}
                ></div>
                <div className="z-10 text-center p-6">
                    <div className="w-12 h-12 rounded-2xl bg-slate-200 flex items-center justify-center mx-auto mb-3">
                        <Wrench className="w-5 h-5 text-slate-400" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-500">{table.tableName}</h3>
                    <p className="text-[9px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">{table.categoryRelation?.name || table.category || 'REGULAR'}</p>
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] sm:text-[12px] font-bold bg-slate-200 text-slate-500 uppercase tracking-wider">
                        <Circle className="w-1.5 h-1.5 fill-current" />
                        Maintenance
                    </div>
                </div>
            </div>
        );
    }

    // ═══════════════════════════════════════════════════════════════
    // MAIN CARD — All active states
    // ═══════════════════════════════════════════════════════════════
    return (
        <div className={`
            relative group rounded-2xl transition-all duration-300 overflow-hidden border 
            ${theme.card}
            ${isOffline ? 'opacity-70' : ''} 
            flex flex-col h-full
            ${isCustomerAtCashier ? 'border-2 border-emerald-400/90 ring-4 ring-emerald-500/25 shadow-[0_0_35px_rgba(16,185,129,0.35)]' : ''}
            ${effectiveStatus === TableStatus.AVAILABLE ? 'hover:shadow-lg hover:shadow-slate-200/50 hover:-translate-y-0.5' : ''}
            ${effectiveStatus === TableStatus.IN_USE ? 'shadow-lg shadow-slate-900/20' : ''}
            ${effectiveStatus === TableStatus.WARNING ? 'shadow-lg shadow-amber-900/20' : ''}
            ${effectiveStatus === TableStatus.WAITING_PAYMENT ? 'shadow-lg shadow-violet-900/20' : ''}
        `} style={{ WebkitTransform: 'translateZ(0)', transform: 'translateZ(0)', backfaceVisibility: 'hidden' }}>

            {/* ─── Header ─── */}
            <div className={`px-4 py-3 flex justify-between items-center ${isDark ? 'border-b border-white/[0.06]' : 'border-b border-slate-100'}`}>
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-2 h-2 rounded-full shrink-0 ${theme.dot} ${effectiveStatus === TableStatus.IN_USE ? 'animate-pulse' :
                        effectiveStatus === TableStatus.WARNING ? 'animate-pulse' :
                            effectiveStatus === TableStatus.WAITING_PAYMENT ? 'animate-pulse' : ''
                        }`}></div>
                    <div className="flex flex-col min-w-0">
                        <span className={`text-sm font-extrabold tracking-tight truncate ${isDark ? 'text-white' : 'text-slate-800'}`}>
                            {table.tableName}
                        </span>
                        <span className={`text-[9px] sm:text-[11px] font-bold uppercase tracking-widest mt-0.5 ${isDark ? 'text-white/40' : 'text-slate-400'}`}>
                            {table.categoryRelation?.name || table.category || 'REGULAR'}
                        </span>
                    </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {effectiveStatus !== TableStatus.AVAILABLE && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                setShowQrModal(true);
                            }}
                            className={`p-1.5 rounded-lg border transition-all ${
                                isDark
                                    ? 'bg-white/5 border-white/10 hover:bg-white/15 text-slate-400 hover:text-emerald-400'
                                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-500 hover:text-emerald-600'
                            }`}
                            title={`Tampilkan / Cetak QR Meja ${table.tableName}`}
                        >
                            <QrCode className="w-3.5 h-3.5" />
                        </button>
                    )}
                    <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[9px] sm:text-[11px] font-bold uppercase tracking-wider shrink-0 border ${isOffline ? 'bg-slate-200 text-slate-500 border-slate-300' : theme.labelStyle}`}>
                        {isOffline ? <WifiOff className="w-3 h-3" /> : <Circle className="w-1.5 h-1.5 fill-current" />}
                        {isOffline ? 'OFFLINE' : (table.status === TableStatus.WARNING
                            ? (parseInt(timeLeft.split(':')[0] || '0') === 0 && parseInt(timeLeft.split(':')[1] || '0') < 5 ? 'URGENT' : 'ENDING')
                            : table.status === TableStatus.WAITING_PAYMENT ? 'BILLING'
                                : theme.label)}
                    </div>
                </div>
            </div>

            {/* ─── Informative Alert: Pelanggan Sudah di Depan Kasir ─── */}
            {isCustomerAtCashier && (
                <div className={`mx-3 mt-2 px-3 py-2 rounded-xl ${
                    isExtendCashierRequest
                        ? 'bg-gradient-to-r from-amber-500/25 via-emerald-500/20 to-amber-500/25 border-amber-500/40 shadow-amber-500/10'
                        : 'bg-gradient-to-r from-emerald-500/25 via-teal-500/20 to-emerald-500/25 border-emerald-500/40 shadow-emerald-500/10'
                } border flex items-center justify-between shadow-md animate-in fade-in zoom-in-95 duration-300`}>
                    <div className="flex items-center gap-2">
                        <span className="relative flex h-2 w-2 shrink-0">
                            <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${
                                isExtendCashierRequest ? 'bg-amber-400' : 'bg-emerald-400'
                            } opacity-75`}></span>
                            <span className={`relative inline-flex rounded-full h-2 w-2 ${
                                isExtendCashierRequest ? 'bg-amber-500' : 'bg-emerald-500'
                            }`}></span>
                        </span>
                        <div className="leading-tight text-left">
                            <p className={`text-[10px] font-black uppercase tracking-wider ${
                                isExtendCashierRequest ? 'text-amber-300' : 'text-emerald-300'
                            } flex items-center gap-1`}>
                                {isExtendCashierRequest ? (
                                    <Clock className="w-3 h-3 text-amber-400" />
                                ) : (
                                    <Store className="w-3 h-3 text-emerald-400" />
                                )}
                                <span>Pelanggan di Kasir</span>
                            </p>
                            <p className="text-[11px] font-bold text-white">
                                {isExtendCashierRequest ? 'Ingin Tambah Waktu (Extend)' : 'Siap Melunasi Tagihan'}
                            </p>
                        </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-lg ${
                        isExtendCashierRequest
                            ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 shadow-amber-500/30'
                            : 'bg-emerald-500 text-slate-950 shadow-emerald-500/30'
                    } font-black text-[9px] uppercase tracking-wider shrink-0 shadow-sm animate-pulse`}>
                        {isExtendCashierRequest ? 'EXTEND' : 'ANTRE'}
                    </span>
                </div>
            )}

            {/* ─── Balance Alerts & Session Badges ─── */}
            {(balanceState !== 'NORMAL' || (effectiveStatus === TableStatus.WAITING_PAYMENT && isMember && effectiveBalance <= 5000) || table.isBooked || (isDark && (table as any).lastSessionData?.activeVoucher)) && (
                <div className={`px-4 py-1.5 flex flex-wrap gap-1.5 ${isDark ? 'border-b border-white/[0.06]' : 'border-b border-slate-100'}`}>
                    {table.isBooked && (
                        <div className="bg-amber-500/20 text-amber-300 px-2.5 py-0.5 rounded-full flex items-center gap-1 text-[8px] sm:text-[10px] font-bold border border-amber-500/20 animate-pulse shrink-0">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            BOOKED: {table.bookedByName}
                        </div>
                    )}
                    {isDark && (table as any).lastSessionData?.activeVoucher && (
                        <div className="flex items-center gap-1 bg-violet-500/20 text-violet-300 px-2.5 py-0.5 rounded-full text-[8px] sm:text-[10px] font-bold border border-violet-500/20 shrink-0 tracking-wider animate-pulse">
                            🏷️ VOUCHER
                        </div>
                    )}
                    {balanceState === 'URGENT' && (
                        <div className="bg-rose-500/20 text-rose-300 px-2.5 py-0.5 rounded-full flex items-center gap-1 text-[8px] sm:text-[10px] font-bold border border-rose-500/20 animate-pulse">
                            <AlertCircle className="w-2.5 h-2.5" />
                            SALDO KRITIS
                        </div>
                    )}
                    {balanceState === 'LOW' && (
                        <div className="bg-amber-500/20 text-amber-300 px-2.5 py-0.5 rounded-full flex items-center gap-1 text-[8px] sm:text-[10px] font-bold border border-amber-500/20">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            SALDO TIPIS
                        </div>
                    )}
                    {effectiveStatus === TableStatus.WAITING_PAYMENT && isMember && effectiveBalance <= 5000 && (
                        <div className="bg-rose-500/20 text-rose-300 px-2.5 py-0.5 rounded-full flex items-center gap-1 text-[8px] sm:text-[10px] font-bold border border-rose-500/20">
                            <XCircle className="w-2.5 h-2.5" />
                            SALDO HABIS
                        </div>
                    )}
                </div>
            )}

            {/* ─── Body ─── */}
            <div className="px-4 py-3 flex-1 flex flex-col gap-2.5">
                {effectiveStatus === TableStatus.AVAILABLE ? (
                    /* ──── Available State: Clean billiard icon ──── */
                    <div className="flex-1 flex flex-col items-center justify-center py-6">
                        {/* SVG Billiard Table Top-View Icon */}
                        <div className="relative mb-3">
                            <svg width="64" height="40" viewBox="0 0 64 40" fill="none" className="opacity-20">
                                <rect x="2" y="2" width="60" height="36" rx="4" stroke="#94a3b8" strokeWidth="2.5" fill="none" />
                                <circle cx="6" cy="6" r="2" fill="#94a3b8" />
                                <circle cx="58" cy="6" r="2" fill="#94a3b8" />
                                <circle cx="6" cy="34" r="2" fill="#94a3b8" />
                                <circle cx="58" cy="34" r="2" fill="#94a3b8" />
                                <circle cx="32" cy="6" r="2" fill="#94a3b8" />
                                <circle cx="32" cy="34" r="2" fill="#94a3b8" />
                                <line x1="16" y1="20" x2="48" y2="20" stroke="#94a3b8" strokeWidth="0.5" strokeDasharray="3 3" />
                            </svg>
                        </div>
                        <span className="text-[10px] sm:text-[12px] font-bold uppercase tracking-[0.2em] text-slate-300">
                            Ready
                        </span>
                        {(table as any).activationPin && (
                            <div className="mt-2.5 flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                                <span className="text-[9px] font-black uppercase tracking-wider text-emerald-400/70">PIN:</span>
                                <span className="font-mono font-black text-xs tracking-widest text-emerald-300">{(table as any).activationPin}</span>
                            </div>
                        )}
                    </div>
                ) : (
                    <>
                        {/* ──── Customer Info ──── */}
                        <div className="flex items-center gap-2.5">
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-[11px] font-black shrink-0 ${isMember ? 'bg-white/15 text-white border border-white/10' :
                                isDark ? 'bg-white/10 text-white/70 border border-white/5' : 'bg-slate-100 text-slate-500 border border-slate-200'
                                }`}>
                                {(table.activeTransaction?.customerName || 'T').charAt(0)}
                            </div>
                            <div className="min-w-0 flex-1 leading-tight">
                                <div className="flex items-center justify-between gap-1.5">
                                    <p className={`text-sm font-bold truncate ${isDark ? 'text-white' : 'text-slate-800'}`}>
                                        {table.activeTransaction?.customerName || 'Tamu'}
                                    </p>
                                    {isSelfServiceTable && (
                                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[8px] sm:text-[9px] font-black tracking-wider uppercase shrink-0 shadow-sm border ${
                                            effectiveStatus === TableStatus.WARNING
                                                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                                                : isDark
                                                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                                                    : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                        }`} title="Sesi QR Mandiri (Pelanggan bayar langsung via QRIS)">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                            QR MANDIRI
                                        </span>
                                    )}
                                </div>
                                {isMember && <p className="text-[8px] sm:text-[10px] font-bold text-sky-400/70 uppercase tracking-[0.15em] leading-none mt-0.5">{tierName}</p>}
                                <div className={`text-[9px] sm:text-[11px] line-clamp-1 leading-tight mt-0.5 flex items-center gap-1 flex-wrap ${isDark ? 'text-white/40' : 'text-slate-400'}`}>
                                    {table.activeTransaction?.billingDetails && table.activeTransaction.billingDetails.length > 0 ? (() => {
                                        const details = table.activeTransaction.billingDetails;
                                        const parseDurMins = (raw: any) => {
                                            if (typeof raw === 'string') {
                                                if (raw.includes(':')) {
                                                    const parts = raw.split(':').map(val => parseInt(val, 10) || 0);
                                                    return parts.length >= 2 ? (parts[0] * 60) + parts[1] : 0;
                                                }
                                                return parseFloat(raw) || 0;
                                            }
                                            return Number(raw) || 0;
                                        };
                                        const fmtShortDur = (mins: number) => {
                                            const h = Math.floor(mins / 60);
                                            const m = Math.round(mins % 60);
                                            if (h > 0 && m > 0) return `${h}j ${m}m`;
                                            if (h > 0) return `${h}j`;
                                            return `${m}m`;
                                        };
                                        const initialSegs = details.filter((b: any) => !b.isExtension);
                                        const extSegs = details.filter((b: any) => b.isExtension);
                                        const mainSeg = initialSegs[0] || details[0];
                                        const mainTitle = mainSeg?.name || mainSeg?.title || mainSeg?.slot || table.activeTransaction?.fareName || 'Sesi';
                                        const mainMins = initialSegs.reduce((s: number, b: any) => s + parseDurMins(b.duration), 0);
                                        const extMins = extSegs.reduce((s: number, b: any) => s + parseDurMins(b.duration), 0);

                                        return (
                                            <span className="inline-flex items-center gap-1 truncate max-w-full">
                                                <span className={`font-semibold truncate ${isDark ? 'text-white/55' : 'text-slate-500'}`}>{mainTitle}</span>
                                                {mainMins > 0 && extMins === 0 && (
                                                    <span className="opacity-60 shrink-0">({fmtShortDur(mainMins)})</span>
                                                )}
                                                {extMins > 0 && (
                                                    <span className={`px-1.5 py-0.2 rounded-md text-[8px] sm:text-[9px] font-black shrink-0 ${
                                                        isDark ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/20' : 'bg-indigo-50 text-indigo-600'
                                                    }`}>
                                                        +{fmtShortDur(extMins)}
                                                    </span>
                                                )}
                                            </span>
                                        );
                                    })() : (
                                        <span>{table.activeTransaction?.fareName || '-'}</span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* ──── Stats: Duration & Bill ──── */}
                        {(() => {
                            const baseTotal = Math.max(Number(table.grandTotal || 0), currentTotal);
                            const paid = Number(table.activeTransaction?.paidAmount || 0);
                            const remaining = Math.max(0, baseTotal - paid);
                            const isPaidFull = !isNaN(remaining) && remaining === 0 && (baseTotal > 0 || paid > 0 || isSelfServiceTable);
                            const isPrepaidSession = table.sessionType === 'prepaid' || effectiveStatus === TableStatus.WARNING;

                            return (
                                <div className="grid grid-cols-2 gap-2">
                                    <div className={`px-3 py-2.5 rounded-xl transition-all ${
                                        effectiveStatus === TableStatus.WARNING
                                            ? 'bg-amber-500/15 border border-amber-500/30'
                                            : isDark ? 'bg-white/[0.06] border border-white/[0.06]' : 'bg-slate-50 border border-slate-100'
                                        }`}>
                                        <p className={`text-[9px] sm:text-[11px] font-semibold uppercase mb-1 flex items-center gap-1 ${
                                            effectiveStatus === TableStatus.WARNING
                                                ? 'text-amber-300 font-bold'
                                                : isDark ? 'text-white/40' : 'text-slate-400'
                                            }`}>
                                            <Timer className="w-3 h-3" /> {isPrepaidSession ? 'Sisa Waktu' : 'Durasi'}
                                        </p>
                                        <p className={`text-lg font-extrabold tabular-nums tracking-tight leading-none ${
                                            effectiveStatus === TableStatus.WARNING ? 'text-amber-400 animate-pulse' :
                                            isDark ? 'text-white' : 'text-slate-800'
                                            }`}>
                                            {timeLeft}
                                        </p>
                                    </div>
                                    <div className={`px-3 py-2.5 rounded-xl transition-all ${
                                        isPaidFull
                                            ? 'bg-emerald-500/15 border border-emerald-500/30'
                                            : isDark ? 'bg-white/[0.06] border border-white/[0.06]' : 'bg-slate-50 border border-slate-100'
                                        }`}>
                                        <p className={`text-[9px] sm:text-[11px] font-semibold uppercase mb-1 flex items-center gap-1 ${
                                            isPaidFull
                                                ? 'text-emerald-300 font-bold'
                                                : isDark ? 'text-white/40' : 'text-slate-400'
                                            }`}>
                                            <Wallet className="w-3 h-3" /> Tagihan
                                        </p>
                                        {isPaidFull ? (
                                            <div className="flex items-center gap-1 text-emerald-400">
                                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                                <span className="text-sm font-black uppercase tracking-wider leading-none">LUNAS</span>
                                            </div>
                                        ) : (
                                            <p className={`text-lg font-extrabold tabular-nums tracking-tight leading-none ${isDark ? 'text-white' : 'text-slate-800'}`}>
                                                {isNaN(remaining) ? '0' : remaining.toLocaleString()}
                                            </p>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}

                        {/* ──── Orders Badge ──── */}
                        {hasOrders && (
                            <button
                                onClick={() => setIsDetailsOpen(true)}
                                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition-all group/order ${isDark ? 'bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06]' : 'bg-slate-50 hover:bg-slate-100 border border-slate-100'
                                    }`}
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <Utensils className={`w-3 h-3 shrink-0 ${isDark ? 'text-amber-400/60' : 'text-amber-500'}`} />
                                    <span className={`text-[10px] sm:text-[12px] font-bold truncate ${isDark ? 'text-white/60' : 'text-slate-600'}`}>{orderCount} Menu</span>
                                    {(() => {
                                        const items = table.activeTransaction?.orderItems || [];
                                        const kdsItems = items.filter(i => i.station === 'KDS' && !['CANCEL_REQUESTED', 'CANCELLED'].includes(i.status?.toUpperCase()));
                                        const bdsItems = items.filter(i => i.station === 'BDS' && !['CANCEL_REQUESTED', 'CANCELLED'].includes(i.status?.toUpperCase()));

                                        if (kdsItems.length === 0 && bdsItems.length === 0) return null;

                                        const kdsRemaining = kdsItems.filter(i => !['DONE', 'SERVED', 'COMPLETED'].includes(i.status?.toUpperCase())).length;
                                        const bdsRemaining = bdsItems.filter(i => !['DONE', 'SERVED', 'COMPLETED'].includes(i.status?.toUpperCase())).length;

                                        const kdsStatus = kdsItems.length > 0 ? (kdsRemaining === 0 ? 'READY' : `${kdsRemaining} LEFT`) : null;
                                        const bdsStatus = bdsItems.length > 0 ? (bdsRemaining === 0 ? 'READY' : `${bdsRemaining} LEFT`) : null;

                                        return (
                                            <div className="flex gap-1 ml-1 overflow-x-auto no-scrollbar">
                                                {kdsStatus && (
                                                    <span className={`text-[8px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 ${kdsStatus === 'READY'
                                                        ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20 animate-pulse'
                                                        : isDark ? 'text-white/40 bg-white/5 border-white/10' : 'text-slate-400 bg-slate-50 border-slate-100'
                                                        }`}>
                                                        KDS: {kdsStatus}
                                                    </span>
                                                )}
                                                {bdsStatus && (
                                                    <span className={`text-[8px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded-full border shrink-0 ${bdsStatus === 'READY'
                                                        ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20 animate-pulse'
                                                        : isDark ? 'text-white/40 bg-white/5 border-white/10' : 'text-slate-400 bg-slate-50 border-slate-100'
                                                        }`}>
                                                        BDS: {bdsStatus}
                                                    </span>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                                <ChevronRight className={`w-3 h-3 shrink-0 transition-transform group-hover/order:translate-x-0.5 ${isDark ? 'text-white/20' : 'text-slate-300'}`} />
                            </button>
                        )}
                    </>
                )}
            </div>

            {/* ═══════════════════════════════════════════════════════
                ACTION BAR — Proportional, consistent buttons
            ═══════════════════════════════════════════════════════ */}
            <div className={`p-3 pt-0 mt-auto ${isDark ? '' : ''}`}>
                {effectiveStatus === TableStatus.AVAILABLE ? (
                    /* ── Available: Start button + Self-service QR button ── */
                    hasPermission('BILLIARD_START') && (
                        <div className="flex items-center gap-2">
                            <button
                                onClick={async () => {
                                    if (table.isOffline) {
                                        const proceed = await showConfirm(
                                            "Meja Sedang Offline",
                                            "Alat meja ini sedang tidak terhubung. Apakah Anda yakin ingin memaksakan MULAI sesi di sistem?",
                                            { confirmLabel: 'YA, LANJUTKAN', cancelLabel: 'BATAL' }
                                        );
                                        if (!proceed) return;
                                    }
                                    onStartSession(table.id);
                                }}
                                className={`flex-1 ${table.isOffline ? 'bg-slate-600 hover:bg-slate-700' : 'bg-emerald-600 hover:bg-emerald-700'} text-white py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2`}
                            >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                MULAI
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setShowQrModal(true);
                                }}
                                className={`p-2.5 rounded-xl border transition-all ${
                                    isDark
                                        ? 'bg-white/5 border-white/10 hover:bg-white/15 text-emerald-400 hover:text-emerald-300'
                                        : 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100 text-emerald-700'
                                }`}
                                title="Lihat/Cetak QR Meja untuk Customer Self-Service"
                            >
                                <QrCode className="w-4 h-4" />
                            </button>
                        </div>
                    )
                ) : effectiveStatus === TableStatus.WAITING_PAYMENT ? (
                    /* ── Billing: Payment actions ── */
                    <div className="space-y-1.5">
                        {selectedItemIds.length > 0 ? (
                            <button
                                onClick={() => {
                                    router.push(`/billing?tableId=${table.id}&type=billiard&selectedItems=${selectedItemIds.join(',')}`);
                                }}
                                className="w-full bg-amber-500 hover:bg-amber-600 text-white py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                            >
                                <CreditCard className="w-3.5 h-3.5" />
                                BAYAR CICIL ({selectedItemIds.length})
                            </button>
                        ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                    {hasPermission('BILLIARD_PAY') && (
                                        (() => {
                                            const baseTotal = Math.max(Number(table.grandTotal || 0), currentTotal);
                                            const paid = Number(table.activeTransaction?.paidAmount || 0);
                                            const unpaid = Math.max(0, baseTotal - paid);

                                            if (unpaid <= 1 && (table.activeTransaction?.paidAmount ?? 0) > 0) {
                                                return (
                                                    <button
                                                        onClick={() => onBilling(table.id, table.activeTransaction?.id)}
                                                        className="col-span-2 bg-emerald-500 hover:bg-emerald-600 text-white py-2.5 rounded-xl font-bold text-[10px] sm:text-[12px] active:scale-[0.97] transition-all flex items-center justify-center gap-1.5 animate-pulse"
                                                    >
                                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                                        <span className="truncate">LUNAS</span>
                                                    </button>
                                                );
                                            }

                                            return (
                                                <button
                                                    onClick={() => onBilling(table.id, table.activeTransaction?.id)}
                                                    className={`col-span-2 ${
                                                        isCustomerAtCashier
                                                            ? 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white shadow-lg shadow-emerald-500/30 animate-pulse'
                                                            : 'bg-violet-600 hover:bg-violet-700 text-white'
                                                    } py-2.5 rounded-xl font-bold text-[10px] sm:text-[12px] active:scale-[0.97] transition-all flex items-center justify-center gap-1.5`}
                                                >
                                                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                                                    <span className="whitespace-nowrap">BAYAR</span>
                                                </button>
                                            );
                                        })()
                                    )}
                                    {hasPermission('BILLIARD_EXTEND') && (
                                        <button
                                            onClick={() => onExtend(table.id)}
                                            className="bg-white/10 hover:bg-white/15 text-white/80 border border-white/10 py-2.5 rounded-xl font-bold text-[10px] sm:text-[12px] active:scale-[0.97] transition-all flex items-center justify-center"
                                            title="Tambah Waktu"
                                        >
                                            <Clock className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                    {hasPermission('BILLIARD_PREVIEW') && (
                                        <button
                                            onClick={() => setIsPreviewOpen(true)}
                                            className="bg-white/10 hover:bg-white/15 text-white/60 border border-white/10 py-2.5 rounded-xl flex items-center justify-center transition-all active:scale-[0.97]"
                                            title="Lihat Nota"
                                        >
                                            <Receipt className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                            </div>
                        )}
                    </div>
                ) : (
                    /* ── In Use / Warning: Full action bar ── */
                    <div className="space-y-1.5">
                        {selectedItemIds.length > 0 ? (
                            <button
                                onClick={() => {
                                    router.push(`/billing?tableId=${table.id}&type=billiard&selectedItems=${selectedItemIds.join(',')}`);
                                }}
                                className="w-full bg-amber-500 hover:bg-amber-600 text-white py-2.5 rounded-xl font-bold text-xs sm:text-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                            >
                                <CreditCard className="w-3.5 h-3.5" />
                                BAYAR CICIL ({selectedItemIds.length})
                            </button>
                        ) : (
                            <button
                                onClick={() => onExtend(table.id)}
                                className={`w-full py-2.5 rounded-xl font-bold text-xs sm:text-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2 ${
                                    isExtendCashierRequest
                                        ? 'bg-gradient-to-r from-amber-400 via-amber-300 to-emerald-400 hover:from-amber-300 hover:to-emerald-300 text-slate-950 font-black shadow-lg shadow-amber-500/30 animate-pulse'
                                        : effectiveStatus === TableStatus.WARNING
                                            ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-black shadow-md shadow-amber-500/25 animate-pulse'
                                            : isDark
                                                ? 'bg-white/[0.08] hover:bg-white/[0.12] text-white/80 border border-white/[0.08]'
                                                : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200'
                                    }`}
                            >
                                <Clock className="w-3.5 h-3.5" />
                                {isExtendCashierRequest ? 'TAMBAH WAKTU (DI KASIR)' : 'TAMBAH WAKTU'}
                            </button>
                        )}
                        {/* Action icon row */}
                        {/* Action icon row: Compact 6-column Grid */}
                        <div className="grid grid-cols-3 md:grid-cols-6 gap-1">
                            {hasPermission('BILLIARD_STOP') && (
                                <button
                                    onClick={() => onStopSession(table.id)}
                                    className={`py-2 rounded-xl flex items-center justify-center transition-all active:scale-[0.95] ${isDark
                                        ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/10'
                                        : 'bg-rose-50 hover:bg-rose-100 text-rose-500 border border-rose-100'
                                        }`}
                                    title="Stop Sesi"
                                >
                                    <Square className="w-3.5 h-3.5 fill-current" />
                                </button>
                            )}
                            {hasPermission('BILLIARD_ORDER') && (
                                <button
                                    disabled={isSelfServiceTable}
                                    onClick={() => !isSelfServiceTable && onOrder(table.id)}
                                    className={`py-2 rounded-xl flex items-center justify-center transition-all ${
                                        isSelfServiceTable
                                            ? 'bg-white/[0.02] text-white/15 border border-white/[0.04] cursor-not-allowed'
                                            : isDark
                                                ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/10 active:scale-[0.95]'
                                                : 'bg-amber-50 hover:bg-amber-100 text-amber-600 border border-amber-100 active:scale-[0.95]'
                                        }`}
                                    title={isSelfServiceTable ? 'Dikunci: Meja QR Mandiri (Pesan F&B wajib via QRIS di HP pelanggan)' : 'Pesan Menu'}
                                >
                                    <Utensils className="w-3.5 h-3.5" />
                                </button>
                            )}
                            {hasPermission('BILLIARD_MOVE') && (
                                <button
                                    disabled={isSelfServiceTable}
                                    onClick={() => !isSelfServiceTable && onMove && onMove(table.id)}
                                    className={`py-2 rounded-xl flex items-center justify-center transition-all ${
                                        isSelfServiceTable
                                            ? 'bg-white/[0.02] text-white/15 border border-white/[0.04] cursor-not-allowed'
                                            : isDark
                                                ? 'bg-white/[0.05] hover:bg-white/[0.10] text-white/30 border border-white/[0.06] active:scale-[0.95]'
                                                : 'bg-slate-50 hover:bg-slate-100 text-slate-400 border border-slate-100 active:scale-[0.95]'
                                        }`}
                                    title={isSelfServiceTable ? 'Dikunci: Meja QR Mandiri terikat dengan QR fisik meja' : 'Pindah Meja'}
                                >
                                    <ArrowLeftRight className="w-3.5 h-3.5" />
                                </button>
                            )}
                            {hasPermission('BILLIARD_PREVIEW') && (
                                <button
                                    onClick={() => setIsPreviewOpen(true)}
                                    className={`py-2 rounded-xl flex items-center justify-center transition-all active:scale-[0.95] ${isDark
                                        ? 'bg-white/[0.05] hover:bg-white/[0.10] text-white/40 border border-white/[0.06]'
                                        : 'bg-slate-50 hover:bg-slate-100 text-slate-400 border border-slate-100'
                                        }`}
                                    title="Lihat Nota"
                                >
                                    <Receipt className="w-3.5 h-3.5" />
                                </button>
                            )}
                            {table.stationType === 'PLAYSTATION' ? (
                                <button
                                    onClick={() => setIsMsgModalOpen(true)}
                                    className={`py-2 rounded-xl flex items-center justify-center transition-all active:scale-[0.95] border ${isDark
                                        ? 'bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 border-indigo-500/10'
                                        : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-100'
                                        }`}
                                    title="Kirim Pesan ke TV"
                                >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                </button>
                            ) : (
                                hasPermission('BILLIARD_LIGHT') && (
                                    <button
                                        onClick={() => onToggleLight(table.id, !table.isLightOn)}
                                        className={`py-2 rounded-xl flex items-center justify-center transition-all active:scale-[0.95] border ${table.isLightOn
                                            ? isDark ? 'bg-yellow-500/15 text-yellow-400 border-yellow-500/15' : 'bg-yellow-50 text-yellow-500 border-yellow-100'
                                            : isDark ? 'bg-white/[0.05] text-white/30 border-white/[0.06]' : 'bg-white text-slate-300 border-slate-200'
                                            }`}
                                        title="Lampu"
                                    >
                                        <Lightbulb className={`w-3.5 h-3.5 ${table.isLightOn ? 'fill-current' : ''}`} />
                                    </button>
                                )
                            )}
                            {hasPermission('ADMIN_RESET') && (
                                <button
                                    onClick={() => onForceReset && onForceReset(table.id)}
                                    className={`py-2 rounded-xl flex items-center justify-center transition-all active:scale-[0.95] ${isDark
                                        ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/20'
                                        : 'bg-rose-100 hover:bg-rose-200 text-rose-600 border border-rose-200'
                                        }`}
                                    title="Force Reset (Admin)"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            )}
                        </div>

                        {/* PlayStation Emergency Lock Row */}
                        {table.stationType === 'PLAYSTATION' && (
                            <button
                                onClick={handleEmergencyToggle}
                                disabled={tvToggling}
                                className={`w-full py-2.5 rounded-2xl font-black text-xs sm:text-sm transition-all flex items-center justify-center gap-2 border-2 active:scale-[0.98] mt-0.5 ${
                                    tvToggling
                                        ? 'bg-white/5 border-white/10 text-white/20 cursor-wait'
                                        : tvLocked
                                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/25 shadow-lg shadow-emerald-500/10'
                                            : 'bg-rose-500/15 border-rose-500/40 text-rose-400 hover:bg-rose-500/25 shadow-lg shadow-rose-500/10'
                                }`}
                                title={tvLocked ? 'Buka kunci layar TV' : 'Kunci layar TV darurat'}
                            >
                                {tvToggling ? (
                                    <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Memproses...</>
                                ) : tvLocked ? (
                                    <><Power className="w-3.5 h-3.5" /> 🔓 BUKA KUNCI TV</>
                                ) : (
                                    <><Ban className="w-3.5 h-3.5" /> 🔒 KUNCI DARURAT TV</>
                                )}
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* ─── Offline Mask Removed — v17.7 cleanup ─── */}

            <TableInvoicePreviewModal
                isOpen={isPreviewOpen}
                onClose={() => setIsPreviewOpen(false)}
                tableId={table.id}
                tableName={table.tableName}
                initialData={table.activeTransaction}
            />

            <TableOrderDetailsModal
                isOpen={isDetailsOpen && hasOrders}
                onClose={() => setIsDetailsOpen(false)}
                tableName={table.tableName}
                orderItems={table.activeTransaction?.orderItems || []}
                selectedItemIds={selectedItemIds}
                onToggleItem={(itemId: number) => {
                    const orderItems = table.activeTransaction?.orderItems || [];
                    const clickedItem = orderItems.find((i: any) => i.id === itemId);
                    
                    if (!clickedItem) return;

                    setSelectedItemIds(prev => {
                        let newSelected = [...prev];
                        const isCurrentlySelected = prev.includes(itemId);

                        if ((clickedItem as any).bundleGroupId) {
                            // Group toggle all items in the same bundle
                            const bundleItemIds = orderItems
                                .filter((i: any) => i.bundleGroupId === (clickedItem as any).bundleGroupId)
                                .map((i: any) => i.id);

                            if (isCurrentlySelected) {
                                newSelected = newSelected.filter(id => !bundleItemIds.includes(id));
                            } else {
                                const toAdd = bundleItemIds.filter(id => !newSelected.includes(id));
                                newSelected = [...newSelected, ...toAdd];
                            }
                        } else {
                            if (isCurrentlySelected) {
                                newSelected = newSelected.filter(id => id !== itemId);
                            } else {
                                newSelected.push(itemId);
                            }
                        }
                        return newSelected;
                    });
                }}
                onCancelItem={onCancelItem}
                hasCancelPermission={hasPermission('BILLIARD_CANCEL_ITEM')}
            />

            {isMsgModalOpen && (
                <TvMessageModal
                    tableName={table.tableName}
                    durationStr={timeLeft}
                    billStr={isNaN(Math.max(0, Math.max(Number(table.grandTotal || 0), currentTotal) - Number(table.activeTransaction?.paidAmount || 0))) ? '0' : Math.max(0, Math.max(Number(table.grandTotal || 0), currentTotal) - Number(table.activeTransaction?.paidAmount || 0)).toLocaleString('id-ID')}
                    onClose={() => setIsMsgModalOpen(false)}
                    onSend={handleSendTvMessage}
                />
            )}

            <TableQrModal
                tableId={table.id}
                tableName={table.tableName}
                isOpen={showQrModal}
                onClose={() => setShowQrModal(false)}
            />
        </div >
    );
};

export default React.memo(TableCard);
