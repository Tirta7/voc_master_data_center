'use client';

import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { X, Receipt, Download, RefreshCw, CheckCircle2, Clock, Utensils, Timer, AlertCircle } from 'lucide-react';

interface OrderLine {
    id: number;
    name: string;
    quantity: number;
    price: number;
    subtotal: number;
    note: string | null;
    status: string;
}

interface OrderPayment {
    id: number;
    method: string;
    amount: number;
    paidAt: string;
}

interface RentalLine {
    name: string;
    amount: number;
    duration?: number;
    isExtension?: boolean;
}

interface MyOrder {
    transactionId: number;
    invoiceNumber: string;
    customerName: string;
    status: string;
    createdAt: string;
    rental: { name: string; amount: number } | null;
    rentals?: RentalLine[];
    items: OrderLine[];
    cafeTotal: number;
    discountAmount: number;
    vatAmount: number;
    serviceChargeAmount: number;
    roundingAmount: number;
    grandTotal: number;
    paidAmount: number;
    payments: OrderPayment[];
}

interface MyOrdersResponse {
    table: { id: number; tableName: string };
    merchant: { name: string; address: string };
    orders: MyOrder[];
    summary: { grandTotal: number; paidAmount: number };
}

const rp = (n: number) => `Rp ${Math.round(Number(n || 0)).toLocaleString('id-ID')}`;
const fmtDateTime = (d: string | Date) =>
    new Date(d).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const KITCHEN_STATUS: Record<string, { label: string; cls: string }> = {
    QUEUED: { label: 'Antri', cls: 'bg-slate-700/60 text-slate-300' },
    PROCESSING: { label: 'Dimasak', cls: 'bg-amber-500/20 text-amber-300' },
    DONE: { label: 'Siap', cls: 'bg-emerald-500/20 text-emerald-300' },
    CANCEL_REJECTED: { label: 'Diproses', cls: 'bg-amber-500/20 text-amber-300' },
};

/**
 * Menggambar invoice (bukti pembayaran) ke canvas lalu mengunduhnya sebagai PNG.
 * Tanpa library tambahan, dan hasil PNG mudah disimpan ke galeri HP.
 */
