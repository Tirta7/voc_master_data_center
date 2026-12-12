'use client';

import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useRouter } from 'next/navigation';
import { useRealtimeData } from '@/context/RealtimeDataContext';
import { Plus, Coffee, Utensils, CreditCard, ArrowRightLeft, Power, CheckCircle2, Timer, ChevronDown, ChevronUp, Clock, Loader2, Trash2, AlertCircle, AlertTriangle, Ban, ChevronRight, Bell, Receipt, Search, QrCode } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAlert } from '@/components/ui/AlertProvider';
import NetworkMonitor from '@/components/NetworkMonitor';
import CafeOrderModal from '@/components/CafeOrderModal';
import TransferToBilliardModal from '@/components/TransferToBilliardModal';
import CancellationRequestModal from '@/components/CancellationRequestModal';
import CafeStartSessionModal from '@/components/CafeStartSessionModal';
import TrialExhaustedModal from '@/components/TrialExhaustedModal';
import { socket } from '@/lib/socket';
import TableOrderDetailsModal from '@/components/TableOrderDetailsModal';
import TableInvoicePreviewModal from '@/components/TableInvoicePreviewModal';
import TableQrModal from '@/components/TableQrModal';
import WaitingListSidebar from '@/components/WaitingListSidebar';
import { useLanguage } from '@/context/LanguageContext';
import AIBattlePlanWidget from '@/components/AIBattlePlanWidget';
import { AIBroadcastOverlay } from '@/components/AIBroadcastOverlay';

// import { API_URL } from '@/utils/urlUtils';

