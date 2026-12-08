'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams } from 'next/navigation';
import axios from 'axios';
import { socket } from '@/lib/socket';
import {
    Coffee,
    Utensils,
    Search,
    ShoppingBag,
    Plus,
    Minus,
    MessageSquare,
    CheckCircle2,
    AlertCircle,
    RefreshCw,
    QrCode,
    Copy,
    Check,
    ArrowLeft,
    User,
    Sparkles,
    ChevronDown,
    ChevronUp,
    Clock,
    Download,
    ShieldCheck,
    X,
} from 'lucide-react';

interface CafeTableInfo {
    id: number;
    tableName: string;
    capacity: number;
    publicToken: string;
    status: string;
    currentCustomer: string | null;
}

interface MerchantInfo {
    name: string;
    address: string;
    hasQris: boolean;
    ppnPercentage: number;
    serviceChargePercentage: number;
    roundingKelipatan: number;
}

interface MenuItem {
    id: number;
    name: string;
    category: string;
    categoryId: number;
    price: number;
    originalPrice: number;
    hasDiscount: boolean;
    description: string;
    imageUrl: string | null;
    department: string;
    isAvailable: boolean;
}

interface CartEntry {
    item: MenuItem;
    quantity: number;
    note: string;
}

interface ActiveOrderItem {
    id: number;
    name: string;
    quantity: number;
    price: number;
    subtotal: number;
    status: string;
    isPaid: boolean;
    note: string | null;
}

interface QrisOrderResult {
    transactionId: number;
    invoiceNumber: string;
    cafeTableId: number;
    tableName: string;
    customerName: string;
    items: { id: number; name: string; quantity: number; price: number; subtotal: number; note?: string }[];
    itemCount: number;
    basePrice: number;
    charges: {
        subtotal: number;
        serviceCharge: number;
        vat: number;
        rounding: number;
        total: number;
    };
    uniqueCode: number;
    amount: number;
    qrisString: string;
    qrCodeDataUrl: string;
}

