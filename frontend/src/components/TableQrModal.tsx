'use client';

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { QrCode, Printer, ExternalLink, Copy, Check, X, Sparkles, Zap, RefreshCw } from 'lucide-react';

interface TableQrModalProps {
    tableId: number | null;
    tableName: string;
    isOpen: boolean;
    onClose: () => void;
    stationType?: 'billiard' | 'cafe';
}

export default function TableQrModal({
    tableId,
    tableName,
    isOpen,
    onClose,
    stationType = 'billiard',
}: TableQrModalProps) {
    const isCafe = stationType === 'cafe';
    const qrEndpoint = isCafe
        ? `/cafe-table/self-service/table/${tableId}/qr`
        : `/billiard/self-service/table/${tableId}/qr`;
    const regenerateEndpoint = isCafe
        ? `/cafe-table/${tableId}/regenerate-token`
        : `/billiard/tables/${tableId}/regenerate-token`;
    const [mounted, setMounted] = useState(false);
    const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
    const [url, setUrl] = useState<string>('');
    const [loading, setLoading] = useState(false);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    useEffect(() => {
        if (!isOpen || !tableId) return;

        const fetchQr = async () => {
            try {
                setLoading(true);
                const originParam = encodeURIComponent(window.location.origin);
                const res = await axios.get(`${qrEndpoint}?baseUrl=${originParam}`);
                setQrDataUrl(res.data.qrCodeDataUrl);
                setUrl(res.data.url);
            } catch (err) {
                console.error('Fetch table QR error:', err);
            } finally {
                setLoading(false);
            }
        };

        fetchQr();
    }, [isOpen, tableId, qrEndpoint]);

    if (!isOpen || !tableId || !mounted) return null;

    const handleCopy = () => {
        if (!url) return;
        navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handleRegenerate = async () => {
        if (!confirm(`Apakah Anda yakin ingin mengacak ulang QR ${tableName}?\n\nQR lama yang tertempel di meja akan mati seketika dan Anda harus mencetak stiker QR yang baru.`)) return;
        try {
            setLoading(true);
            await axios.post(regenerateEndpoint);
            const originParam = encodeURIComponent(window.location.origin);
            const res = await axios.get(`${qrEndpoint}?baseUrl=${originParam}`);
            setQrDataUrl(res.data.qrCodeDataUrl);
            setUrl(res.data.url);
            alert(`QR Meja ${tableName} berhasil diacak ulang!`);
        } catch (err: any) {
            alert(err?.response?.data?.message || 'Gagal mengacak ulang QR meja.');
        } finally {
            setLoading(false);
        }
    };

    const handlePrint = () => {
        const printWindow = window.open('', '_blank');
        if (!printWindow) return;

        printWindow.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>QR Meja - ${tableName}</title>
                <style>
                    body {
                        font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                        display: flex;
                        flex-direction: column;
                        align-items: center;
                        justify-content: center;
                        min-height: 100vh;
                        margin: 0;
                        background: #ffffff;
                        color: #0f172a;
                    }
                    .sticker-card {
                        width: 320px;
                        border: 3px solid #0f172a;
                        border-radius: 24px;
                        padding: 24px;
                        text-align: center;
                        box-shadow: 0 10px 25px rgba(0,0,0,0.1);
                    }
                    .brand {
                        font-size: 14px;
                        font-weight: 900;
                        letter-spacing: 2px;
                        text-transform: uppercase;
                        color: #059669;
                        margin-bottom: 4px;
                    }
                    .table-name {
                        font-size: 32px;
                        font-weight: 900;
                        margin: 0 0 16px 0;
                        text-transform: uppercase;
                        letter-spacing: -0.5px;
                    }
                    .qr-image {
                        width: 240px;
                        height: 240px;
                        margin: 0 auto;
                        display: block;
                        border-radius: 12px;
                    }
                    .instruction {
                        margin-top: 16px;
                        font-size: 13px;
                        font-weight: 800;
                        text-transform: uppercase;
                        letter-spacing: 1px;
                        color: #0f172a;
                    }
                    .sub-instruction {
                        margin-top: 4px;
                        font-size: 11px;
                        color: #64748b;
                        font-weight: 600;
                    }
                    @media print {
                        body { min-height: auto; }
                        .no-print { display: none; }
                    }
                </style>
            </head>
            <body>
                <div class="sticker-card">
                    <div class="brand">${isCafe ? '☕ VOC BILLIARD CAFE' : '⚡ VOC BILLIARD'}</div>
                    <h1 class="table-name">${tableName}</h1>
                    <img src="${qrDataUrl}" class="qr-image" />
                    <div class="instruction">${isCafe ? 'SCAN UNTUK PESAN MENU' : 'SCAN UNTUK NYALAKAN MEJA'}</div>
                    <div class="sub-instruction">${isCafe ? 'Buka kamera HP untuk lihat menu, pesan F&B & bayar langsung via QRIS' : 'Buka kamera HP / Scan QRIS untuk memilih paket & mulai bermain'}</div>
                </div>
                <script>
                    window.onload = function() {
                        window.print();
                        setTimeout(function() { window.close(); }, 500);
                    };
                </script>
            </body>
            </html>
        `);
        printWindow.document.close();
    };

    return createPortal(
        <div 
            onClick={onClose}
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200"
        >
            <div 
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl text-white space-y-5 animate-in zoom-in-95 duration-200"
            >
                
                {/* Header */}
                <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                            <QrCode className="w-4 h-4" />
                        </div>
                        <div>
                            <h3 className="text-sm font-black text-white uppercase tracking-tight">
                                {isCafe ? `QR Meja Cafe: ${tableName}` : `QR Meja: ${tableName}`}
                            </h3>
                            <p className="text-[10px] text-slate-400">
                                {isCafe ? 'Scan untuk Self-Order F&B Cafe' : 'Scan untuk Self-Service Customer'}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-all"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Content */}
                <div className="text-center space-y-4">
                    {loading ? (
                        <div className="py-16 flex flex-col items-center justify-center">
                            <div className="w-10 h-10 rounded-full border-3 border-emerald-500/20 border-t-emerald-500 animate-spin"></div>
                            <span className="text-xs text-slate-400 mt-3 font-bold">Membuat QR Meja...</span>
                        </div>
                    ) : qrDataUrl ? (
                        <>
                            <div className="bg-white p-4 rounded-3xl inline-block shadow-xl border-4 border-slate-800">
                                <img
                                    src={qrDataUrl}
                                    alt={`QR ${tableName}`}
                                    className="w-56 h-56 rounded-xl mx-auto"
                                />
                                <div className="text-[9px] font-black text-slate-900 uppercase tracking-widest mt-2">
                                    {tableName} • {isCafe ? 'VOC CAFE' : 'VOC BILLIARD'}
                                </div>
                            </div>

                            <div className="bg-slate-950 p-3 rounded-2xl border border-slate-800 text-left space-y-1">
                                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Link Publik Meja</span>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-mono text-emerald-400 truncate">{url}</span>
                                    <button
                                        onClick={handleCopy}
                                        className="p-1 text-slate-400 hover:text-white transition-all shrink-0"
                                        title="Salin Link"
                                    >
                                        {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                                    </button>
                                </div>
                            </div>
                        </>
                    ) : null}
                </div>

                {/* Actions */}
                <div className="space-y-2 pt-2">
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            onClick={handlePrint}
                            disabled={loading || !qrDataUrl}
                            className="py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-95 disabled:opacity-50"
                        >
                            <Printer className="w-4 h-4" />
                            Cetak Stiker
                        </button>
                        <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 border border-slate-700 active:scale-95"
                        >
                            <ExternalLink className="w-4 h-4" />
                            Buka Halaman
                        </a>
                    </div>

                    <button
                        type="button"
                        onClick={handleRegenerate}
                        disabled={loading}
                        className="w-full py-2 bg-slate-950 hover:bg-rose-950/40 border border-slate-800 hover:border-rose-500/40 text-slate-400 hover:text-rose-400 rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all"
                        title="Gunakan ini jika QR meja dicurigai bocor atau pernah difoto dari luar"
                    >
                        <RefreshCw className="w-3 h-3" />
                        <span>Acak Ulang Kode QR (Jika Bocor)</span>
                    </button>
                </div>

            </div>
        </div>,
        document.body
    );
}