function downloadInvoicePng(data: MyOrdersResponse, orders: MyOrder[], fileLabel: string) {
    const W = 640;
    const PAD = 36;
    type Row =
        | { kind: 'title'; text: string }
        | { kind: 'center'; text: string; size?: number; color?: string; bold?: boolean }
        | { kind: 'pair'; left: string; right: string; bold?: boolean; color?: string; size?: number }
        | { kind: 'sub'; text: string }
        | { kind: 'divider'; dashed?: boolean }
        | { kind: 'space'; h: number };

    const rows: Row[] = [];
    rows.push({ kind: 'title', text: data.merchant.name || 'VOC Billiard' });
    if (data.merchant.address) rows.push({ kind: 'center', text: data.merchant.address, size: 15, color: '#64748b' });
    rows.push({ kind: 'space', h: 6 });
    rows.push({ kind: 'center', text: 'BUKTI PEMBAYARAN', size: 18, bold: true, color: '#0f172a' });
    rows.push({ kind: 'divider' });
    rows.push({ kind: 'pair', left: 'Meja', right: data.table.tableName });
    rows.push({ kind: 'pair', left: 'Pelanggan', right: orders[0]?.customerName || 'Tamu' });
    rows.push({ kind: 'pair', left: 'Dicetak', right: fmtDateTime(new Date()) });

    let grand = 0;
    let paid = 0;
    orders.forEach((o) => {
        grand += o.grandTotal;
        paid += o.paidAmount;
        rows.push({ kind: 'divider', dashed: true });
        rows.push({ kind: 'pair', left: o.invoiceNumber, right: fmtDateTime(o.createdAt), bold: true, size: 15 });
        if (o.rentals && o.rentals.length > 0) {
            o.rentals.forEach((r) => {
                rows.push({
                    kind: 'pair',
                    left: `${r.name}${r.isExtension ? ' [EXTEND]' : ''}`,
                    right: rp(r.amount),
                });
            });
        } else if (o.rental) {
            rows.push({ kind: 'pair', left: o.rental.name, right: rp(o.rental.amount) });
        }
        o.items.forEach((it) => {
            rows.push({ kind: 'pair', left: `${it.quantity}x ${it.name}`, right: rp(it.subtotal) });
            if (it.note) rows.push({ kind: 'sub', text: `Catatan: ${it.note}` });
        });
        if (o.discountAmount > 0) rows.push({ kind: 'pair', left: 'Diskon', right: `-${rp(o.discountAmount)}`, color: '#059669' });
        if (o.serviceChargeAmount > 0) rows.push({ kind: 'pair', left: 'Service', right: rp(o.serviceChargeAmount) });
        if (o.vatAmount > 0) rows.push({ kind: 'pair', left: 'Pajak', right: rp(o.vatAmount) });
        if (o.roundingAmount) rows.push({ kind: 'pair', left: 'Pembulatan', right: rp(o.roundingAmount) });
        rows.push({ kind: 'pair', left: 'Total', right: rp(o.grandTotal), bold: true });
        o.payments.forEach((p) => {
            rows.push({ kind: 'sub', text: `Dibayar ${rp(p.amount)} via ${p.method} • ${fmtDateTime(p.paidAt)}` });
        });
    });

    const remaining = Math.max(0, grand - paid);
    rows.push({ kind: 'divider' });
    rows.push({ kind: 'pair', left: 'TOTAL TAGIHAN', right: rp(grand), bold: true, size: 18 });
    rows.push({ kind: 'pair', left: 'SUDAH DIBAYAR', right: rp(paid), bold: true, color: '#059669', size: 18 });
    if (remaining > 1) {
        rows.push({ kind: 'pair', left: 'SISA TAGIHAN', right: rp(remaining), bold: true, color: '#dc2626', size: 18 });
    }
    rows.push({ kind: 'space', h: 10 });
    rows.push({
        kind: 'center',
        text: remaining > 1 ? 'BELUM LUNAS' : 'LUNAS',
        size: 26,
        bold: true,
        color: remaining > 1 ? '#dc2626' : '#059669',
    });
    rows.push({ kind: 'space', h: 8 });
    rows.push({ kind: 'center', text: 'Terima kasih atas kunjungan Anda!', size: 14, color: '#64748b' });

    const heightOf = (r: Row) => {
        switch (r.kind) {
            case 'title': return 44;
            case 'center': return (r.size || 16) + 12;
            case 'pair': return (r.size || 16) + 14;
            case 'sub': return 22;
            case 'divider': return 22;
            case 'space': return r.h;
        }
    };
    const H = PAD * 2 + rows.reduce((s, r) => s + heightOf(r), 0);

    const scale = 2; // tajam di layar retina
    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    const font = (size: number, bold?: boolean) =>
        `${bold ? '700' : '400'} ${size}px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;

    const fitText = (text: string, maxW: number) => {
        if (ctx.measureText(text).width <= maxW) return text;
        let t = text;
        while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
        return t + '…';
    };

    let y = PAD;
    rows.forEach((r) => {
        const h = heightOf(r);
        if (r.kind === 'title') {
            ctx.font = font(26, true);
            ctx.fillStyle = '#0f172a';
            ctx.textAlign = 'center';
            ctx.fillText(fitText(r.text, W - PAD * 2), W / 2, y + 4);
        } else if (r.kind === 'center') {
            ctx.font = font(r.size || 16, r.bold);
            ctx.fillStyle = r.color || '#334155';
            ctx.textAlign = 'center';
            ctx.fillText(fitText(r.text, W - PAD * 2), W / 2, y + 4);
        } else if (r.kind === 'pair') {
            const size = r.size || 16;
            ctx.font = font(size, r.bold);
            ctx.fillStyle = r.color || '#0f172a';
            ctx.textAlign = 'right';
            ctx.fillText(r.right, W - PAD, y + 5);
            const rightW = ctx.measureText(r.right).width;
            ctx.textAlign = 'left';
            ctx.fillStyle = r.color || '#334155';
            ctx.fillText(fitText(r.left, W - PAD * 2 - rightW - 16), PAD, y + 5);
        } else if (r.kind === 'sub') {
            ctx.font = font(13);
            ctx.fillStyle = '#64748b';
            ctx.textAlign = 'left';
            ctx.fillText(fitText(r.text, W - PAD * 2 - 16), PAD + 16, y + 3);
        } else if (r.kind === 'divider') {
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 1;
            ctx.setLineDash(r.dashed ? [6, 5] : []);
            ctx.beginPath();
            ctx.moveTo(PAD, y + h / 2);
            ctx.lineTo(W - PAD, y + h / 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        y += h;
    });

    const link = document.createElement('a');
    link.download = `Invoice-${fileLabel}.png`;
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

export default function MyOrdersModal({ tableKey, onClose }: { tableKey: string; onClose: () => void }) {
    const [data, setData] = useState<MyOrdersResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const secret = typeof window !== 'undefined' ? localStorage.getItem(`voc_sess_${tableKey}`) || '' : '';
            const res = await axios.get(`/billiard/self-service/table/${tableKey}/my-orders`, {
                params: { sessionSecret: secret, _t: Date.now() },
            });
            setData(res.data);
        } catch (err: any) {
            setError(err?.response?.data?.message || 'Gagal memuat riwayat pesanan.');
        } finally {
            setLoading(false);
        }
    }, [tableKey]);

    useEffect(() => {
        load();
    }, [load]);

    const remaining = data ? Math.max(0, data.summary.grandTotal - data.summary.paidAmount) : 0;

    return (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="w-full max-w-md max-h-[92vh] bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col animate-in slide-in-from-bottom duration-300">
                {/* Header */}
                <div className="flex items-center justify-between p-4 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center">
                            <Receipt className="w-4 h-4 text-sky-400" />
                        </div>
                        <div>
                            <h3 className="text-sm font-black text-white">Pesanan Saya</h3>
                            <p className="text-[10px] text-slate-400">{data?.table.tableName || 'Meja'} • Sesi berjalan</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <button onClick={load} className="p-2 rounded-lg bg-slate-800 text-slate-400 hover:text-white" title="Segarkan">
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        </button>
                        <button onClick={onClose} className="p-2 rounded-lg bg-slate-800 text-slate-400 hover:text-white" title="Tutup">
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {loading && !data && (
                        <div className="py-12 flex justify-center">
                            <div className="w-8 h-8 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
                        </div>
                    )}

                    {error && (
                        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{error}</span>
                        </div>
                    )}

                    {data && data.orders.length === 0 && (
                        <p className="text-center text-xs text-slate-400 py-10">Belum ada pesanan pada sesi ini.</p>
                    )}

                    {data?.orders.map((o) => {
                        const isPaid = o.status === 'PAID' || o.paidAmount >= o.grandTotal - 1;
                        return (
                            <div key={o.transactionId} className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <p className="font-mono text-[11px] text-white font-bold">{o.invoiceNumber}</p>
                                        <p className="text-[10px] text-slate-500">{fmtDateTime(o.createdAt)}</p>
                                    </div>
                                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border flex items-center gap-1 ${
                                        isPaid
                                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                                            : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                                    }`}>
                                        {isPaid ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                                        {isPaid ? 'Lunas' : 'Belum Lunas'}
                                    </span>
                                </div>

                                <div className="space-y-1.5 text-xs">
                                    {o.rentals && o.rentals.length > 0 ? (
                                        o.rentals.map((r, idx) => (
                                            <div key={idx} className="flex justify-between gap-2 text-slate-300">
                                                <span className="flex items-center gap-1.5 min-w-0">
                                                    <Timer className={`w-3.5 h-3.5 shrink-0 ${r.isExtension ? 'text-sky-400' : 'text-emerald-400'}`} />
                                                    <span className="font-semibold text-slate-200 truncate">{r.name}</span>
                                                    {r.isExtension && (
                                                        <span className="px-1.5 py-0.2 rounded text-[8px] font-black uppercase bg-sky-500/20 text-sky-300 border border-sky-500/30 shrink-0">
                                                            Extend
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="font-bold text-white shrink-0">{rp(r.amount)}</span>
                                            </div>
                                        ))
                                    ) : o.rental ? (
                                        <div className="flex justify-between gap-2 text-slate-300">
                                            <span className="flex items-center gap-1.5"><Timer className="w-3.5 h-3.5 text-emerald-400" />{o.rental.name}</span>
                                            <span className="font-bold text-white">{rp(o.rental.amount)}</span>
                                        </div>
                                    ) : null}
                                    {o.items.map((it) => (
                                        <div key={it.id} className="flex justify-between gap-2 text-slate-300">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <Utensils className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                                    <span className="truncate">{it.quantity}x {it.name}</span>
                                                    {KITCHEN_STATUS[it.status] && (
                                                        <span className={`px-1.5 py-px rounded text-[8px] font-black uppercase ${KITCHEN_STATUS[it.status].cls}`}>
                                                            {KITCHEN_STATUS[it.status].label}
                                                        </span>
                                                    )}
                                                </div>
                                                {it.note && <p className="text-[10px] text-slate-500 pl-5">“{it.note}”</p>}
                                            </div>
                                            <span className="font-bold text-white shrink-0">{rp(it.subtotal)}</span>
                                        </div>
                                    ))}
                                </div>

                                <div className="pt-2 border-t border-slate-800 space-y-1 text-xs">
                                    {o.serviceChargeAmount > 0 && (
                                        <div className="flex justify-between text-[11px] text-slate-400">
                                            <span>Service Charge</span>
                                            <span>{rp(o.serviceChargeAmount)}</span>
                                        </div>
                                    )}
                                    {o.vatAmount > 0 && (
                                        <div className="flex justify-between text-[11px] text-slate-400">
                                            <span>PPN</span>
                                            <span>{rp(o.vatAmount)}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between font-black text-white">
                                        <span>Total</span>
                                        <span>{rp(o.grandTotal)}</span>
                                    </div>
                                    {o.payments.map((p) => (
                                        <div key={p.id} className="flex justify-between text-[10px] text-emerald-300/80">
                                            <span>Dibayar via {p.method}</span>
                                            <span>{rp(p.amount)}</span>
                                        </div>
                                    ))}
                                </div>

                                <button
                                    onClick={() => downloadInvoicePng(data, [o], o.invoiceNumber)}
                                    className="w-full py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-sky-500/40 text-sky-400 text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5"
                                >
                                    <Download className="w-3.5 h-3.5" /> Unduh Invoice Ini
                                </button>
                            </div>
                        );
                    })}
                </div>

                {/* Footer summary */}
                {data && data.orders.length > 0 && (
                    <div className="p-4 border-t border-slate-800 space-y-2.5">
                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
                                <p className="text-[9px] text-slate-500 uppercase font-bold tracking-wider">Total Tagihan</p>
                                <p className="font-black text-white">{rp(data.summary.grandTotal)}</p>
                            </div>
                            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5">
                                <p className="text-[9px] text-slate-500 uppercase font-bold tracking-wider">
                                    {remaining > 1 ? 'Sisa Tagihan' : 'Sudah Dibayar'}
                                </p>
                                <p className={`font-black ${remaining > 1 ? 'text-amber-400' : 'text-emerald-400'}`}>
                                    {rp(remaining > 1 ? remaining : data.summary.paidAmount)}
                                </p>
                            </div>
                        </div>
                        <button
                            onClick={() => downloadInvoicePng(data, data.orders, `${data.table.tableName.replace(/\s+/g, '')}-${Date.now()}`)}
                            className="w-full py-3.5 bg-gradient-to-r from-sky-500 to-emerald-500 hover:from-sky-400 hover:to-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg flex items-center justify-center gap-2"
                        >
                            <Download className="w-4 h-4" /> Unduh Semua Invoice (Bukti Bayar)
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