export default function SelfOrderCafePage() {
    const params = useParams();
    const rawTableId = Array.isArray(params?.tableId) ? params.tableId[0] : (params?.tableId as string);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tableInfo, setTableInfo] = useState<CafeTableInfo | null>(null);
    const [merchant, setMerchant] = useState<MerchantInfo | null>(null);
    const [activeOrders, setActiveOrders] = useState<ActiveOrderItem[]>([]);
    const [showActiveOrders, setShowActiveOrders] = useState(false);

    const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
    const [categories, setCategories] = useState<string[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
    const [searchQuery, setSearchQuery] = useState('');

    const [customerName, setCustomerName] = useState('');
    const [cart, setCart] = useState<Record<number, CartEntry>>({});
    const [editingNoteId, setEditingNoteId] = useState<number | null>(null);

    const [step, setStep] = useState<'menu' | 'qris' | 'success'>('menu');
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [qrisOrder, setQrisOrder] = useState<QrisOrderResult | null>(null);
    const [copiedAmount, setCopiedAmount] = useState(false);

    const fetchInitialData = useCallback(async () => {
        if (!rawTableId) return;
        try {
            setLoading(true);
            setError(null);
            const [tableRes, menuRes] = await Promise.all([
                axios.get(`/cafe-table/self-service/table/${rawTableId}`),
                axios.get('/billiard/self-service/menu'),
            ]);

            const tInfo: CafeTableInfo = tableRes.data.table;
            setTableInfo(tInfo);
            setMerchant(tableRes.data.merchant);
            setActiveOrders(tableRes.data.activeOrders || []);

            // Muat nama pelanggan dari localStorage atau currentCustomer
            try {
                const savedName = localStorage.getItem(`voc_cafe_customer_${tInfo.id}`);
                if (savedName) {
                    setCustomerName(savedName);
                } else if (tInfo.currentCustomer) {
                    setCustomerName(tInfo.currentCustomer);
                }
            } catch {}

            const items: MenuItem[] = menuRes.data.items || [];
            setMenuItems(items);
            const uniqueCats = Array.from(new Set(items.map((i) => i.category))).filter(Boolean);
            setCategories(uniqueCats);
        } catch (err: any) {
            setError(
                err?.response?.data?.message ||
                    'Meja Cafe tidak ditemukan atau QR Code sudah tidak berlaku.',
            );
        } finally {
            setLoading(false);
        }
    }, [rawTableId]);

    useEffect(() => {
        fetchInitialData();
    }, [fetchInitialData]);

    // Simpan nama pelanggan agar tidak perlu mengetik ulang saat pesan lagi
    useEffect(() => {
        if (tableInfo?.id && customerName.trim()) {
            try {
                localStorage.setItem(`voc_cafe_customer_${tableInfo.id}`, customerName.trim());
            } catch {}
        }
    }, [tableInfo?.id, customerName]);

    // Dengarkan notifikasi pembayaran lunas via Socket + Polling fallback saat di layar QRIS
    useEffect(() => {
        if (step !== 'qris' || !qrisOrder) return;

        const handleOrderPaid = (payload: any) => {
            const matchByTx =
                payload?.transactionId &&
                Number(payload.transactionId) === Number(qrisOrder.transactionId);
            const matchByAmount =
                payload?.amount &&
                Math.round(Number(payload.amount)) === Math.round(Number(qrisOrder.amount));
            const matchByTable =
                (payload?.cafeTableId &&
                    Number(payload.cafeTableId) === Number(qrisOrder.cafeTableId)) ||
                (payload?.publicToken && tableInfo?.publicToken === payload.publicToken);

            if ((matchByTx && matchByAmount) || (matchByTable && matchByAmount)) {
                setStep('success');
                setCart({});
                fetchInitialData();
            }
        };

        socket.on('self_service_order_paid', handleOrderPaid);
        socket.on('payment_notification_success', handleOrderPaid);

        const pollTimer = setInterval(async () => {
            try {
                const res = await axios.get(
                    `/cafe-table/self-service/order/${qrisOrder.transactionId}/status?amount=${qrisOrder.amount}`,
                );
                if (res.data?.isPaid) {
                    setStep('success');
                    setCart({});
                    fetchInitialData();
                }
            } catch {}
        }, 3000);

        return () => {
            socket.off('self_service_order_paid', handleOrderPaid);
            socket.off('payment_notification_success', handleOrderPaid);
            clearInterval(pollTimer);
        };
    }, [step, qrisOrder, tableInfo?.publicToken, fetchInitialData]);

    const filteredMenu = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return menuItems.filter((item) => {
            const catMatch = selectedCategory === 'ALL' || item.category === selectedCategory;
            const searchMatch =
                !q ||
                item.name.toLowerCase().includes(q) ||
                item.category.toLowerCase().includes(q) ||
                (item.description && item.description.toLowerCase().includes(q));
            return catMatch && searchMatch;
        });
    }, [menuItems, selectedCategory, searchQuery]);

    const cartList = useMemo(() => Object.values(cart), [cart]);
    const totalCartItems = useMemo(
        () => cartList.reduce((acc, entry) => acc + entry.quantity, 0),
        [cartList],
    );
    const cartSubtotal = useMemo(
        () => cartList.reduce((acc, entry) => acc + entry.item.price * entry.quantity, 0),
        [cartList],
    );

    const addToCart = (item: MenuItem) => {
        if (!item.isAvailable) return;
        setCart((prev) => {
            const existing = prev[item.id];
            return {
                ...prev,
                [item.id]: {
                    item,
                    quantity: (existing?.quantity || 0) + 1,
                    note: existing?.note || '',
                },
            };
        });
    };

    const decrementCart = (itemId: number) => {
        setCart((prev) => {
            const existing = prev[itemId];
            if (!existing) return prev;
            if (existing.quantity <= 1) {
                const next = { ...prev };
                delete next[itemId];
                return next;
            }
            return {
                ...prev,
                [itemId]: { ...existing, quantity: existing.quantity - 1 },
            };
        });
    };

    const updateNote = (itemId: number, note: string) => {
        setCart((prev) => {
            const existing = prev[itemId];
            if (!existing) return prev;
            return {
                ...prev,
                [itemId]: { ...existing, note },
            };
        });
    };

    const handleCheckoutQris = async () => {
        if (cartList.length === 0) return;
        setSubmitError(null);

        try {
            setSubmitting(true);
            const payload = {
                customerName: customerName.trim() || undefined,
                items: cartList.map((c) => ({
                    id: c.item.id,
                    quantity: c.quantity,
                    note: c.note.trim() || undefined,
                })),
            };
            const res = await axios.post(
                `/cafe-table/self-service/table/${rawTableId}/order`,
                payload,
            );
            setQrisOrder(res.data);
            setStep('qris');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err: any) {
            setSubmitError(
                err?.response?.data?.message || 'Gagal membuat pesanan QRIS. Silakan coba lagi.',
            );
        } finally {
            setSubmitting(false);
        }
    };

    const handleCopyAmount = () => {
        if (!qrisOrder) return;
        navigator.clipboard.writeText(String(qrisOrder.amount));
        setCopiedAmount(true);
        setTimeout(() => setCopiedAmount(false), 2000);
    };

    const handleDownloadQr = () => {
        if (!qrisOrder?.qrCodeDataUrl) return;
        const link = document.createElement('a');
        link.href = qrisOrder.qrCodeDataUrl;
        link.download = `QRIS-${qrisOrder.tableName}-${qrisOrder.invoiceNumber}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    // ─── Loading State ────────────────────────────────────────────────────────
    if (loading) {
        return (
            <div className="min-h-screen bg-[#070B14] text-white flex flex-col items-center justify-center p-6">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mb-4 animate-pulse">
                    <Coffee className="w-6 h-6 text-emerald-400" />
                </div>
                <p className="text-sm font-bold text-slate-300">Memuat Menu Cafe...</p>
            </div>
        );
    }

    // ─── Error State ──────────────────────────────────────────────────────────
    if (error || !tableInfo) {
        return (
            <div className="min-h-screen bg-[#070B14] text-white flex flex-col items-center justify-center p-6 text-center">
                <div className="max-w-sm w-full bg-slate-900/80 border border-slate-800 rounded-3xl p-7">
                    <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mb-4">
                        <AlertCircle className="w-7 h-7 text-rose-400" />
                    </div>
                    <h1 className="text-lg font-black mb-2">QR Meja Tidak Valid</h1>
                    <p className="text-xs text-slate-400 leading-relaxed mb-6">
                        {error || 'Silakan scan ulang stiker QR Code yang tertempel di meja Cafe Anda.'}
                    </p>
                    <button
                        onClick={fetchInitialData}
                        className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                        <RefreshCw className="w-4 h-4" /> Coba Muat Ulang
                    </button>
                </div>
            </div>
        );
    }

    // ─── Success Screen ───────────────────────────────────────────────────────
    if (step === 'success' && qrisOrder) {
        return (
            <div className="min-h-screen bg-[#070B14] text-white flex flex-col items-center justify-center p-5">
                <div className="max-w-md w-full bg-slate-900/90 border border-emerald-500/30 rounded-3xl p-6 shadow-2xl shadow-emerald-950/50">
                    <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mb-4">
                        <CheckCircle2 className="w-9 h-9 text-emerald-400" />
                    </div>
                    <div className="text-center mb-5">
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-black uppercase tracking-widest text-emerald-300 mb-2">
                            <Sparkles className="w-3 h-3" /> Pembayaran Lunas
                        </span>
                        <h1 className="text-xl font-black tracking-tight">
                            Pesanan Diproses Dapur & Bar!
                        </h1>
                        <p className="text-xs text-slate-400 mt-1.5">
                            Pesanan Anda otomatis dikirim ke Kitchen & Bar. Waiter akan segera mengantar ke{' '}
                            <span className="text-white font-bold">{qrisOrder.tableName}</span>.
                        </p>
                    </div>

                    <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-2.5 mb-5">
                        <div className="flex justify-between text-xs">
                            <span className="text-slate-400">Meja</span>
                            <span className="font-bold text-white">{qrisOrder.tableName}</span>
                        </div>
                        <div className="flex justify-between text-xs">
                            <span className="text-slate-400">Atas Nama</span>
                            <span className="font-bold text-white">{qrisOrder.customerName}</span>
                        </div>
                        <div className="flex justify-between text-xs">
                            <span className="text-slate-400">No. Invoice</span>
                            <span className="font-mono text-[11px] text-slate-300">
                                {qrisOrder.invoiceNumber}
                            </span>
                        </div>
                        <div className="border-t border-slate-800 pt-2.5 space-y-1.5">
                            {qrisOrder.items.map((it, idx) => (
                                <div key={idx} className="flex justify-between text-xs">
                                    <span className="text-slate-300">
                                        {it.quantity}x {it.name}
                                        {it.note ? (
                                            <span className="block text-[10px] text-amber-300/80">
                                                Catatan: {it.note}
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className="font-semibold text-slate-200 tabular-nums">
                                        Rp {it.subtotal.toLocaleString('id-ID')}
                                    </span>
                                </div>
                            ))}
                        </div>
                        <div className="border-t border-slate-800 pt-2.5 flex justify-between items-center">
                            <span className="text-xs font-bold text-slate-300">Total Dibayar</span>
                            <span className="text-base font-black text-emerald-400 tabular-nums">
                                Rp {qrisOrder.amount.toLocaleString('id-ID')}
                            </span>
                        </div>
                    </div>

                    <button
                        onClick={() => {
                            setQrisOrder(null);
                            setStep('menu');
                            fetchInitialData();
                        }}
                        className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm transition-all active:scale-[0.98]"
                    >
                        Pesan Menu Tambahan
                    </button>
                </div>
            </div>
        );
    }

    // ─── QRIS Payment Screen ──────────────────────────────────────────────────
    if (step === 'qris' && qrisOrder) {
        return (
            <div className="min-h-screen bg-[#070B14] text-white pb-10">
                <div className="max-w-md mx-auto px-4 pt-5">
                    <button
                        onClick={() => setStep('menu')}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-white mb-4 transition-colors"
                    >
                        <ArrowLeft className="w-4 h-4" /> Ubah Pesanan
                    </button>

                    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-2xl">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400">
                                    Pembayaran QRIS Otomatis
                                </p>
                                <h1 className="text-lg font-black">{qrisOrder.tableName}</h1>
                            </div>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-black text-amber-300 animate-pulse">
                                <Clock className="w-3 h-3" /> Menunggu Bayar
                            </span>
                        </div>

                        {/* QR Code */}
                        <div className="bg-white rounded-2xl p-4 flex flex-col items-center mb-4">
                            <img
                                src={qrisOrder.qrCodeDataUrl}
                                alt="QRIS Pembayaran"
                                className="w-60 h-60 object-contain"
                            />
                            <p className="text-[11px] font-bold text-slate-600 mt-2 text-center">
                                Scan dengan GoPay, OVO, DANA, ShopeePay, BCA Mobile, Livin&apos;, atau aplikasi bank lainnya
                            </p>
                        </div>

                        {/* Action buttons for QR */}
                        <div className="grid grid-cols-2 gap-2 mb-4">
                            <button
                                onClick={handleDownloadQr}
                                className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                            >
                                <Download className="w-3.5 h-3.5 text-emerald-400" /> Simpan QR
                            </button>
                            <button
                                onClick={handleCopyAmount}
                                className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                            >
                                {copiedAmount ? (
                                    <>
                                        <Check className="w-3.5 h-3.5 text-emerald-400" /> Tersalin!
                                    </>
                                ) : (
                                    <>
                                        <Copy className="w-3.5 h-3.5 text-sky-400" /> Salin Nominal
                                    </>
                                )}
                            </button>
                        </div>

                        {/* Nominal Breakdown */}
                        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-2 text-xs mb-4">
                            <div className="flex justify-between text-slate-400">
                                <span>Subtotal ({qrisOrder.itemCount} item)</span>
                                <span className="tabular-nums">
                                    Rp {qrisOrder.basePrice.toLocaleString('id-ID')}
                                </span>
                            </div>
                            {qrisOrder.charges.serviceCharge > 0 && (
                                <div className="flex justify-between text-slate-400">
                                    <span>Service Charge</span>
                                    <span className="tabular-nums">
                                        Rp {qrisOrder.charges.serviceCharge.toLocaleString('id-ID')}
                                    </span>
                                </div>
                            )}
                            {qrisOrder.charges.vat > 0 && (
                                <div className="flex justify-between text-slate-400">
                                    <span>PPN</span>
                                    <span className="tabular-nums">
                                        Rp {qrisOrder.charges.vat.toLocaleString('id-ID')}
                                    </span>
                                </div>
                            )}
                            {qrisOrder.charges.rounding !== 0 && (
                                <div className="flex justify-between text-slate-400">
                                    <span>Pembulatan</span>
                                    <span className="tabular-nums">
                                        Rp {qrisOrder.charges.rounding.toLocaleString('id-ID')}
                                    </span>
                                </div>
                            )}
                            <div className="flex justify-between text-amber-300">
                                <span>Kode Unik Verifikasi</span>
                                <span className="tabular-nums font-bold">
                                    +Rp {qrisOrder.uniqueCode}
                                </span>
                            </div>
                            <div className="border-t border-slate-800 pt-2.5 flex justify-between items-center">
                                <span className="font-black text-white">Total Bayar QRIS</span>
                                <span className="text-lg font-black text-emerald-400 tabular-nums">
                                    Rp {qrisOrder.amount.toLocaleString('id-ID')}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-200/90 leading-relaxed">
                            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            <span>
                                Setelah transfer QRIS berhasil, pesanan Anda akan <strong>otomatis masuk ke Dapur & Bar</strong> tanpa perlu konfirmasi ke kasir.
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // ─── Menu Catalog Screen ──────────────────────────────────────────────────
    return (
        <div className="min-h-screen bg-[#070B14] text-white pb-32">
            {/* Sticky Header */}
            <header className="sticky top-0 z-30 bg-[#070B14]/90 backdrop-blur-xl border-b border-slate-800/80">
                <div className="max-w-lg mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shrink-0 shadow-lg shadow-emerald-950/50">
                            <Coffee className="w-5 h-5 text-slate-950" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400 truncate">
                                {merchant?.name || 'VOC BILLIARD CAFE'}
                            </p>
                            <div className="flex items-center gap-2">
                                <h1 className="text-base font-black truncate">{tableInfo.tableName}</h1>
                                <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[9px] font-black uppercase tracking-wider text-slate-300 shrink-0">
                                    Self-Order
                                </span>
                            </div>
                        </div>
                    </div>
                    <button
                        onClick={fetchInitialData}
                        className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-400 hover:text-white transition-colors shrink-0"
                        title="Refresh"
                    >
                        <RefreshCw className="w-4 h-4" />
                    </button>
                </div>
            </header>

            <main className="max-w-lg mx-auto px-4 pt-4 space-y-4">
                {/* Customer Name Input */}
                <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-3 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center shrink-0">
                        <User className="w-4 h-4 text-emerald-400" />
                    </div>
                    <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Masukkan Nama Anda (opsional, untuk pengantaran)"
                        className="w-full bg-transparent text-xs font-semibold text-white placeholder-slate-500 focus:outline-none"
                    />
                </div>

                {/* Active Orders Banner (if any) */}
                {activeOrders.length > 0 && (
                    <div className="bg-indigo-950/40 border border-indigo-500/30 rounded-2xl overflow-hidden">
                        <button
                            onClick={() => setShowActiveOrders((v) => !v)}
                            className="w-full px-4 py-3 flex items-center justify-between text-left"
                        >
                            <div className="flex items-center gap-2">
                                <Utensils className="w-4 h-4 text-indigo-400" />
                                <span className="text-xs font-bold text-indigo-100">
                                    Pesanan Aktif di Meja ({activeOrders.length} item)
                                </span>
                            </div>
                            {showActiveOrders ? (
                                <ChevronUp className="w-4 h-4 text-indigo-300" />
                            ) : (
                                <ChevronDown className="w-4 h-4 text-indigo-300" />
                            )}
                        </button>
                        {showActiveOrders && (
                            <div className="px-4 pb-3 space-y-2 border-t border-indigo-500/20 pt-2.5">
                                {activeOrders.map((ord) => (
                                    <div key={ord.id} className="flex items-center justify-between text-xs">
                                        <div className="min-w-0 pr-2">
                                            <span className="font-bold text-white">
                                                {ord.quantity}x {ord.name}
                                            </span>
                                            {ord.note && (
                                                <p className="text-[10px] text-slate-400 truncate">
                                                    Catatan: {ord.note}
                                                </p>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <span
                                                className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase ${
                                                    ['DONE', 'SERVED', 'COMPLETED'].includes(
                                                        ord.status?.toUpperCase(),
                                                    )
                                                        ? 'bg-emerald-500/20 text-emerald-300'
                                                        : 'bg-amber-500/20 text-amber-300'
                                                }`}
                                            >
                                                {ord.status}
                                            </span>
                                            {ord.isPaid && (
                                                <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[9px] font-black">
                                                    LUNAS
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {!merchant?.hasQris && (
                    <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
                        <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                            QRIS Toko belum diaktifkan oleh admin. Anda tetap bisa melihat daftar menu, silakan panggil waiter untuk pemesanan.
                        </span>
                    </div>
                )}

                {submitError && (
                    <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-2">
                        <span>{submitError}</span>
                        <button onClick={() => setSubmitError(null)}>
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                )}

                {/* Search Bar */}
                <div className="relative">
                    <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari makanan, kopi, snack..."
                        className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-slate-900 border border-slate-800 text-xs font-medium text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/50"
                    />
                </div>

                {/* Category Pills */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                    <button
                        onClick={() => setSelectedCategory('ALL')}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                            selectedCategory === 'ALL'
                                ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                                : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
                        }`}
                    >
                        Semua ({menuItems.length})
                    </button>
                    {categories.map((cat) => (
                        <button
                            key={cat}
                            onClick={() => setSelectedCategory(cat)}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                                selectedCategory === cat
                                    ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                                    : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-white'
                            }`}
                        >
                            {cat}
                        </button>
                    ))}
                </div>

                {/* Menu Grid */}
                {filteredMenu.length === 0 ? (
                    <div className="py-12 text-center text-slate-500 text-xs">
                        Menu tidak ditemukan.
                    </div>
                ) : (
                    <div className="space-y-2.5">
                        {filteredMenu.map((item) => {
                            const inCart = cart[item.id];
                            const qty = inCart?.quantity || 0;
                            const isNoteOpen = editingNoteId === item.id;

                            return (
                                <div
                                    key={item.id}
                                    className={`rounded-2xl border p-3.5 transition-all ${
                                        qty > 0
                                            ? 'bg-slate-900/95 border-emerald-500/40 shadow-lg shadow-emerald-950/30'
                                            : 'bg-slate-900/60 border-slate-800/90'
                                    } ${!item.isAvailable ? 'opacity-50' : ''}`}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-start gap-3 min-w-0 flex-1">
                                            {item.imageUrl ? (
                                                <img
                                                    src={item.imageUrl}
                                                    alt={item.name}
                                                    className="w-14 h-14 rounded-xl object-cover shrink-0 bg-slate-800"
                                                />
                                            ) : (
                                                <div className="w-12 h-12 rounded-xl bg-slate-800/90 border border-slate-700/60 flex items-center justify-center shrink-0">
                                                    {item.department === 'BAR' ? (
                                                        <Coffee className="w-5 h-5 text-amber-400" />
                                                    ) : (
                                                        <Utensils className="w-5 h-5 text-emerald-400" />
                                                    )}
                                                </div>
                                            )}
                                            <div className="min-w-0 flex-1">
                                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                                    {item.category}
                                                </p>
                                                <h3 className="text-sm font-bold text-white leading-snug">
                                                    {item.name}
                                                </h3>
                                                {item.description && (
                                                    <p className="text-[11px] text-slate-400 line-clamp-2 mt-0.5">
                                                        {item.description}
                                                    </p>
                                                )}
                                                <div className="flex items-center gap-2 mt-1.5">
                                                    <span className="text-sm font-black text-emerald-400 tabular-nums">
                                                        Rp {item.price.toLocaleString('id-ID')}
                                                    </span>
                                                    {item.hasDiscount && (
                                                        <span className="text-[11px] text-slate-500 line-through tabular-nums">
                                                            Rp {item.originalPrice.toLocaleString('id-ID')}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Add / Quantity Controls */}
                                        <div className="shrink-0 flex flex-col items-end gap-1.5">
                                            {!item.isAvailable ? (
                                                <span className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 text-[10px] font-black uppercase">
                                                    Habis
                                                </span>
                                            ) : qty === 0 ? (
                                                <button
                                                    onClick={() => addToCart(item)}
                                                    className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-black flex items-center gap-1 transition-all active:scale-95"
                                                >
                                                    <Plus className="w-3.5 h-3.5" /> Tambah
                                                </button>
                                            ) : (
                                                <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-xl p-1">
                                                    <button
                                                        onClick={() => decrementCart(item.id)}
                                                        className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-white active:scale-90"
                                                    >
                                                        <Minus className="w-3.5 h-3.5" />
                                                    </button>
                                                    <span className="w-6 text-center text-xs font-black tabular-nums">
                                                        {qty}
                                                    </span>
                                                    <button
                                                        onClick={() => addToCart(item)}
                                                        className="w-7 h-7 rounded-lg bg-emerald-500 hover:bg-emerald-400 flex items-center justify-center text-slate-950 active:scale-90"
                                                    >
                                                        <Plus className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            )}

                                            {qty > 0 && (
                                                <button
                                                    onClick={() =>
                                                        setEditingNoteId(isNoteOpen ? null : item.id)
                                                    }
                                                    className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400 hover:text-amber-300 transition-colors"
                                                >
                                                    <MessageSquare className="w-3 h-3" />
                                                    {inCart.note ? 'Edit Catatan' : 'Catatan'}
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {/* Optional Item Note Input */}
                                    {qty > 0 && (isNoteOpen || inCart.note) && (
                                        <div className="mt-2.5 pt-2.5 border-t border-slate-800/80">
                                            <input
                                                type="text"
                                                value={inCart.note}
                                                onChange={(e) => updateNote(item.id, e.target.value)}
                                                placeholder="Catatan dapur/bar (mis: pedas, less ice, tanpa gula)..."
                                                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-amber-200 placeholder-slate-600 focus:outline-none focus:border-amber-500/40"
                                            />
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </main>

            {/* Sticky Bottom Cart Bar */}
            {totalCartItems > 0 && (
                <div className="fixed bottom-0 inset-x-0 z-40 p-4 bg-gradient-to-t from-[#070B14] via-[#070B14]/95 to-transparent">
                    <div className="max-w-lg mx-auto">
                        <button
                            onClick={handleCheckoutQris}
                            disabled={submitting || !merchant?.hasQris}
                            className="w-full py-3.5 px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 shadow-2xl shadow-emerald-950/60 flex items-center justify-between transition-all active:scale-[0.98]"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-slate-950/15 flex items-center justify-center relative">
                                    <ShoppingBag className="w-4 h-4" />
                                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-slate-950 text-emerald-400 text-[10px] font-black flex items-center justify-center">
                                        {totalCartItems}
                                    </span>
                                </div>
                                <div className="text-left">
                                    <p className="text-[10px] font-black uppercase tracking-wider opacity-75">
                                        Total Menu
                                    </p>
                                    <p className="text-base font-black tabular-nums leading-tight">
                                        Rp {cartSubtotal.toLocaleString('id-ID')}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 font-black text-sm">
                                {submitting ? (
                                    <span>Membuat QRIS...</span>
                                ) : (
                                    <>
                                        <QrCode className="w-4 h-4" />
                                        <span>Bayar QRIS</span>
                                    </>
                                )}
                            </div>
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