// ─── Cafe Table Card ──────────────────────────────────────────────────────────
const CafeTableCard = React.memo(function CafeTableCard({ table, onOrder, onTransfer, onStart, onCheckout, onClearPaidTable, onCancelItem, onShowQr, selectedItemIds = [], onToggleItem }: any) {
    const { hasPermission } = useAuth();
    const { t } = useLanguage();
    const [isDetailsOpen, setIsDetailsOpen] = useState(false);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const isOccupied = table.status === 'occupied';
    const isOffline = !!table.isOffline;
    const isBooked = !!table.isBooked;
    const { grandTotal, currentCustomer, activeTransaction } = table;
    let member = (activeTransaction as any)?.member;
    if (!activeTransaction?.memberId) {
        member = null;
    }
    const isMember = !!member;
    const tierName = member?.tier?.name?.toUpperCase() || 'MEMBER';

    const tierColors: Record<string, string> = {
        'PLATINUM': 'from-slate-900 via-indigo-950 to-slate-900 border-indigo-400/50 shadow-indigo-500/20',
        'GOLD': 'from-amber-900 via-yellow-900 to-amber-900 border-amber-400/50 shadow-amber-500/20',
        'SILVER': 'from-slate-400 via-slate-200 to-slate-400 border-slate-300 shadow-slate-300/20',
    };
    const activeTierStyle = tierColors[tierName] || 'from-indigo-600 via-indigo-500 to-indigo-600 border-indigo-400 shadow-indigo-500/20';

    const allItems = activeTransaction?.orderItems || [];
    const items = allItems.filter((i: any) => i.status?.toUpperCase() !== 'CANCELLED');
    const hasOrders = items.length > 0;
    const orderCount = items.length;

    const kdsItems = items.filter((i: any) => i.station === 'KDS');
    const bdsItems = items.filter((i: any) => i.station === 'BDS');
    const kdsDone = kdsItems.length > 0 && kdsItems.every((i: any) => ['DONE', 'SERVED', 'COMPLETED'].includes(i.status?.toUpperCase()));
    const bdsDone = bdsItems.length > 0 && bdsItems.every((i: any) => ['DONE', 'SERVED', 'COMPLETED'].includes(i.status?.toUpperCase()));
    const allDone = hasOrders && items.every((i: any) => ['DONE', 'SERVED', 'COMPLETED'].includes(i.status?.toUpperCase()));
    const mySelectedItems = selectedItemIds.filter((id: number) => items.some((i: any) => i.id === id));
    const paidAmt = Number(activeTransaction?.paidAmount || 0);
    const remainingBill = Math.max(0, Number(grandTotal || 0) - paidAmt);
    const isQrSelfService = Boolean(
        activeTransaction?.sessionType === 'cafe-self-service' ||
        activeTransaction?.remarks?.includes('[SELF-SERVICE CAFE]') ||
        activeTransaction?.billingDetails?.selfServiceCafe
    );
    const isFullyPaid = isOccupied && Boolean(
        activeTransaction && (activeTransaction.status === 'PAID' || (remainingBill === 0 && paidAmt > 0))
    );

    return (
        <div className={`relative group rounded-2xl transition-all duration-500 overflow-hidden border ${isMember && isOccupied
            ? `bg-gradient-to-br ${activeTierStyle} border-2 shadow-2xl scale-[1.02] z-10`
            : `${isOccupied ? 'bg-white shadow-lg shadow-indigo-100/40 border-indigo-200' : isBooked ? 'bg-amber-100/40 shadow-lg shadow-amber-100/40 border-amber-200' : 'bg-white shadow-sm hover:shadow-md border-slate-200'} h-full flex flex-col`
            } ${isOffline ? 'opacity-70 grayscale' : ''}`}>

            {isMember && isOccupied && (
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:animate-shimmer pointer-events-none" />
            )}

            {/* Header */}
            <div className={`px-4 py-3 flex justify-between items-center border-b border-slate-100 ${isBooked && !isOccupied ? 'bg-amber-50/50' : 'bg-slate-50/50'}`}>
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-2 h-2 rounded-full shrink-0 ${isMember && isOccupied ? 'bg-white animate-ping' : isOccupied ? 'bg-indigo-500 animate-pulse' : isBooked ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`}></div>
                    <span className={`text-sm font-black truncate tracking-tight ${isMember && isOccupied ? 'text-white' : 'text-slate-800'}`}>{table.tableName}</span>
                    {isMember && isOccupied && (
                        <div className="flex items-center gap-1 bg-white/20  text-white px-2 py-0.5 rounded-full text-[8px] font-black border border-white/30 shrink-0 tracking-widest uppercase">
                            {tierName}
                        </div>
                    )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {isOccupied && onShowQr && (
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                onShowQr(table.id, table.tableName);
                            }}
                            title="QR Self-Order Meja Cafe"
                            className={`w-6 h-6 rounded-lg flex items-center justify-center border transition-all active:scale-95 ${
                                isMember
                                    ? 'bg-white/10 hover:bg-white/20 text-white border-white/20'
                                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-600 border-emerald-200'
                            }`}
                        >
                            <QrCode className="w-3.5 h-3.5" />
                        </button>
                    )}
                    <div className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest shrink-0 border ${isMember && isOccupied ? 'bg-white/10 text-white border-white/20' : isOccupied ? 'bg-indigo-50 text-indigo-600 border-indigo-100' : isBooked ? 'bg-amber-50 text-amber-600 border-amber-100' : 'bg-emerald-50 text-emerald-600 border-emerald-100'}`}>
                        {isOccupied ? t('billiard.occupied', { defaultValue: 'TERISI' }) : isBooked ? 'Booked' : t('billiard.available', { defaultValue: 'TERSEDIA' })}
                    </div>
                </div>
            </div>

            {/* Content */}
            <div className="p-4 flex-1">
                {isBooked && !isOccupied && (
                    <div className="h-full flex flex-col items-center justify-center py-6">
                        <div className="w-12 h-12 bg-amber-50 rounded-full flex items-center justify-center mb-3">
                            <Clock className="w-6 h-6 text-amber-500" />
                        </div>
                        <span className="text-[10px] font-black text-amber-600 uppercase tracking-widest text-center">DIBOOKING OLEH:</span>
                        <p className="text-sm font-black text-slate-800 uppercase text-center mt-1">{table.bookedByName}</p>
                    </div>
                )}

                {!isOccupied && !isBooked && (
                    <div className="h-full flex flex-col items-center justify-center py-6">
                        <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mb-3">
                            <Coffee className="w-6 h-6 text-slate-200" />
                        </div>
                        <span className="text-[10px] font-black text-slate-300 uppercase tracking-widest">Ready for Guest</span>
                    </div>
                )}

                {isOccupied && (
                    <>
                        <div className={`flex items-center gap-2 md:gap-3 mb-3 p-2 md:p-2.5 rounded-xl border ${isMember ? 'bg-white/10 border-white/20' : 'bg-indigo-50/30 border-indigo-100/50'}`}>
                            <div className={`w-8 h-8 md:w-10 md:h-10 rounded-lg md:rounded-xl flex items-center justify-center font-black text-xs md:text-sm shadow-md uppercase shrink-0 ${isMember ? 'bg-white text-indigo-600 shadow-indigo-500/20' : 'bg-indigo-600 text-white shadow-indigo-100'}`}>
                                {(currentCustomer || 'G').charAt(0)}
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 mb-0.5">
                                    <p className={`text-[8px] md:text-[10px] font-black uppercase tracking-widest leading-none ${isMember ? 'text-indigo-100' : 'text-indigo-400'}`}>Customer</p>
                                    {isQrSelfService && (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 text-[7px] font-black uppercase tracking-wider leading-none">
                                            QR Mandiri
                                        </span>
                                    )}
                                </div>
                                <p className={`text-xs md:text-sm font-black truncate leading-none uppercase ${isMember ? 'text-white' : 'text-slate-800'}`}>{currentCustomer || 'UMUM'}</p>
                                {isMember && <p className="text-[7px] md:text-[8px] font-black text-indigo-200 uppercase tracking-[0.2em] leading-none mt-1">PREMIUM {tierName}</p>}
                            </div>
                        </div>

                        <div className="flex flex-col gap-2 mb-2">
                            <div className="flex items-center justify-between bg-slate-50 border border-slate-100 rounded-xl p-2.5 md:p-3">
                                <div>
                                    <p className="text-[8px] md:text-[9px] font-bold text-slate-400 uppercase flex items-center gap-1 mb-1">
                                        <CreditCard className="w-3 h-3" /> Tagihan
                                    </p>
                                    {isFullyPaid ? (
                                        <p className="text-sm md:text-base font-black text-emerald-600 tracking-tight leading-none flex items-center gap-1">
                                            <CheckCircle2 className="w-4 h-4 shrink-0" /> LUNAS
                                        </p>
                                    ) : (
                                        <p className="text-sm md:text-lg font-black text-indigo-900 tabular-nums tracking-tight leading-none">
                                            Rp {remainingBill.toLocaleString()}
                                        </p>
                                    )}
                                </div>
                                {hasOrders && (
                                    <div className="text-right flex flex-col items-end">
                                        <p className="text-[8px] md:text-[9px] font-bold text-indigo-400 uppercase mb-0.5">Orders</p>
                                        <div className="bg-indigo-100 text-indigo-700 font-black text-xs md:text-sm px-2 py-0.5 rounded-md min-w-[24px] text-center">
                                            {orderCount}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {hasOrders && (
                            <div className="mt-1 flex flex-col gap-1">
                                <button
                                    onClick={() => setIsDetailsOpen(true)}
                                    className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100 hover:bg-slate-100 transition-colors group/order"
                                >
                                    <div className="flex items-center gap-1.5 md:gap-2 min-w-0">
                                        <Utensils className="w-3 h-3 md:w-3.5 md:h-3.5 text-amber-500 shrink-0" />
                                        <span className="text-[9px] md:text-[10px] font-bold text-slate-600 truncate hidden sm:inline">PREPARATION</span>
                                        <span className="text-[9px] font-bold text-slate-600 truncate sm:hidden">STATUS</span>
                                        {allDone ? (
                                            <span className="text-[8px] font-black text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-100 flex items-center gap-1 uppercase ml-1 shrink-0">
                                                <CheckCircle2 className="w-2.5 h-2.5" /> <span className="hidden sm:inline">READY</span>
                                            </span>
                                        ) : (
                                            <div className="flex gap-1 ml-1 overflow-hidden">
                                                {kdsItems.length > 0 && (
                                                    <span className={`text-[7px] font-black px-1.5 py-0.5 rounded border flex items-center gap-1 uppercase shrink-0 ${kdsDone ? 'text-emerald-600 bg-emerald-50 border-emerald-100' : 'text-amber-600 bg-amber-50 border-amber-100'}`}>
                                                        {kdsDone ? <CheckCircle2 className="w-2 h-2" /> : <Timer className="w-2 h-2 animate-pulse" />} KDS
                                                    </span>
                                                )}
                                                {bdsItems.length > 0 && (
                                                    <span className={`text-[7px] font-black px-1.5 py-0.5 rounded border flex items-center gap-1 uppercase shrink-0 ${bdsDone ? 'text-emerald-600 bg-emerald-50 border-emerald-100' : 'text-amber-600 bg-amber-50 border-amber-100'}`}>
                                                        {bdsDone ? <CheckCircle2 className="w-2 h-2" /> : <Timer className="w-2 h-2 animate-pulse" />} BDS
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover/order:text-amber-500 group-hover/order:translate-x-0.5 transition-all shrink-0" />
                                </button>
                            </div>
                        )}
                    </>
                )}
            </div>

            <TableOrderDetailsModal
                isOpen={isDetailsOpen && hasOrders}
                onClose={() => setIsDetailsOpen(false)}
                tableName={table.tableName}
                orderItems={items}
                selectedItemIds={selectedItemIds}
                onToggleItem={onToggleItem}
                onCancelItem={onCancelItem}
                hasCancelPermission={hasPermission('CAFE_CANCEL_ITEM')}
            />

            {/* Actions */}
            <div className="p-2 pt-0 gap-1.5 mt-auto">
                {!isOccupied ? (
                    <div className="flex items-center gap-1.5">
                        {hasPermission('CAFE_START') && (
                            <button
                                onClick={() => onStart(table.id, isBooked ? table.bookedByName : '')}
                                className={`flex-1 py-2.5 rounded-xl font-bold text-xs shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2 ${isBooked ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-100' : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-200'}`}
                            >
                                <Plus className="w-4 h-4 shrink-0" />
                                <span className="truncate">{isBooked ? 'CHECK-IN' : t('cafe.newOrder').toUpperCase()}</span>
                            </button>
                        )}
                        {onShowQr && (
                            <button
                                onClick={() => onShowQr(table.id, table.tableName)}
                                title="QR Self-Order Meja Cafe"
                                className="w-10 h-10 shrink-0 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-600 border border-emerald-200 flex items-center justify-center transition-all active:scale-95"
                            >
                                <QrCode className="w-4 h-4" />
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="flex flex-col gap-1.5">
                        <div className="flex gap-1.5">
                            {isFullyPaid && onClearPaidTable ? (
                                <button
                                    onClick={() => onClearPaidTable(table.id, table.tableName)}
                                    className="flex-1 py-2.5 rounded-xl font-bold text-[10px] md:text-xs shadow-md active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 md:gap-2 bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-100"
                                >
                                    <CheckCircle2 className="w-3.5 h-3.5 md:w-4 md:h-4 shrink-0" />
                                    <span className="truncate">KOSONGKAN MEJA</span>
                                </button>
                            ) : hasPermission('CAFE_PAY') && (
                                <button
                                    onClick={() => onCheckout(table.id, mySelectedItems)}
                                    className={`flex-1 py-2.5 rounded-xl font-bold text-[10px] md:text-xs shadow-md active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 md:gap-2 ${mySelectedItems.length > 0
                                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-100'
                                        : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-100'
                                        }`}
                                >
                                    <CreditCard className="w-3.5 h-3.5 md:w-4 md:h-4 shrink-0" />
                                    <span className="truncate">
                                    {mySelectedItems.length > 0 ? `CHECKOUT (${mySelectedItems.length})` : 'CHECKOUT'}
                                    </span>
                                </button>
                            )}
                            <button
                                onClick={() => setIsPreviewOpen(true)}
                                className={`${hasPermission('CAFE_PAY') ? 'w-[38px] md:w-auto md:px-4' : 'flex-1 py-2.5'} shrink-0 bg-sky-50 hover:bg-sky-100 text-sky-600 border border-sky-100 rounded-xl flex items-center justify-center transition-all active:scale-95`}
                                title="Lihat Nota Sementara"
                            >
                                <Receipt className="w-4 h-4 shrink-0" />
                                <span className={`${hasPermission('CAFE_PAY') ? 'hidden md:inline ml-1.5' : 'ml-1.5'} font-bold text-[10px] md:text-xs tracking-wider`}>
                                    {hasPermission('CAFE_PAY') ? 'NOTA' : 'NOTA SEMENTARA'}
                                </span>
                            </button>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                            {hasPermission('CAFE_ORDER') && (
                                <button
                                    onClick={() => onOrder(table.id)}
                                    className="bg-amber-50 hover:bg-amber-100 text-amber-600 border border-amber-100 rounded-xl py-2 flex items-center justify-center transition-all active:scale-95 text-[10px] font-bold gap-1.5"
                                    title="Order Baru"
                                >
                                    <Utensils className="w-4 h-4 shrink-0" /> <span className="hidden sm:inline truncate">ORDER</span>
                                </button>
                            )}
                            {hasPermission('CAFE_TRANSFER') && (
                                <button
                                    onClick={() => onTransfer(table.id)}
                                    className="bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl py-2 flex items-center justify-center transition-all active:scale-95 text-[10px] font-bold gap-1.5"
                                    title="Pindah Meja"
                                >
                                    <ArrowRightLeft className="w-4 h-4 shrink-0" /> <span className="hidden sm:inline truncate">PINDAH</span>
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {isOffline && (
                <div className="absolute inset-0 bg-white/80 backdrop-blur-[1px] z-50 flex flex-col items-center justify-center">
                    <Power className="w-8 h-8 text-rose-500 mb-1 animate-pulse" />
                    <span className="font-black text-rose-600 text-[10px] uppercase tracking-widest">OFFLINE</span>
                </div>
            )}

            <TableInvoicePreviewModal
                isOpen={isPreviewOpen}
                onClose={() => setIsPreviewOpen(false)}
                tableId={table.id}
                tableName={table.tableName}
                initialData={table.activeTransaction}
                type="cafe"
            />
        </div>
    );
});

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function CafeDashboardPage() {
    const router = useRouter();
    const { showAlert, showConfirm } = useAlert();
    const { user, activeShift, hasPermission } = useAuth();
    const { t } = useLanguage();

    // ── Global real-time data (no local fetch needed) ─────────────────────────
    const {
        cafeTables,
        waitingList,
        loadingCafe,
        refetchCafe,
        billiardTables,
        settings,
    } = useRealtimeData();

    const tables = cafeTables;
    const loading = loadingCafe;
    const entries = waitingList.filter((e: any) => e.type === 'CAFE');

    const [alertType, setAlertType] = useState<'NONE' | 'RED' | 'YELLOW'>('NONE');
    const [newestCustomerName, setNewestCustomerName] = useState<string | null>(null);
    const [lastSeenId, setLastSeenId] = useState<number>(0);
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [qrModalTable, setQrModalTable] = useState<{ id: number; name: string } | null>(null);

    useEffect(() => {
        const pendingUnhandled = entries.filter((e: any) =>
            e.status === 'PENDING' && !e.handledById && !e.targetTableId
        );
        const pendingAssigned = entries.filter((e: any) =>
            e.status === 'PENDING' && (!!e.targetTableId || !!e.assignedTableId)
        );

        if (pendingUnhandled.length > 0) {
            const maxId = Math.max(...pendingUnhandled.map(e => e.id));
            if (maxId > lastSeenId) {
                setAlertType('RED');
                setNewestCustomerName(pendingUnhandled[pendingUnhandled.length - 1].customerName);
            } else {
                setAlertType(pendingAssigned.length > 0 ? 'YELLOW' : 'NONE');
            }
        } else if (pendingAssigned.length > 0) {
            setAlertType('YELLOW');
            setNewestCustomerName(null);
        } else {
            setAlertType('NONE');
            setNewestCustomerName(null);
        }
    }, [entries, lastSeenId]);

    // ── Modal / UI states ─────────────────────────────────────────────────────
    const [selectedItemIds, setSelectedItemIds] = useState<number[]>([]);
    const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
    const [orderTableId, setOrderTableId] = useState<number | null>(null);
    const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
    const [transferSourceId, setTransferSourceId] = useState<number | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [cancellationModalOpen, setCancellationModalOpen] = useState(false);
    const [cancellationItem, setCancellationItem] = useState<{ id: number; name: string; isProcessing: boolean } | null>(null);
    const [isStartModalOpen, setIsStartModalOpen] = useState(false);
    const [startTableId, setStartTableId] = useState<number | null>(null);
    const [initialCustomerName, setInitialCustomerName] = useState('');
    const [isWaitingListOpen, setIsWaitingListOpen] = useState(false);
    const [showTrialExhaustedModal, setShowTrialExhaustedModal] = useState(false);
    const [trialModalBilling, setTrialModalBilling] = useState<any>(null);
    const [licenseState, setLicenseState] = useState<any>(null);

    // ── Sync status lisensi & kuota trial real-time untuk intercept sebelum buka meja cafe ──
    useEffect(() => {
        const fetchLicense = async () => {
            try {
                const res = await axios.get('/license/status');
                setLicenseState(res.data);
                if (res.data?.billing) {
                    setTrialModalBilling(res.data.billing);
                }
            } catch (err) {
                console.error('Failed to fetch license status in cafe:', err);
            }
        };
        fetchLicense();

        const onLicenseUpdated = (data: any) => {
            if (data) {
                setLicenseState((prev: any) => ({ ...(prev || {}), ...data }));
                if (data.billing) setTrialModalBilling(data.billing);
            }
        };
        socket.on('license_updated', onLicenseUpdated);

        const onWebhookPayment = (data: any) => {
            if (data) {
                showAlert(
                    'Pembayaran Diterima',
                    `Pembayaran Rp ${Number(data.amount || 0).toLocaleString('id-ID')} diterima via ${data.source_name || 'EDC/QRIS'} (${data.tableName || 'Meja'})!`,
                    { variant: 'success' }
                );
                refetchCafe();
            }
        };
        socket.on('payment_webhook_received', onWebhookPayment);

        const handleOpenTrialModal = () => setShowTrialExhaustedModal(true);
        window.addEventListener('open_trial_modal', handleOpenTrialModal);

        return () => {
            socket.off('license_updated', onLicenseUpdated);
            socket.off('payment_webhook_received', onWebhookPayment);
            window.removeEventListener('open_trial_modal', handleOpenTrialModal);
        };
    }, [showAlert, refetchCafe]);

    // ── Filtered tables from context ──────────────────────────────────────────
    const isRestrictedRole = React.useMemo(() => {
        const role = user?.role?.toUpperCase() || '';
        // Roles that can see EVERYTHING:
        const unrestricted = ['ADMIN', 'OWNER', 'SUPERADMIN', 'MANAGER', 'ADMINISTRATOR'];
        // If it literally matches one of those, it's not restricted
        if (unrestricted.includes(role)) return false;
        return true;
    }, [user]);
    const waiterAssignments = React.useMemo(() => {
        if (!isRestrictedRole) return [];
        // CRITICAL: Only use shift assignments if this shift BELONGS to the current user.
        // Users with non-waiter roles may get a fallback shift from another user.
        const shiftBelongsToUser = activeShift?.userId === user?.id;
        if (shiftBelongsToUser && activeShift?.assignedTableIds && activeShift.assignedTableIds.length > 0) {
            return activeShift.assignedTableIds;
        }
        return user?.assignedTableIds || [];
    }, [isRestrictedRole, activeShift, user]);

    const sortedCafeTables = React.useMemo(() => {
        return [...tables].sort((a, b) => 
            a.tableName.localeCompare(b.tableName, undefined, { numeric: true, sensitivity: 'base' })
        );
    }, [tables]);

    const filteredTables = sortedCafeTables.filter((table: any) => {
        if (isRestrictedRole) {
            if (waiterAssignments.length > 0) {
                if (!waiterAssignments.some((t: any) => t.type === 'CAFE' && t.id === table.id)) return false;
            } else return false;
        }

        if (searchQuery.trim() !== '') {
            const query = searchQuery.toLowerCase();
            const customerName = (table.currentCustomer || table.activeTransaction?.customerName || '').toLowerCase();
            const tableName = (table.tableName || '').toLowerCase();
            if (!customerName.includes(query) && !tableName.includes(query)) {
                return false;
            }
        }

        return true;
    });

    const filteredBilliardTables = React.useMemo(() => {
        return [...billiardTables].sort((a, b) => 
            a.tableName.localeCompare(b.tableName, undefined, { numeric: true, sensitivity: 'base' })
        ).filter((table: any) => {
            if (isRestrictedRole && waiterAssignments.length > 0) {
                return waiterAssignments.some((t: any) => t.type === 'BILLIARD' && t.id === table.id);
            }
            return true;
        });
    }, [billiardTables, isRestrictedRole, waiterAssignments]);

  // ── Scroll Restoration Logic ─────────────────────────────────────────────
  useEffect(() => {
    const handleScroll = () => {
      sessionStorage.setItem('cafe_dashboard_scroll', window.scrollY.toString());
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const savedScrollPos = sessionStorage.getItem('cafe_dashboard_scroll');
    if (savedScrollPos && !loading && filteredTables.length > 0) {
      // Small timeout to ensure DOM has settled after loading transitions
      const timer = setTimeout(() => {
        window.scrollTo({
          top: parseInt(savedScrollPos),
          behavior: 'instant'
        });
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [loading, filteredTables.length]);

    // ── Action handlers ───────────────────────────────────────────────────────
    const handleStart = (id: number, customerName: string = '') => {
        // 🛡️ Cek kuota sesi sewa & status lisensi
        const isQuotaExhausted = Boolean(
            licenseState?.trial &&
            licenseState.trial.enabled &&
            licenseState.trial.remaining <= 0
        );
        const isLicenseExpired = Boolean(
            licenseState?.status === 'EXPIRED' ||
            licenseState?.status === 'BLOCKED' ||
            licenseState?.status === 'NOT_REGISTERED' ||
            (licenseState?.daysLeft !== undefined && licenseState.daysLeft <= 0 && licenseState?.status !== 'ACTIVE')
        );
        const isTrialExhausted = isQuotaExhausted || isLicenseExpired;

        if (isTrialExhausted) {
            if (licenseState?.billing) {
                setTrialModalBilling(licenseState.billing);
            }
            setShowTrialExhaustedModal(true);
            return;
        }

        setStartTableId(id);
        setInitialCustomerName(customerName);
        setIsStartModalOpen(true);
    };

    const confirmStart = async (customerName: string, memberId?: number) => {
        if (!startTableId) return;
        try {
            await axios.post(`/cafe-table/${startTableId}/open`, { customerName, memberId });
            const table = tables.find((t: any) => t.id === startTableId);
            if (table && table.isBooked && table.bookedByWaitingId) {
                await axios.patch(`/waiting-list/${table.bookedByWaitingId}/check-in`);
            }
            setIsStartModalOpen(false);
            refetchCafe();
        } catch (error: any) {
            console.error('Failed to open cafe table:', error);
            // Tutup modal secara langsung agar tidak stuck/menggantung di layar
            setIsStartModalOpen(false);
            if (error.response?.data?.trialExhausted || (error.response?.status === 403 && !error.response?.data?.locked)) {
                setTrialModalBilling(error.response?.data?.billing || null);
                setShowTrialExhaustedModal(true);
                return;
            }
            if (error.response?.status === 403 && error.response?.data?.locked) {
                window.location.href = '/activate';
                return;
            }
            showAlert('Gagal Membuka Meja', error.response?.data?.message || 'Gagal membuka meja cafe.', { variant: 'error' });
        }
    };

    const handleCheckout = async (id: number, selectedIds: number[] = []) => {
        const table = tables.find((t: any) => t.id === id);
        
        // Auto-checkout flow for Members (only for full checkout, not split bill)
        if (selectedIds.length === 0 && table?.activeTransaction?.memberId) {
            const isConfirmed = await showConfirm(
                'Auto Checkout Member', 
                `Meja ini menggunakan Membership. Ingin potong saldo member secara otomatis?`, 
                { confirmLabel: 'Ya, Potong Saldo', cancelLabel: 'Bayar Manual' }
            );
            if (isConfirmed) {
                try {
                    setIsSubmitting(true);
                    const transactionId = table.currentTransactionId || table.activeTransaction?.id;
                    const amountToPay = Math.max(0, Number(table.grandTotal || 0) - Number(table.activeTransaction?.paidAmount || 0));
                    
                    await axios.post(`/transactions/${transactionId}/pay`, {
                        amount: amountToPay,
                        method: 'MEMBERSHIP',
                        userId: user?.id,
                        idempotencyKey: `auto_member_pay_cafe_${transactionId}_${Date.now()}`
                    });
                    
                    showAlert('Berhasil', 'Saldo member berhasil dipotong dan meja diselesaikan.', { variant: 'success' });
                    refetchCafe();
                    return; // Auto checkout succeeded, stop here
                } catch (error: any) {
                    showAlert('Gagal', error.response?.data?.message || 'Saldo tidak cukup atau sistem sibuk.', { variant: 'error' });
                    // If failed, proceed to Terminal billing page below
                } finally {
                    setIsSubmitting(false);
                }
            }
        }

        let url = `/billing?tableId=${id}&type=cafe`;
        if (table?.activeTransaction?.id) url += `&transactionId=${table.activeTransaction.id}`;
        if (selectedIds.length > 0) url += `&selectedItems=${selectedIds.join(',')}`;
        router.push(url);
    };

    const handleTransfer = (id: number) => {
        setTransferSourceId(id);
        setIsTransferModalOpen(true);
    };

    const confirmTransfer = async (targetBilliardId: number) => {
        if (!transferSourceId || isSubmitting) return;
        setIsSubmitting(true);
        try {
            await axios.post(`/cafe-table/${transferSourceId}/transfer-to-billiard`, { billiardTableId: targetBilliardId });
            showAlert('Berhasil', 'Order cafe berhasil dipindah ke meja billiard!', { variant: 'success' });
            setIsTransferModalOpen(false);
            refetchCafe();
        } catch (error: any) {
            showAlert('Gagal', error.response?.data?.message || 'Pastikan meja billiard tujuan sudah memiliki sesi aktif.', { variant: 'error' });
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleCancelItem = async (item: any, status: string) => {
        const s = status.toUpperCase();
        const isProcessing = ['QUEUED', 'PROCESSING', 'COOKING', 'CANCEL_REJECTED', 'DONE', 'SERVED', 'COMPLETED'].includes(s);
        setCancellationItem({ id: item.id, name: item.menuItem?.name || item.name || 'Menu', isProcessing });
        setCancellationModalOpen(true);
    };

    const handleConfirmCancellation = async (data: { reason: string; waiterName: string; managerPin?: string }) => {
        if (!cancellationItem || isSubmitting) return;
        setIsSubmitting(true);
        try {
            await axios.patch(`/cafe/order/item/${cancellationItem.id}/cancel`, {
                reason: data.reason, user: data.waiterName, managerPin: data.managerPin
            });
            showAlert('Berhasil', cancellationItem.isProcessing ? 'Permintaan pembatalan dikirim ke dapur.' : 'Pesanan berhasil dibatalkan.', { variant: 'success' });
            setCancellationModalOpen(false);
            refetchCafe();
        } catch (error: any) {
            console.error('Cancel request failed:', error);
            showAlert('Gagal', error.response?.data?.message || 'Gagal mengirim permintaan pembatalan.', { variant: 'error' });
        } finally {
            setIsSubmitting(false);
        }
    };

    // ── Render ─────────────────────────────────────────────────────────────────
    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 flex items-center justify-center">
                <div className="flex flex-col items-center gap-4">
                    <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-slate-500 font-bold">Memuat Dashboard Cafe...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen" style={{background: 'linear-gradient(180deg, #F1F5FE 0%, #F8FAFC 100%)'}}>
            <AIBroadcastOverlay />

            {/* DESKTOP NAV */}
            <nav className="hidden md:block relative z-30 bg-transparent">
                <div className="bg-gradient-to-r from-indigo-800/95 to-indigo-700/95  border-b border-white/10 px-8 py-4">
                    <div className="max-w-[1600px] mx-auto flex justify-between items-center">
                        <div className="flex items-center gap-4">
                            <div className="w-10 h-10 bg-white/15 rounded-2xl flex items-center justify-center text-white font-black shadow-lg border border-white/20">
                                {(settings?.businessName || 'C').charAt(0)}
                            </div>
                            <div>
                                <h1 className="text-lg font-extrabold text-white tracking-tight uppercase">{settings?.businessName || 'SPOTON'} CAFE</h1>
                                <p className="text-[10px] text-indigo-200/80 font-bold uppercase tracking-widest">Cafe Table Management</p>
                            </div>
                        </div>
                        <div className="flex gap-6 items-center">
                            <NetworkMonitor />
                        </div>
                    </div>
                </div>
            </nav>

            {/* VIBRANT HEADER BANNER */}
            <div className="bg-gradient-to-br from-indigo-800 via-indigo-600 to-violet-700 pt-[env(safe-area-inset-top)] px-4 md:px-8 pb-6 md:pb-8 relative overflow-hidden shadow-2xl rounded-b-[2.5rem] md:rounded-b-[3rem]">
                <div className="absolute top-0 right-0 w-96 h-96 bg-violet-500/20 rounded-full blur-3xl translate-x-1/3 -translate-y-1/3 pointer-events-none"></div>
                <div className="absolute bottom-0 left-1/4 w-80 h-80 bg-indigo-900/30 rounded-full blur-3xl pointer-events-none"></div>
                <div className="absolute top-1/2 left-0 w-64 h-64 bg-blue-400/10 rounded-full blur-2xl -translate-x-1/2 pointer-events-none"></div>

                <div className="max-w-[1600px] mx-auto relative z-10 pt-4 md:pt-6">
                    {/* MOBILE ONLY: Top bar */}
                    <div className="flex md:hidden items-center justify-between gap-3 mb-5">
                        <div className="flex-1 bg-white/10  border border-white/20 rounded-2xl px-4 py-2.5 flex items-center gap-3 shadow-inner">
                            <div className="w-6 h-6 bg-white/20 rounded-full flex items-center justify-center shrink-0">
                                <span className="text-[10px] font-black text-white">{(settings?.businessName || 'C').charAt(0)}</span>
                            </div>
                            <h1 className="text-sm font-extrabold text-white tracking-tight uppercase truncate">{settings?.businessName || 'Cafe'}</h1>
                        </div>
                    </div>

                    {/* AI Battle Plan */}
                    <AIBattlePlanWidget />

                    {/* CAFE STATION CARD - inside banner */}
                    <div className="bg-white/10  border border-white/20 rounded-2xl p-3.5 md:px-5 md:py-3.5 mt-3 mb-4 flex flex-wrap md:flex-nowrap items-center gap-3 shadow-[0_4px_24px_rgba(0,0,0,0.15)]">
                        {/* Left: Summary Info */}
                        <div className="flex items-center gap-3 min-w-0 order-1 mr-auto">
                            <div className="w-10 h-10 md:w-11 md:h-11 bg-white/20 border border-white/30 rounded-2xl flex items-center justify-center shrink-0">
                                <span className="text-sm md:text-base font-black text-white">{filteredTables.length}</span>
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-sm md:text-base font-extrabold text-white tracking-tight truncate">{t('cafe.title', { defaultValue: 'Meja Cafe' })}</h2>
                                <p className="text-[9px] md:text-[10px] font-bold text-white/60 uppercase tracking-widest">{t('common.total')} Meja</p>
                            </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex items-center gap-1.5 md:gap-2 shrink-0 order-2 md:order-3">
                            {(hasPermission('WAITING_LIST_VIEW') || hasPermission('WAITING_LIST_MANAGE')) && (
                                <button
                                    onClick={() => {
                                        setIsWaitingListOpen(true);
                                        const currentMaxId = entries.length > 0 ? Math.max(...entries.map(e => e.id)) : 0;
                                        setLastSeenId(currentMaxId);
                                        setNewestCustomerName(null);
                                    }}
                                    className={`relative flex items-center gap-1.5 md:gap-2 py-2 px-3 md:py-2.5 md:px-4 rounded-xl md:rounded-2xl transition-all font-black ${
                                        alertType === 'RED'
                                            ? 'bg-rose-500 text-white shadow-lg shadow-rose-900/30'
                                            : alertType === 'YELLOW'
                                            ? 'bg-amber-500 text-white shadow-lg shadow-amber-900/30'
                                            : 'bg-white text-indigo-700 shadow-lg shadow-indigo-900/20 hover:bg-indigo-50'
                                    }`}
                                >
                                    {alertType === 'RED' ? (
                                        <Bell className="w-4 h-4 animate-bounce fill-current shrink-0" />
                                    ) : alertType === 'YELLOW' ? (
                                        <Bell className="w-4 h-4 animate-pulse fill-current shrink-0" />
                                    ) : (
                                        <Coffee className="w-4 h-4 shrink-0" />
                                    )}
                                    <span className="text-[10px] font-black uppercase tracking-wider">
                                        {alertType === 'RED' && newestCustomerName ? newestCustomerName : alertType === 'YELLOW' ? 'Booking' : 'Antrean'}
                                    </span>
                                    <span className="text-[11px] font-black px-1.5 py-0.5 rounded-lg bg-black/10">
                                        {entries.filter((e: any) => e.status === 'PENDING').length}
                                    </span>
                                </button>
                            )}
                        </div>

                        {/* Search Input */}
                        <div className="relative group w-full md:w-auto order-3 md:order-2 md:ml-auto mt-1 md:mt-0">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                <Search className="h-4 w-4 text-white/50 group-focus-within:text-white transition-colors" />
                            </div>
                            <input
                                type="text"
                                placeholder="Cari Customer/Meja..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="w-full md:w-56 bg-black/20 hover:bg-black/30 focus:bg-black/40 text-white placeholder-white/50 text-[16px] md:text-sm rounded-xl pl-9 pr-4 py-2 md:py-2.5 outline-none border border-white/10 focus:border-white/30 focus:ring-1 focus:ring-white/30 transition-all font-medium"
                            />
                        </div>
                    </div>

                </div>
            </div>

            <main className="max-w-[1600px] mx-auto px-4 md:px-8 pt-5 md:pt-6 pb-[calc(24px+env(safe-area-inset-bottom))]">

                {/* Waiter Restricted View Banner */}
                {isRestrictedRole && (
                    waiterAssignments.length === 0 ? (
                        <div className="mb-6 flex items-start gap-4 bg-red-50 border-2 border-red-300 text-red-800 rounded-2xl px-5 py-4 shadow-sm animate-pulse">
                            <span className="text-2xl mt-0.5">🚨</span>
                            <div>
                                <p className="font-black text-sm uppercase tracking-wide">Tidak Ada Meja Cafe yang Ditugaskan!</p>
                                <p className="text-xs font-medium mt-1 text-red-600">
                                    Akun <strong>{user?.name}</strong> ({user?.role}) belum memiliki penugasan meja cafe.
                                    Hubungi <strong>Admin / Manajer</strong> untuk mengatur penugasan meja melalui menu <em>Waiter Assignment</em>.
                                </p>
                            </div>
                        </div>
                    ) : (
                        <div className="mb-6 flex items-start gap-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl px-5 py-4 shadow-sm">
                            <span className="text-xl mt-0.5">⚠️</span>
                            <div className="flex-1">
                                <p className="font-black text-sm uppercase tracking-wide">Tampilan Meja Cafe Terbatas</p>
                                <p className="text-xs font-medium mt-1 text-amber-700">
                                    Kamu hanya melihat <strong>{waiterAssignments.filter((t: any) => t.type === 'CAFE').length} meja cafe</strong> yang ditugaskan ke akunmu.
                                </p>
                            </div>
                            <span className="text-[10px] font-black bg-amber-200 text-amber-800 px-2 py-1 rounded-lg uppercase tracking-widest whitespace-nowrap">
                                {user?.role}
                            </span>
                        </div>
                    )
                )}

                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-6">
                    {filteredTables.map((t: any) => (
                        hasPermission('CAFE_CARD_VIEW') ? (
                            <div
                                key={t.id}
                                style={{ contentVisibility: 'auto', containIntrinsicSize: '220px 260px' }}
                            >
                                <CafeTableCard
                                    table={t}
                                    onStart={handleStart}
                                    onCheckout={handleCheckout}
                                    onClearPaidTable={async (id: number, name: string) => {
                                        const ok = await showConfirm(
                                            'Kosongkan Meja',
                                            `Tamu di ${name} sudah selesai dan semua pesanan telah LUNAS? Meja akan kembali ke status TERSEDIA.`,
                                        );
                                        if (!ok) return;
                                        try {
                                            await axios.post(`/cafe-table/${id}/close`);
                                            refetchCafe();
                                        } catch (err: any) {
                                            showAlert('Gagal', err?.response?.data?.message || 'Gagal mengosongkan meja.', { variant: 'error' });
                                        }
                                    }}
                                    onCancelItem={handleCancelItem}
                                    onOrder={(id: number) => {
                                        setOrderTableId(id);
                                        setIsOrderModalOpen(true);
                                    }}
                                    onTransfer={handleTransfer}
                                    onShowQr={(id: number, name: string) => setQrModalTable({ id, name })}
                                    selectedItemIds={selectedItemIds}
                                    onToggleItem={(itemId: number) => {
                                        setSelectedItemIds(prev =>
                                            prev.includes(itemId)
                                                ? prev.filter(id => id !== itemId)
                                                : [...prev, itemId]
                                        );
                                    }}
                                />
                            </div>
                        ) : null
                    ))}
                </div>
            </main>

            <CafeOrderModal
                isOpen={isOrderModalOpen}
                onClose={() => setIsOrderModalOpen(false)}
                tableId={orderTableId || 0}
                tableName={tables.find((t: any) => t.id === orderTableId)?.tableName}
                cafeTransactionId={tables.find((t: any) => t.id === orderTableId)?.currentTransactionId}
                onSuccess={refetchCafe}
            />

            <TransferToBilliardModal
                isOpen={isTransferModalOpen}
                onClose={() => setIsTransferModalOpen(false)}
                onTransfer={confirmTransfer}
                billiardTables={filteredBilliardTables}
                cafeTable={tables.find((t: any) => t.id === transferSourceId)}
                isLoading={isSubmitting}
            />

            {cancellationItem && (
                <CancellationRequestModal
                    isOpen={cancellationModalOpen}
                    onClose={() => setCancellationModalOpen(false)}
                    onSubmit={handleConfirmCancellation}
                    itemName={cancellationItem.name}
                    isProcessing={cancellationItem.isProcessing}
                    isLoading={isSubmitting}
                />
            )}

            <CafeStartSessionModal
                isOpen={isStartModalOpen}
                onClose={() => setIsStartModalOpen(false)}
                onStart={confirmStart}
                tableName={tables.find((t: any) => t.id === startTableId)?.tableName || ''}
                initialCustomerName={initialCustomerName}
            />

            <WaitingListSidebar
                isOpen={isWaitingListOpen}
                onClose={() => setIsWaitingListOpen(false)}
                tables={tables}
                type="CAFE"
            />

            <TableQrModal
                isOpen={!!qrModalTable}
                onClose={() => setQrModalTable(null)}
                tableId={qrModalTable?.id || null}
                tableName={qrModalTable?.name || ''}
                stationType="cafe"
            />

            {/* Popup Kuota Trial Habis (Pilihan Paket, QRIS & Form Klaim Voucher) */}
            <TrialExhaustedModal
                isOpen={showTrialExhaustedModal}
                onClose={() => setShowTrialExhaustedModal(false)}
                billingData={trialModalBilling}
                machineId={licenseState?.machineId}
                onVoucherClaimed={async () => {
                    try {
                        const res = await axios.get('/license/status?force=true');
                        setLicenseState(res.data);
                        if (res.data?.billing) setTrialModalBilling(res.data.billing);
                    } catch {}
                    refetchCafe();
                }}
            />
        </div>
    );
}
