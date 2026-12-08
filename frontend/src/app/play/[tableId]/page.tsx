'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams } from 'next/navigation';
import axios from 'axios';
import { socket } from '@/lib/socket';
import { 
    Clock, 
    Sparkles, 
    CheckCircle2, 
    AlertCircle, 
    RefreshCw, 
    QrCode, 
    Copy, 
    Check, 
    Zap, 
    ShieldCheck, 
    Timer, 
    ChevronRight,
    User,
    ArrowLeft,
    Utensils,
    Coffee,
    ShoppingBag,
    Plus,
    Minus,
    MessageSquare,
    ChevronDown,
    Flame,
    KeyRound,
    Lock,
    Receipt,
    AlertTriangle,
    ShieldAlert,
    PhoneCall,
    X,
    CreditCard,
    Store,
    Wallet
} from 'lucide-react';
import MyOrdersModal from '@/components/self-service/MyOrdersModal';
import SlideToCashierConfirm from '@/components/self-service/SlideToCashierConfirm';

interface PackageOption {
    id: number;
    name: string;
    type: string;
    durationMinutes: number;
    regularPrice: number;
    qrisPrice: number | null;
    displayPrice: number;
    hasQrisDiscount: boolean;
}

interface TableInfo {
    id: number;
    publicToken?: string;
    tableName: string;
    status: string;
    isAvailable: boolean;
    isAuthorizedPlayer?: boolean;
    requiresPin?: boolean;
    sessionSecret?: string;
    category: string;
    floorNumber: number;
    stationType?: string;
    sessionType?: 'prepaid' | 'open' | null;
    startTime?: string | null;
    endTime?: string | null;
    remainingMinutes?: number | null;
    remainingSeconds?: number;
    elapsedSeconds?: number;
    customerName?: string;
    packageName?: string;
    activeTransactionId?: number | null;
    unpaidAmount?: number;
    hasUnpaidBill?: boolean;
    isSessionEnded?: boolean;
    grandTotal?: number;
    paidAmount?: number;
    billSummary?: {
        transactionId?: number;
        invoiceNumber?: string;
        billiardTotal?: number;
        cafeTotal?: number;
        rentalAmount: number;
        fnbAmount: number;
        grandTotal: number;
        paidAmount: number;
        unpaidAmount: number;
        vatAmount?: number;
        serviceChargeAmount?: number;
        roundingAmount?: number;
    } | null;
    customerAtCashier?: boolean;
}

interface MerchantInfo {
    name: string;
    address: string;
    hasQris: boolean;
    ppnPercentage?: number;
    serviceChargePercentage?: number;
    roundingKelipatan?: number;
}

interface OrderCharges {
    subtotal: number;
    discount: number;
    serviceChargePercentage: number;
    serviceCharge: number;
    ppnPercentage: number;
    vat: number;
    rounding: number;
    total: number;
}

interface MenuItemOption {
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

interface CartItem {
    menuItem: MenuItemOption;
    quantity: number;
    note: string;
}

interface OrderResult {
    transactionId?: number;
    invoiceNumber: string;
    tableName: string;
    customerName: string;
    packageName?: string;
    durationMinutes?: number;
    items?: any[];
    itemCount?: number;
    basePrice?: number;
    charges?: OrderCharges;
    uniqueCode?: number;
    amount: number;
    qrisString?: string;
    qrCodeDataUrl?: string;
    orderType: 'BILLIARD' | 'FNB' | 'EXTEND' | 'BILL_PAYMENT';
}

export default function PlayTablePage() {
    const params = useParams();
    const rawTableId = params?.tableId;
    const tableId: string = Array.isArray(rawTableId) ? rawTableId[0] || '' : rawTableId || '';

    const [activeTab, setActiveTab] = useState<'RENTAL' | 'FNB'>('RENTAL');
    const [table, setTable] = useState<TableInfo | null>(null);
    const [packages, setPackages] = useState<PackageOption[]>([]);
    const [merchant, setMerchant] = useState<MerchantInfo | null>(null);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    // Billiard Form State
    const [customerName, setCustomerName] = useState('');
    const [pinCode, setPinCode] = useState('');
    const [selectedPackageId, setSelectedPackageId] = useState<number | null>(null);
    const [customDuration, setCustomDuration] = useState<number>(60);
    const [submitting, setSubmitting] = useState(false);

    // Live Countdown & Extend State
    const [liveTimeLeft, setLiveTimeLeft] = useState<string>('--:--');
    const [progressPct, setProgressPct] = useState<number>(0);
    const [showExtendModal, setShowExtendModal] = useState<boolean>(false);
    const [showMyOrders, setShowMyOrders] = useState<boolean>(false);
    const [extendDuration, setExtendDuration] = useState<number>(60);
    const [extendPackageId, setExtendPackageId] = useState<number | null>(null);

    // F&B Menu & Cart State
    const [menuItems, setMenuItems] = useState<MenuItemOption[]>([]);
    const [categories, setCategories] = useState<{ name: string; count: number }[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<string>('SEMUA');
    const [cart, setCart] = useState<Record<number, CartItem>>({});
    const [showCartDrawer, setShowCartDrawer] = useState(false);

    // Active Order (Payment) State
    const [activeOrder, setActiveOrder] = useState<OrderResult | null>(null);
    const [isPaid, setIsPaid] = useState(false);
    const [copied, setCopied] = useState(false);
    const [isAtCashier, setIsAtCashier] = useState(false);

    // Refs for real-time tracking across closures & timer ticks
    const tableIdRef = useRef<number | null>(null);
    const timerExpiredTriggeredRef = useRef<boolean>(false);
    const activeOrderRef = useRef<OrderResult | null>(null);
    const isPaidRef = useRef<boolean>(false);
    const selectedPackageIdRef = useRef<number | null>(null);

    useEffect(() => {
        activeOrderRef.current = activeOrder;
    }, [activeOrder]);

    useEffect(() => {
        isPaidRef.current = isPaid;
    }, [isPaid]);

    useEffect(() => {
        selectedPackageIdRef.current = selectedPackageId;
    }, [selectedPackageId]);

    useEffect(() => {
        if (table?.id) {
            tableIdRef.current = table.id;
        }
    }, [table?.id]);

    // Claim Session State
    const [claimIdentifier, setClaimIdentifier] = useState('');
    const [claiming, setClaiming] = useState(false);
    const [claimError, setClaimError] = useState<string | null>(null);

    // Reset form inputs only when switching tables
    useEffect(() => {
        setClaimIdentifier('');
        setClaimError(null);
        setCustomerName('');
    }, [tableId]);

    // License / Quota Alert State
    const [systemStatus, setSystemStatus] = useState<{
        canRent: boolean;
        reason?: string | null;
        isQuotaExhausted?: boolean;
        isLicenseExpired?: boolean;
    } | null>(null);
    const [licenseAlertModal, setLicenseAlertModal] = useState<{
        isOpen: boolean;
        title: string;
        message: string;
        isQuota?: boolean;
    } | null>(null);

    const pollingRef = useRef<NodeJS.Timeout | null>(null);

    const fetchTableInfo = useCallback(async (silent = false) => {
        if (!tableId) return;
        try {
            if (!silent) setLoading(true);
            setErrorMsg(null);
            const secretKey = `voc_sess_${tableId}`;
            const storedSecret = typeof window !== 'undefined' ? localStorage.getItem(secretKey) || '' : '';
            const res = await axios.get(`/billiard/self-service/table/${tableId}`, {
                params: { sessionSecret: storedSecret, _t: Date.now() },
            });
            const dataTable = res.data.table;
            setTable(dataTable);
            setIsAtCashier(Boolean(dataTable?.customerAtCashier));
            if (dataTable?.isAvailable || dataTable?.status === 'available') {
                setIsAtCashier(false);
                // 🛡️ Jangan reset activeOrder bila customer sedang melihat QRIS menunggu pembayaran!
                if (!activeOrderRef.current || isPaidRef.current) {
                    setIsPaid(false);
                    setActiveOrder(null);
                    if (typeof window !== 'undefined') {
                        localStorage.removeItem(secretKey);
                        if (dataTable?.id) localStorage.removeItem(`voc_sess_${dataTable.id}`);
                    }
                }
            } else if (dataTable?.isAuthorizedPlayer === false) {
                // Meja sedang dimainkan oleh sesi baru / orang lain, bersihkan status order & token lama
                setIsAtCashier(false);
                if (!activeOrderRef.current || isPaidRef.current) {
                    setIsPaid(false);
                    setActiveOrder(null);
                    if (typeof window !== 'undefined') {
                        localStorage.removeItem(secretKey);
                        if (dataTable?.id) localStorage.removeItem(`voc_sess_${dataTable.id}`);
                    }
                }
            }
            setPackages(res.data.packages || []);
            setMerchant(res.data.merchant);
            if (res.data.systemStatus) {
                setSystemStatus(res.data.systemStatus);
            }

            if (dataTable?.sessionSecret && typeof window !== 'undefined') {
                localStorage.setItem(secretKey, dataTable.sessionSecret);
            }

            if (res.data.packages && res.data.packages.length > 0 && !selectedPackageIdRef.current) {
                setSelectedPackageId(res.data.packages[0].id);
                setExtendPackageId(res.data.packages[0].id);
            }
        } catch (err: any) {
            console.error('Fetch table error:', err);
            if (!silent) {
                if (err?.response?.status === 403) {
                    setErrorMsg(err?.response?.data?.message || 'Akses meja harus melalui scan QR Code resmi yang tertera di meja.');
                } else {
                    setErrorMsg(err?.response?.data?.message || 'Gagal memuat data meja. Silakan coba lagi.');
                }
            }
        } finally {
            if (!silent) setLoading(false);
        }
    }, [tableId]);

    const fetchMenuItems = useCallback(async () => {
        try {
            const res = await axios.get(`/billiard/self-service/menu?_t=${Date.now()}`);
            setMenuItems(res.data.items || []);
            setCategories(res.data.categories || []);
        } catch (err) {
            console.error('Fetch menu items error:', err);
        }
    }, []);

    // ⚡ REALTIME WEBSOCKET SYNC: MEJA, MENU F&B, HARGA, & STATUS PEMBAYARAN
    useEffect(() => {
        fetchTableInfo();
        fetchMenuItems();

        if (!socket.connected) {
            socket.connect();
        }

        const handleTableUpdate = (data: any) => {
            if (!data) return;
            const currentId = tableIdRef.current;
            const isThisTable = 
                (currentId && (data.id === currentId || data.tableId === currentId)) ||
                (data.publicToken && data.publicToken === tableId) ||
                (tableId && !tableId.startsWith('tb_') && (data.id === Number(tableId) || data.tableId === Number(tableId))) ||
                Array.isArray(data) ||
                data._action;

            if (isThisTable) {
                // Instantly synchronize status from WebSocket payload
                if (data && typeof data === 'object' && !Array.isArray(data) && data.status) {
                    const isEnded = data.status === 'waiting_payment';
                    const isAvail = data.status === 'available';
                    if (isAvail) {
                        setIsAtCashier(false);
                        if (!activeOrderRef.current || isPaidRef.current) {
                            setIsPaid(false);
                            setActiveOrder(null);
                            if (typeof window !== 'undefined') {
                                localStorage.removeItem(`voc_sess_${tableId}`);
                                if (currentId) localStorage.removeItem(`voc_sess_${currentId}`);
                            }
                        }
                    } else if (data.status === 'in_use' || data.status === 'warning') {
                        setIsAtCashier(false);
                    }
                    setTable(prev => prev ? {
                        ...prev,
                        status: data.status,
                        isAvailable: isAvail,
                        isSessionEnded: isEnded || prev.isSessionEnded,
                        endTime: isEnded ? new Date().toISOString() : prev.endTime,
                    } : null);
                    if (isEnded) {
                        setLiveTimeLeft('00:00');
                    }
                }
                fetchTableInfo(true);
            }
        };

        const handleMenuUpdate = () => {
            fetchMenuItems();
        };

        const handlePackagesUpdate = () => {
            fetchTableInfo(true);
        };

        const handleOrderPaid = (payload: any) => {
            const targetId = Number(table?.id || (tableId && !tableId.startsWith('tb_') ? tableId : 0));
            const isThisTable = 
                (table && payload?.tableId === table.id) ||
                payload?.publicToken === tableId ||
                (targetId > 0 && payload?.tableId === targetId) ||
                (activeOrderRef.current && payload?.transactionId === activeOrderRef.current.transactionId);

            if (isThisTable) {
                const isBillSettlement = 
                    activeOrderRef.current?.orderType === 'BILL_PAYMENT' ||
                    table?.status === 'waiting_payment' ||
                    table?.isSessionEnded ||
                    Boolean((table?.unpaidAmount || 0) > 0);

                setActiveOrder(prev => {
                    const fallbackType = isBillSettlement 
                        ? 'BILL_PAYMENT' 
                        : (prev?.orderType || payload?.orderType || 'FNB');
                    return {
                        ...(prev || {}),
                        transactionId: payload?.transactionId || prev?.transactionId,
                        invoiceNumber: payload?.invoiceNumber || payload?.order_id || prev?.invoiceNumber || table?.billSummary?.invoiceNumber || '-',
                        tableName: prev?.tableName || table?.tableName || `Meja ${targetId || ''}`,
                        customerName: prev?.customerName || table?.customerName || 'Pelanggan',
                        amount: Number(payload?.gross_amount || payload?.amount || prev?.amount || table?.unpaidAmount || 0),
                        orderType: fallbackType,
                    } as OrderResult;
                });

                setIsPaid(true);
                if (payload?.sessionSecret && typeof window !== 'undefined') {
                    localStorage.setItem(`voc_sess_${tableId}`, payload.sessionSecret);
                    if (table?.id) {
                        localStorage.setItem(`voc_sess_${table.id}`, payload.sessionSecret);
                    }
                }
                fetchTableInfo(true);
            }
        };

        // 1. Realtime Perubahan Meja (Buka Meja, Tutup Meja, Selesai, Ubah Durasi, dll)
        socket.on('tableUpdate', handleTableUpdate);
        socket.on('table_update', handleTableUpdate);
        socket.on('table_updated', handleTableUpdate);
        socket.on('table_status_changed', handleTableUpdate);
        socket.on('table_released', handleTableUpdate);
        socket.on('table_closed', handleTableUpdate);
        socket.on('table_started', handleTableUpdate);
        socket.on('table_stopped', handleTableUpdate);
        socket.on('full_sync', handleTableUpdate);
        socket.on('billiard/tables/update', handleTableUpdate);

        // 2. Realtime Perubahan Menu F&B (Ganti Harga, Tambah Menu, Edit Nama, Hapus Menu)
        socket.on('menu_updated', handleMenuUpdate);
        socket.on('orderItemUpdated', handleMenuUpdate);
        socket.on('fnb_menu_updated', handleMenuUpdate);

        // 3. Realtime Perubahan Tarif / Paket Rental
        socket.on('packages_updated', handlePackagesUpdate);
        socket.on('packages_changed', handlePackagesUpdate);

        // 4. Realtime Konfirmasi Pembayaran QRIS Sukses
        socket.on('self_service_order_paid', handleOrderPaid);
        socket.on('payment_notification_success', handleOrderPaid);
        socket.on('payment_webhook_received', handleOrderPaid);

        // 5. Realtime Kedatangan Kasir Sync
        const handleCashierArrivalSync = (payload: any) => {
            const currentId = tableIdRef.current;
            const isMatch = (currentId && payload?.tableId === currentId) || (payload?.publicToken && payload?.publicToken === tableId);
            if (isMatch) {
                // Hanya aktifkan jika sesuai dengan transaksi aktif saat ini (bukan transaksi lama dari customer sebelumnya)
                if (!payload?.transactionId || !table?.billSummary?.transactionId || payload?.transactionId === table?.billSummary?.transactionId) {
                    setIsAtCashier(true);
                }
            }
        };
        socket.on('customer_at_cashier', handleCashierArrivalSync);

        // Backup background poll setiap 3 detik (fallback realtime instan)
        const bgPoll = setInterval(() => {
            fetchTableInfo(true);
        }, 3000);

        return () => {
            socket.off('tableUpdate', handleTableUpdate);
            socket.off('table_update', handleTableUpdate);
            socket.off('table_updated', handleTableUpdate);
            socket.off('table_status_changed', handleTableUpdate);
            socket.off('table_released', handleTableUpdate);
            socket.off('table_closed', handleTableUpdate);
            socket.off('table_started', handleTableUpdate);
            socket.off('table_stopped', handleTableUpdate);
            socket.off('full_sync', handleTableUpdate);
            socket.off('billiard/tables/update', handleTableUpdate);
            socket.off('menu_updated', handleMenuUpdate);
            socket.off('orderItemUpdated', handleMenuUpdate);
            socket.off('fnb_menu_updated', handleMenuUpdate);
            socket.off('packages_updated', handlePackagesUpdate);
            socket.off('packages_changed', handlePackagesUpdate);
            socket.off('self_service_order_paid', handleOrderPaid);
            socket.off('payment_notification_success', handleOrderPaid);
            socket.off('payment_webhook_received', handleOrderPaid);
            socket.off('customer_at_cashier', handleCashierArrivalSync);
            clearInterval(bgPoll);
        };
    }, [tableId, fetchTableInfo, fetchMenuItems]);

    // Polling status pembayaran ketika order aktif sudah dibuat
    useEffect(() => {
        if (!activeOrder || isPaid) return;

        const checkStatus = async () => {
            try {
                const res = await axios.get(
                    `/billiard/self-service/order/${activeOrder.transactionId}/status?_t=${Date.now()}`
                );
                if (res.data?.isPaid) {
                    setIsPaid(true);
                    if (res.data?.sessionSecret && typeof window !== 'undefined') {
                        localStorage.setItem(`voc_sess_${tableId}`, res.data.sessionSecret);
                    }
                    if (pollingRef.current) clearInterval(pollingRef.current);
                    // Refresh data meja setelah pembayaran berhasil
                    fetchTableInfo();
                }
            } catch (e) {
                // Ignore transient polling errors
            }
        };

        pollingRef.current = setInterval(checkStatus, 2000);

        return () => {
            if (pollingRef.current) clearInterval(pollingRef.current);
        };
    }, [activeOrder, isPaid]);

    // Live countdown timer untuk meja yang sedang aktif berjalan
    useEffect(() => {
        const isSessionFinished = table?.status === 'waiting_payment' || table?.isSessionEnded;
        if (!table || table.isAvailable || isSessionFinished) {
            if (isSessionFinished) {
                setLiveTimeLeft('00:00');
            }
            return;
        }

        const updateTimer = () => {
            if (table?.status === 'waiting_payment' || table?.isSessionEnded) {
                setLiveTimeLeft('00:00');
                return;
            }
            const now = Date.now();
            if (table.sessionType === 'prepaid' && table.endTime) {
                const end = new Date(table.endTime).getTime();
                const start = table.startTime ? new Date(table.startTime).getTime() : now;
                const totalDuration = Math.max(1, end - start);
                const diff = Math.max(0, end - now);

                const hours = Math.floor(diff / 3600000);
                const mins = Math.floor((diff % 3600000) / 60000);
                const secs = Math.floor((diff % 60000) / 1000);
                setLiveTimeLeft(`${hours > 0 ? hours + ':' : ''}${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);

                const elapsed = now - start;
                const pct = Math.min(100, Math.max(0, Math.round((elapsed / totalDuration) * 100)));
                setProgressPct(pct);

                // Otomatis fetch status terbaru saat waktu habis agar Settlement View & Slider langsung muncul
                if (diff <= 0 && !timerExpiredTriggeredRef.current) {
                    timerExpiredTriggeredRef.current = true;
                    fetchTableInfo(true);
                }
            } else if (table.startTime) {
                const start = new Date(table.startTime).getTime();
                const diff = Math.max(0, now - start);
                const hours = Math.floor(diff / 3600000);
                const mins = Math.floor((diff % 3600000) / 60000);
                const secs = Math.floor((diff % 60000) / 1000);
                setLiveTimeLeft(`${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
                setProgressPct(100);
            }
        };

        updateTimer();
        const timerInterval = setInterval(updateTimer, 1000);
        return () => clearInterval(timerInterval);
    }, [table]);

    // Handle Create Extend Order
    const handleCreateExtendOrder = async (pkgId?: number | null, duration?: number) => {
        try {
            setSubmitting(true);
            setErrorMsg(null);
            const secretKey = `voc_sess_${tableId}`;
            const storedSecret = typeof window !== 'undefined' ? localStorage.getItem(secretKey) || '' : '';
            const res = await axios.post(`/billiard/self-service/table/${tableId}/extend-order`, {
                packageId: pkgId || undefined,
                durationMinutes: duration || 60,
                sessionSecret: storedSecret,
            });

            if (res.data?.success) {
                setActiveOrder({
                    ...res.data,
                    orderType: 'EXTEND',
                });
                setIsPaid(false);
                setShowExtendModal(false);
            }
        } catch (err: any) {
            console.error('Create extend order error:', err);
            alert(err?.response?.data?.message || 'Gagal membuat tagihan QRIS perpanjangan waktu.');
        } finally {
            setSubmitting(false);
        }
    };

    // Handle Pay Bill via QRIS directly from customer phone
    const handlePayBillQris = async () => {
        try {
            setSubmitting(true);
            setErrorMsg(null);
            const secretKey = `voc_sess_${tableId}`;
            const storedSecret = typeof window !== 'undefined' ? localStorage.getItem(secretKey) || '' : '';
            const res = await axios.post(`/billiard/self-service/table/${tableId}/pay-bill-order`, {
                sessionSecret: storedSecret,
            });

            if (res.data?.success) {
                setActiveOrder({
                    ...res.data,
                    orderType: 'BILL_PAYMENT',
                    customerName: table?.customerName || 'Pelanggan',
                    tableName: table?.tableName || '',
                    amount: res.data.amount || table?.unpaidAmount || 0,
                    invoiceNumber: res.data.invoiceNumber || table?.billSummary?.invoiceNumber || '-',
                });
                setIsPaid(false);
            }
        } catch (err: any) {
            console.error('Pay bill error:', err);
            alert(err?.response?.data?.message || 'Gagal memproses QRIS pelunasan tagihan. Silakan lakukan pembayaran di kasir.');
        } finally {
            setSubmitting(false);
        }
    };

    // Handle Notify Cashier Arrival (Slide to Confirm)
    const handleNotifyCashierArrival = async () => {
        try {
            const secretKey = `voc_sess_${tableId}`;
            const storedSecret = typeof window !== 'undefined' ? localStorage.getItem(secretKey) || '' : '';
            await axios.post(`/billiard/self-service/table/${tableId}/notify-cashier-arrival`, {
                sessionSecret: storedSecret,
            });
            setIsAtCashier(true);
        } catch (err: any) {
            console.error('Notify cashier arrival error:', err);
            setIsAtCashier(true);
        }
    };

    // Handle Claim / Unlock Active Session
    const handleClaimSession = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!claimIdentifier.trim()) return;
        try {
            setClaiming(true);
            setClaimError(null);
            const res = await axios.post(`/billiard/self-service/table/${tableId}/claim-session`, {
                identifier: claimIdentifier.trim(),
            });
            if (res.data?.sessionSecret && typeof window !== 'undefined') {
                localStorage.setItem(`voc_sess_${tableId}`, res.data.sessionSecret);
                if (res.data.tableId) {
                    localStorage.setItem(`voc_sess_${res.data.tableId}`, res.data.sessionSecret);
                }
            }
            setClaimIdentifier('');
            setClaimError(null);
            await fetchTableInfo();
        } catch (err: any) {
            setClaimError(err?.response?.data?.message || 'Nama pemain atau PIN tidak cocok.');
        } finally {
            setClaiming(false);
        }
    };

    // Handle Create Billiard Order
    const handleCreateBilliardOrder = async (e?: React.FormEvent | React.MouseEvent) => {
        if (e) e.preventDefault();

        // 🛡️ Proteksi internal (Cegah customer bayar QRIS saat meja tidak bisa dinyalakan, tanpa membocorkan info kuota/lisensi)
        if (systemStatus && systemStatus.canRent === false) {
            setLicenseAlertModal({
                isOpen: true,
                title: 'Silakan Hubungi Kasir',
                message: 'Mohon maaf, layanan aktivasi meja mandiri sedang tidak tersedia sementara waktu. Silakan hubungi kasir untuk memulai sesi bermain Anda.',
                isQuota: false,
            });
            return;
        }

        if (table?.requiresPin && !pinCode.trim()) {
            setErrorMsg('Silakan masukkan 4 Digit PIN Meja yang tertera di layar kasir / meja.');
            return;
        }
        if (!customerName.trim()) {
            setErrorMsg('Silakan ketik nama Anda terlebih dahulu.');
            return;
        }
        if (!selectedPackageId) {
            setErrorMsg('Silakan pilih paket rental terlebih dahulu.');
            return;
        }

        try {
            setSubmitting(true);
            setErrorMsg(null);
            const targetId = table?.publicToken || tableId;
            const res = await axios.post(`/billiard/self-service/table/${targetId}/order`, {
                customerName: customerName.trim(),
                packageId: selectedPackageId,
                durationMinutes: customDuration,
                pin: pinCode.trim(),
            });

            if (res.data?.success) {
                if (res.data.sessionSecret && typeof window !== 'undefined') {
                    localStorage.setItem(`voc_sess_${tableId}`, res.data.sessionSecret);
                    if (res.data.tableId) {
                        localStorage.setItem(`voc_sess_${res.data.tableId}`, res.data.sessionSecret);
                    }
                }
                setActiveOrder({
                    ...res.data,
                    orderType: 'BILLIARD',
                });
                setIsPaid(false);
            }
        } catch (err: any) {
            console.error('Create order error:', err);
            const errData = err?.response?.data;
            if (
                err?.response?.status === 403 &&
                (errData?.error === 'TRIAL_EXHAUSTED' ||
                    errData?.error === 'LICENSE_EXPIRED' ||
                    errData?.trialExhausted ||
                    errData?.licenseExpired ||
                    errData?.isQuotaExhausted)
            ) {
                setLicenseAlertModal({
                    isOpen: true,
                    title: 'Silakan Hubungi Kasir',
                    message: 'Mohon maaf, layanan aktivasi meja mandiri sedang tidak tersedia sementara waktu. Silakan hubungi kasir untuk memulai sesi bermain Anda.',
                    isQuota: false,
                });
            } else {
                const message = errData?.message || 'Gagal membuat QRIS pembayaran. Hubungi kasir.';
                setErrorMsg(message);
            }
        } finally {
            setSubmitting(false);
        }
    };

    // Cart Management
    const addToCart = (item: MenuItemOption) => {
        setCart((prev) => {
            const existing = prev[item.id];
            if (existing) {
                return {
                    ...prev,
                    [item.id]: { ...existing, quantity: existing.quantity + 1 },
                };
            }
            return {
                ...prev,
                [item.id]: { menuItem: item, quantity: 1, note: '' },
            };
        });
    };

    const removeFromCart = (itemId: number) => {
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

    const updateCartNote = (itemId: number, note: string) => {
        setCart((prev) => {
            if (!prev[itemId]) return prev;
            return {
                ...prev,
                [itemId]: { ...prev[itemId], note },
            };
        });
    };

    const totalCartCount = Object.values(cart).reduce((sum, i) => sum + i.quantity, 0);
    const totalCartPrice = Object.values(cart).reduce((sum, i) => sum + i.menuItem.price * i.quantity, 0);

    const previewCharges = useCallback((subtotal: number): OrderCharges => {
        const scPct = Number(merchant?.serviceChargePercentage || 0);
        const ppnPct = Number(merchant?.ppnPercentage || 0);
        const kelipatan = Math.max(1, Number(merchant?.roundingKelipatan || 1));
        const sub = Math.max(0, Math.round(Number(subtotal || 0)));
        const sc = Math.round(sub * (scPct / 100));
        const vat = Math.round((sub + sc) * (ppnPct / 100));
        const raw = sub + sc + vat;
        const total = Math.ceil(raw / kelipatan) * kelipatan;
        return {
            subtotal: sub,
            discount: 0,
            serviceChargePercentage: scPct,
            serviceCharge: sc,
            ppnPercentage: ppnPct,
            vat,
            rounding: total - raw,
            total,
        };
    }, [merchant]);

    // Handle Create F&B Order
    const handleCreateFnbOrder = async () => {
        if (totalCartCount === 0) {
            alert('Keranjang pesanan masih kosong.');
            return;
        }

        try {
            setSubmitting(true);
            setErrorMsg(null);

            const itemsPayload = Object.values(cart).map((ci) => ({
                id: ci.menuItem.id,
                quantity: ci.quantity,
                note: ci.note,
            }));

            const secretKey = `voc_sess_${tableId}`;
            const storedSecret = typeof window !== 'undefined' ? localStorage.getItem(secretKey) || '' : '';
            const res = await axios.post(`/billiard/self-service/table/${tableId}/cafe-order`, {
                customerName: customerName.trim() || undefined,
                sessionSecret: storedSecret,
                items: itemsPayload,
            });

            if (res.data?.success) {
                setActiveOrder({
                    ...res.data,
                    orderType: 'FNB',
                });
                setIsPaid(false);
                setShowCartDrawer(false);
                setCart({}); // Reset keranjang
            }
        } catch (err: any) {
            console.error('Create F&B order error:', err);
            alert(err?.response?.data?.message || 'Gagal membuat tagihan QRIS pesanan makanan/minuman.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleCopyAmount = () => {
        if (!activeOrder) return;
        navigator.clipboard.writeText(String(activeOrder.amount));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    if (loading && !table) {
        return (
            <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6">
                <div className="w-16 h-16 rounded-full border-4 border-emerald-500/20 border-t-emerald-500 animate-spin mb-4"></div>
                <h2 className="text-lg font-black tracking-wider uppercase text-slate-300">Menghubungkan ke Meja...</h2>
                <p className="text-xs text-slate-500 mt-1">Harap tunggu sebentar</p>
            </div>
        );
    }

    if (errorMsg && !table) {
        return (
            <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
                <div className="w-16 h-16 bg-rose-500/10 border border-rose-500/30 rounded-3xl flex items-center justify-center text-rose-500 mb-4">
                    <AlertCircle className="w-8 h-8" />
                </div>
                <h2 className="text-xl font-black text-rose-400 mb-2">Meja Tidak Ditemukan</h2>
                <p className="text-sm text-slate-400 max-w-sm mb-6">{errorMsg}</p>
                <button
                    onClick={() => fetchTableInfo()}
                    className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center gap-2"
                >
                    <RefreshCw className="w-4 h-4" /> Coba Lagi
                </button>
            </div>
        );
    }

    const filteredMenuItems = menuItems.filter((i) => {
        if (selectedCategory === 'SEMUA') return true;
        return i.category?.toUpperCase() === selectedCategory.toUpperCase();
    });

    return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-start px-3 py-2.5 sm:p-6 pb-20 selection:bg-emerald-500 selection:text-white">
            <div className="w-full max-w-md space-y-2.5">

                {/* HEADER BRAND */}
                <div className="flex items-center justify-between pb-0.5">
                    <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-emerald-600 to-teal-400 flex items-center justify-center font-black text-white text-xs shadow-md shadow-emerald-500/20 shrink-0">
                            V
                        </div>
                        <div>
                            <h1 className="text-xs font-black tracking-tight text-white leading-tight">{merchant?.name || 'VOC Billiard'}</h1>
                            <p className="text-[8px] text-emerald-400 font-bold uppercase tracking-wider flex items-center gap-1">
                                <Zap className="w-2.5 h-2.5 fill-emerald-400" /> Self-Service Table & Cafe
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={() => fetchTableInfo()}
                        className="p-1.5 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg text-slate-400 hover:text-white transition-all active:scale-95"
                        title="Segarkan data"
                    >
                        <RefreshCw className="w-3 h-3" />
                    </button>
                </div>

                {/* TABLE BANNER CARD */}
                {table && (
                    <div className="relative overflow-hidden bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 rounded-2xl p-3 sm:p-4 border border-slate-800 shadow-xl">
                        <div className="absolute top-0 right-0 w-28 h-28 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none"></div>
                        <div className="flex items-center justify-between relative z-10">
                            <div className="flex items-baseline gap-2">
                                <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">{table.tableName}</h2>
                                <span className="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-400 border border-slate-700/50">
                                    Lt.{table.floorNumber} • {table.category}
                                </span>
                            </div>
                            <div>
                                {table.isAvailable ? (
                                    <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-black tracking-wide uppercase">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                        Tersedia
                                    </span>
                                ) : table.status === 'waiting_payment' || table.isSessionEnded ? (
                                    <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-400 text-[10px] font-black tracking-wide uppercase">
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
                                        Menunggu Pembayaran
                                    </span>
                                ) : (
                                    <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[10px] font-black tracking-wide uppercase">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                        Sedang Dimainkan
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* MODE TAB SELECTOR */}
                        <div className="grid grid-cols-2 gap-1 bg-slate-950/80 p-1 rounded-xl border border-slate-800/80 mt-2.5">
                            <button
                                type="button"
                                onClick={() => setActiveTab('RENTAL')}
                                className={`py-1.5 px-2 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                                    activeTab === 'RENTAL'
                                        ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/30'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                            >
                                <Timer className="w-3.5 h-3.5" />
                                <span>Sewa Meja</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab('FNB')}
                                className={`py-1.5 px-2 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 relative ${
                                    table?.isAvailable
                                        ? activeTab === 'FNB'
                                            ? 'bg-slate-800 text-slate-300 border border-slate-700'
                                            : 'text-slate-500 hover:text-slate-300'
                                        : activeTab === 'FNB'
                                        ? 'bg-amber-600 text-white shadow-sm shadow-amber-600/30'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                            >
                                {table?.isAvailable ? (
                                    <Lock className="w-3.5 h-3.5 text-slate-500" />
                                ) : (
                                    <Utensils className="w-3.5 h-3.5" />
                                )}
                                <span>Pesan F&B</span>
                                {!table?.isAvailable && totalCartCount > 0 && (
                                    <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center absolute -top-1 -right-1 shadow-sm">
                                        {totalCartCount}
                                    </span>
                                )}
                            </button>
                        </div>
                    </div>
                )}

                {/* SUKSES: PEMBAYARAN BERHASIL */}
                {isPaid && (
                    <div className="bg-gradient-to-b from-emerald-950/60 to-slate-900 border-2 border-emerald-500/50 rounded-3xl p-6 text-center space-y-5 animate-in zoom-in-95 duration-500 shadow-2xl shadow-emerald-500/10">
                        <div className="w-20 h-20 bg-emerald-500 text-slate-950 rounded-full flex items-center justify-center mx-auto shadow-xl shadow-emerald-500/40 animate-bounce">
                            <CheckCircle2 className="w-12 h-12 stroke-[2.5]" />
                        </div>
                        <div>
                            <span className="px-3 py-1 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-full text-[10px] font-black uppercase tracking-widest">
                                Pembayaran Diterima
                            </span>
                            <h3 className="text-2xl font-black text-white mt-2">
                                {activeOrder?.orderType === 'BILLIARD' 
                                    ? 'Lampu Meja Telah Menyala!' 
                                    : activeOrder?.orderType === 'EXTEND'
                                    ? 'Waktu Bermain Berhasil Ditambahkan!'
                                    : (activeOrder?.orderType === 'BILL_PAYMENT' || table?.status === 'waiting_payment' || table?.isSessionEnded || table?.isAvailable)
                                    ? 'Tagihan Meja Berhasil Dilunasi!'
                                    : 'Pesanan Diteruskan ke Dapur & Bar!'}
                            </h3>
                            <p className="text-xs text-emerald-200/80 mt-1.5 leading-relaxed">
                                {activeOrder?.orderType === 'BILLIARD' ? (
                                    <>Selamat bermain, <span className="font-black text-white">{activeOrder?.customerName || table?.customerName}</span>! Sesi {activeOrder?.packageName || table?.packageName} Anda ({activeOrder?.durationMinutes || table?.remainingMinutes} menit) telah dimulai secara otomatis.</>
                                ) : activeOrder?.orderType === 'EXTEND' ? (
                                    <>Hore, <span className="font-black text-white">{activeOrder?.customerName || table?.customerName}</span>! Sesi bermain Meja {activeOrder?.tableName || table?.tableName} Anda telah diperpanjang sebanyak <span className="font-black text-emerald-400">+{activeOrder?.durationMinutes} menit</span>.</>
                                ) : (activeOrder?.orderType === 'BILL_PAYMENT' || table?.status === 'waiting_payment' || table?.isSessionEnded || table?.isAvailable) ? (
                                    <>Terima kasih, <span className="font-black text-white">{activeOrder?.customerName || table?.customerName || 'Pelanggan'}</span>! Tagihan bermain & pesanan Anda telah lunas. Terima kasih telah bermain di {merchant?.name || 'VOC Billiard'}!</>
                                ) : (
                                    <>Terima kasih, <span className="font-black text-white">{activeOrder?.customerName || table?.customerName}</span>! Pesanan Anda ({activeOrder?.itemCount || 1} menu) langsung masuk ke layar Dapur (KDS) & Bar (BDS) untuk segera disiapkan.</>
                                )}
                            </p>
                        </div>

                        <div className="bg-slate-950/70 p-4 rounded-2xl border border-slate-800 text-left space-y-2 text-xs">
                            <div className="flex justify-between text-slate-400">
                                <span>No. Transaksi</span>
                                <span className="font-mono text-white">{activeOrder?.invoiceNumber || table?.billSummary?.invoiceNumber || '-'}</span>
                            </div>
                            <div className="flex justify-between text-slate-400">
                                <span>Meja Billiard</span>
                                <span className="font-bold text-emerald-400">{activeOrder?.tableName || table?.tableName || '-'}</span>
                            </div>
                            <div className="flex justify-between text-slate-400 pt-2 border-t border-slate-800">
                                <span>Total Bayar (Lunas)</span>
                                <span className="font-black text-emerald-400 text-sm">
                                    Rp {(activeOrder?.amount || table?.unpaidAmount || table?.grandTotal || 0).toLocaleString('id-ID')}
                                </span>
                            </div>
                        </div>

                        {/* STATUS LIVE TIMER MEJA (AGAR CUSTOMER TAHU SESI MEJA TETAP BERJALAN) */}
                        {table && !table.isAvailable && table.status !== 'waiting_payment' && !table.isSessionEnded && (
                            <div className="bg-slate-950/80 border border-emerald-500/30 rounded-2xl p-3.5 flex items-center justify-between text-xs">
                                <div className="flex items-center gap-2">
                                    <Timer className="w-4 h-4 text-emerald-400 animate-pulse" />
                                    <span className="text-slate-300 font-bold">Sesi Bermain Anda:</span>
                                </div>
                                <span className="text-emerald-400 font-black text-sm tracking-wider font-mono">
                                    {table.sessionType === 'prepaid' ? `⏱️ Sisa ${liveTimeLeft}` : `⏱️ Berjalan ${liveTimeLeft}`}
                                </span>
                            </div>
                        )}

                        <div className="pt-2 flex flex-col gap-2">
                            {table && !table.isAvailable && table.status !== 'waiting_payment' && !table.isSessionEnded ? (
                                <>
                                    <button
                                        onClick={() => {
                                            setIsPaid(false);
                                            setActiveOrder(null);
                                            setActiveTab('RENTAL');
                                            fetchTableInfo();
                                        }}
                                        className="w-full py-3.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2"
                                    >
                                        <Timer className="w-4 h-4" />
                                        <span>Lihat Timer Meja</span>
                                    </button>
                                    <button
                                        onClick={() => {
                                            setIsPaid(false);
                                            setActiveOrder(null);
                                            setActiveTab('FNB');
                                        }}
                                        className="w-full py-3 bg-slate-900 border border-slate-800 text-amber-400 font-bold text-xs uppercase tracking-wider rounded-2xl hover:bg-slate-850 transition-all flex items-center justify-center gap-2"
                                    >
                                        <Utensils className="w-4 h-4" />
                                        <span>Pesan Makanan & Minuman</span>
                                    </button>
                                    <button
                                        onClick={() => setShowMyOrders(true)}
                                        className="w-full py-3 bg-slate-900 border border-slate-800 text-sky-400 font-bold text-xs uppercase tracking-wider rounded-2xl hover:bg-slate-800 transition-all flex items-center justify-center gap-2"
                                    >
                                        <Receipt className="w-4 h-4" />
                                        <span>Lihat Pesanan & Unduh Invoice</span>
                                    </button>
                                </>
                            ) : (
                                <>
                                    <button
                                        onClick={() => {
                                            setIsPaid(false);
                                            setActiveOrder(null);
                                            setIsAtCashier(false);
                                            setActiveTab('RENTAL');
                                            if (typeof window !== 'undefined') {
                                                localStorage.removeItem(`voc_sess_${tableId}`);
                                                if (table?.id) localStorage.removeItem(`voc_sess_${table.id}`);
                                            }
                                            fetchTableInfo();
                                        }}
                                        className="w-full py-3.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2"
                                    >
                                        <Check className="w-4 h-4" />
                                        <span>Selesai (Kembali ke Halaman Meja)</span>
                                    </button>
                                    <button
                                        onClick={() => setShowMyOrders(true)}
                                        className="w-full py-3 bg-slate-900 border border-slate-800 text-sky-400 font-bold text-xs uppercase tracking-wider rounded-2xl hover:bg-slate-800 transition-all flex items-center justify-center gap-2"
                                    >
                                        <Receipt className="w-4 h-4" />
                                        <span>Lihat Bukti Bayar / Invoice</span>
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                )}

                {/* TAMPILAN QRIS DINAMIS (MENUNGGU PEMBAYARAN) */}
                {activeOrder && !isPaid && (
                    <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-4 sm:p-5 text-center space-y-3 animate-in fade-in duration-300 shadow-2xl">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                            <button
                                onClick={() => setActiveOrder(null)}
                                className="flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-white"
                            >
                                <ArrowLeft className="w-3.5 h-3.5" /> Batal / Ganti
                            </button>
                            <span className="text-[9px] font-black text-emerald-400 uppercase tracking-widest flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                                {activeOrder.orderType === 'BILLIARD' 
                                    ? 'QRIS Rental Meja' 
                                    : activeOrder.orderType === 'EXTEND'
                                    ? 'QRIS Tambah Waktu'
                                    : activeOrder.orderType === 'BILL_PAYMENT'
                                    ? 'QRIS Pelunasan Tagihan'
                                    : 'QRIS Pesanan Dapur & Bar'}
                            </span>
                        </div>

                        <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Total Tagihan Pas</p>
                            <div className="flex items-center justify-center gap-2 mt-0.5">
                                <h3 className="text-2xl sm:text-3xl font-black text-emerald-400 tracking-tight">
                                    Rp {activeOrder.amount.toLocaleString('id-ID')}
                                </h3>
                                <button
                                    onClick={handleCopyAmount}
                                    className="p-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition-all"
                                    title="Salin nominal pas"
                                >
                                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                                </button>
                            </div>
                            <p className="text-[9px] text-slate-400 mt-0.5">
                                (Termasuk PPN{activeOrder.charges?.ppnPercentage ? ` ${activeOrder.charges.ppnPercentage}%` : ''} & kode unik <span className="text-emerald-400 font-bold">+{activeOrder.uniqueCode || 0}</span> untuk auto-verifikasi bank)
                            </p>
                        </div>

                        {/* RINCIAN BIAYA & PPN */}
                        <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 text-[11px] space-y-1 text-left">
                            <div className="flex justify-between text-slate-400">
                                <span>Subtotal {activeOrder.orderType === 'FNB' ? `(${activeOrder.itemCount || 0} Menu)` : activeOrder.orderType === 'BILL_PAYMENT' ? 'Pelunasan Tagihan' : activeOrder.packageName || 'Sewa Meja'}</span>
                                <span className="text-slate-200 font-semibold">Rp {(activeOrder.charges?.subtotal ?? activeOrder.basePrice ?? activeOrder.amount ?? 0).toLocaleString('id-ID')}</span>
                            </div>
                            {(activeOrder.charges?.serviceCharge ?? 0) > 0 && (
                                <div className="flex justify-between text-slate-400">
                                    <span>Service Charge ({activeOrder.charges?.serviceChargePercentage}%)</span>
                                    <span className="text-slate-200 font-semibold">Rp {(activeOrder.charges?.serviceCharge ?? 0).toLocaleString('id-ID')}</span>
                                </div>
                            )}
                            {(activeOrder.charges?.vat ?? 0) > 0 && (
                                <div className="flex justify-between text-slate-400">
                                    <span>PPN ({activeOrder.charges?.ppnPercentage}%)</span>
                                    <span className="text-slate-200 font-semibold">Rp {(activeOrder.charges?.vat ?? 0).toLocaleString('id-ID')}</span>
                                </div>
                            )}
                            {(activeOrder.charges?.rounding ?? 0) !== 0 && (
                                <div className="flex justify-between text-slate-400">
                                    <span>Pembulatan</span>
                                    <span className="text-slate-200 font-semibold">Rp {(activeOrder.charges?.rounding ?? 0).toLocaleString('id-ID')}</span>
                                </div>
                            )}
                            <div className="flex justify-between text-slate-400">
                                <span>Kode Unik QRIS</span>
                                <span className="text-emerald-400 font-bold">+Rp {(activeOrder.uniqueCode || 0).toLocaleString('id-ID')}</span>
                            </div>
                            <div className="flex justify-between text-white font-black pt-1 border-t border-slate-800">
                                <span>Total Bayar QRIS</span>
                                <span className="text-emerald-400">Rp {activeOrder.amount.toLocaleString('id-ID')}</span>
                            </div>
                        </div>

                        {/* GAMBAR QRIS DINAMIS */}
                        <div className="bg-white p-3 rounded-2xl inline-block shadow-2xl shadow-emerald-500/10 border-2 border-slate-800 max-w-[210px] sm:max-w-[230px] mx-auto">
                            <img
                                src={activeOrder.qrCodeDataUrl}
                                alt="QRIS Meja"
                                className="w-full h-auto rounded-lg"
                            />
                            <div className="text-[8px] font-black text-slate-900 tracking-widest uppercase mt-1.5">
                                SCAN DENGAN SEMUA APLIKASI QRIS
                            </div>
                        </div>

                        <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-left space-y-1 text-xs text-slate-300">
                            <div className="flex items-center gap-1.5 text-emerald-400 font-bold text-[11px] mb-0.5">
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>Verifikasi Otomatis 10 Detik</span>
                            </div>
                            <p className="text-[10px] text-slate-400 leading-relaxed">
                                1. Buka m-Banking (BCA, Mandiri, BRI, BNI) atau e-Wallet (GoPay, OVO, Dana, ShopeePay).<br />
                                2. Scan QRIS di atas dan bayar nominal yang tertera.<br />
                                3. Begitu transfer berhasil, {activeOrder.orderType === 'BILLIARD' ? 'lampu meja langsung menyala otomatis!' : activeOrder.orderType === 'EXTEND' ? 'waktu bermain meja langsung bertambah otomatis!' : 'pesanan langsung dicetak & disiapkan di dapur/bar!'}
                            </p>
                        </div>

                        {/* LIVE WAITING PULSE */}
                        <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-slate-400 pt-1">
                            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></div>
                            <span>Menunggu sinyal pembayaran bank...</span>
                        </div>
                    </div>
                )}

                {/* ═══════════════════════════════════════════════════════════
                    TAB 1: RENTAL MEJA BILLIARD
                   ═══════════════════════════════════════════════════════════ */}
                {activeTab === 'RENTAL' && !activeOrder && !isPaid && (
                    <>
                        {table && !table.isAvailable ? (
                            table.isAuthorizedPlayer === false ? (
                                /* 🔒 SESSION GUARD: MEJA SEDANG DIGUNAKAN OLEH TAMU LAIN */
                                <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
                                    <div className="w-14 h-14 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-center text-amber-400 mx-auto">
                                        <Lock className="w-7 h-7" />
                                    </div>
                                    <div className="space-y-1">
                                        <span className="text-[9px] font-black uppercase tracking-widest text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                                            Sesi Sedang Berjalan
                                        </span>
                                        <h3 className="text-xl font-black text-white mt-2">Meja Sedang Dimainkan</h3>
                                        <p className="text-xs text-slate-400 mt-1.5 leading-relaxed max-w-xs mx-auto">
                                            Meja <span className="font-bold text-white">{table.tableName}</span> sedang aktif digunakan oleh pelanggan lain. Akses timer dan F&B dikunci demi keamanan & privasi.
                                        </p>
                                    </div>

                                    {/* FORM BUKA KUNCI SESI PEMILIK */}
                                    <form onSubmit={handleClaimSession} className="bg-slate-950 p-3.5 rounded-2xl border border-slate-800 space-y-2 text-left">
                                        <div className="flex items-center justify-between">
                                            <label className="text-[10px] font-black text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                                                <KeyRound className="w-3 h-3 text-emerald-400 shrink-0" />
                                                <span>Anda Pemilik Meja Ini?</span>
                                            </label>
                                            {claimError && <span className="text-[9px] text-rose-400 font-bold">{claimError}</span>}
                                        </div>
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                required
                                                value={claimIdentifier}
                                                onChange={(e) => setClaimIdentifier(e.target.value)}
                                                placeholder="Ketik Nama Anda (e.g. tirta)"
                                                autoComplete="off"
                                                autoCorrect="off"
                                                spellCheck={false}
                                                className="flex-1 px-3 py-2 bg-slate-900 border border-slate-800 focus:border-emerald-500 rounded-xl text-white text-xs font-bold outline-none transition-all placeholder:text-slate-600"
                                            />
                                            <button
                                                type="submit"
                                                disabled={claiming}
                                                className="px-4 py-2 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl transition-all active:scale-95 disabled:opacity-50 flex items-center gap-1 shrink-0"
                                            >
                                                {claiming ? (
                                                    <div className="w-3 h-3 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                                                ) : (
                                                    'Buka'
                                                )}
                                            </button>
                                        </div>
                                        <p className="text-[9px] text-slate-500 leading-tight">
                                            * Ketik nama Anda saat memesan untuk membuka timer bermain & pesanan F&B.
                                        </p>
                                    </form>

                                    <button
                                        type="button"
                                        onClick={() => fetchTableInfo()}
                                        className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all active:scale-95"
                                    >
                                        <RefreshCw className="w-3.5 h-3.5" /> Segarkan Status Meja
                                    </button>
                                </div>
                            ) : (() => {
                                const isActivelyPlaying = Boolean(
                                    table &&
                                    !table.isAvailable &&
                                    (table.status === 'in_use' || table.status === 'warning')
                                );

                                const isTimeOver = Boolean(
                                    table &&
                                    table.sessionType === 'prepaid' &&
                                    table.endTime &&
                                    new Date(table.endTime).getTime() <= Date.now()
                                );

                                // 🛡️ JIKA MEJA SEDANG DIMAINKAN (in_use / warning) DENGAN SISA WAKTU, JANGAN PERNAH MASUK KE SETTLEMENT VIEW!
                                const isBillingSettlementMode = Boolean(
                                    table &&
                                    !table.isAvailable &&
                                    !isActivelyPlaying &&
                                    (
                                        table.status === 'waiting_payment' ||
                                        table.status?.toLowerCase() === 'waiting_payment' ||
                                        table.isSessionEnded ||
                                        isTimeOver
                                    )
                                );

                                if (isBillingSettlementMode) {
                                    return (
                                        <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-amber-500/40 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 text-center space-y-3 sm:space-y-4 shadow-2xl relative overflow-hidden animate-in fade-in zoom-in-95 duration-300">
                                            <div className="absolute top-0 right-0 w-36 h-36 bg-amber-500/10 rounded-full blur-3xl pointer-events-none"></div>

                                            {/* Status Header with Customer Info Inline */}
                                            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2 relative z-10">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
                                                    <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-amber-400">
                                                        Sesi Berakhir
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-[10px] text-slate-300 font-extrabold truncate max-w-[130px]">
                                                        {table.customerName || 'Tamu'}
                                                    </span>
                                                    <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-[9px] font-black uppercase text-amber-300">
                                                        Billing
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Compact Tagihan Box */}
                                            <div className="bg-slate-950/90 border border-amber-500/40 rounded-2xl py-2.5 px-4 shadow-lg relative overflow-hidden z-10 text-center">
                                                <div className="text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-amber-400 flex items-center justify-center gap-1">
                                                    <Wallet className="w-3 h-3" />
                                                    <span>Total Tagihan yang Harus Dilunasi</span>
                                                </div>
                                                <div className="text-3xl sm:text-4xl font-black tracking-tight text-white font-mono drop-shadow-[0_0_15px_rgba(245,158,11,0.25)] my-1">
                                                    Rp {(table.unpaidAmount || 0).toLocaleString('id-ID')}
                                                </div>
                                                {table.billSummary && (table.billSummary.paidAmount ?? 0) > 0 && (
                                                    <div className="text-[10px] text-emerald-400 font-medium">
                                                        (Sudah dibayar sebelumnya: Rp {(table.billSummary.paidAmount ?? 0).toLocaleString('id-ID')})
                                                    </div>
                                                )}
                                            </div>

                                            {/* Action Options: Compact & Visible Directly Above the Fold */}
                                            <div className="space-y-2 relative z-10">
                                                {/* Opsi 1: Bayar Sekarang via QRIS */}
                                                <div className="space-y-1 text-left">
                                                    <p className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                                        <span className="w-3.5 h-3.5 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-[9px] font-black">1</span>
                                                        <span>Bayar Cepat via QRIS (Bebas Antre)</span>
                                                    </p>
                                                    <button
                                                        onClick={handlePayBillQris}
                                                        disabled={submitting}
                                                        className="w-full py-2.5 sm:py-3.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-emerald-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                                                    >
                                                        {submitting ? (
                                                            <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                                                        ) : (
                                                            <>
                                                                <QrCode className="w-4 h-4" />
                                                                <span>Bayar Sekarang via QRIS (Rp {(table.unpaidAmount || 0).toLocaleString('id-ID')})</span>
                                                                <ChevronRight className="w-4 h-4" />
                                                            </>
                                                        )}
                                                    </button>
                                                </div>

                                                {/* Opsi 2: Bayar di Kasir (Slide to Confirm) - Direct and Visible */}
                                                <div className="space-y-1 text-left pt-1.5 border-t border-slate-800/80">
                                                    <p className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                                        <span className="w-3.5 h-3.5 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center text-[9px] font-black">2</span>
                                                        <span>Atau Bayar Tunai / EDC di Kasir</span>
                                                    </p>
                                                    <SlideToCashierConfirm
                                                        tableName={table.tableName}
                                                        isConfirmed={isAtCashier || Boolean(table.customerAtCashier)}
                                                        onConfirm={handleNotifyCashierArrival}
                                                    />
                                                </div>

                                                {/* Button Lihat Rincian Invoice */}
                                                <div className="pt-0.5">
                                                    <button
                                                        onClick={() => setShowMyOrders(true)}
                                                        className="w-full py-2 sm:py-2.5 bg-slate-900/90 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white font-bold text-[11px] uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-1.5"
                                                    >
                                                        <Receipt className="w-3.5 h-3.5 text-sky-400" />
                                                        <span>Lihat Riwayat Pesanan & Invoice</span>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                }

                                return (
                                <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-emerald-500/30 rounded-3xl p-6 text-center space-y-5 shadow-2xl relative overflow-hidden">
                                <div className="absolute top-0 right-0 w-36 h-36 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>

                                {/* Status Header */}
                                <div className="flex items-center justify-between border-b border-slate-800/80 pb-3 relative z-10">
                                    <div className="flex items-center gap-2">
                                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping"></span>
                                        <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400">
                                            Sesi Bermain Aktif
                                        </span>
                                    </div>
                                    <span className="px-2.5 py-0.5 rounded-lg bg-slate-800 border border-slate-700/60 text-[10px] font-black uppercase text-slate-300">
                                        {table.packageName || 'Prepaid'}
                                    </span>
                                </div>

                                {/* Customer Name & Table */}
                                <div className="space-y-1 relative z-10">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Pemain di {table.tableName}</p>
                                    <h3 className="text-2xl font-black text-white tracking-tight">{table.customerName || 'Tamu'}</h3>
                                </div>

                                {/* Live Countdown Digital Box */}
                                <div className="bg-slate-950/90 border-2 border-emerald-500/40 rounded-3xl p-5 shadow-xl relative overflow-hidden z-10">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-emerald-400 mb-1 flex items-center justify-center gap-1.5">
                                        <Timer className="w-3.5 h-3.5" />
                                        <span>{table.sessionType === 'prepaid' ? 'Sisa Waktu Bermain' : 'Waktu Bermain Berjalan'}</span>
                                    </div>
                                    <div className="text-5xl font-black tracking-tight text-white font-mono drop-shadow-[0_0_20px_rgba(16,185,129,0.3)] my-1">
                                        {liveTimeLeft}
                                    </div>

                                    {/* Progress Bar */}
                                    {table.sessionType === 'prepaid' && (
                                        <div className="w-full bg-slate-900 rounded-full h-2 mt-4 overflow-hidden border border-slate-800">
                                            <div 
                                                className="bg-gradient-to-r from-emerald-500 to-teal-400 h-2 rounded-full transition-all duration-1000"
                                                style={{ width: `${Math.max(5, 100 - progressPct)}%` }}
                                            ></div>
                                        </div>
                                    )}

                                    <div className="flex justify-between items-center text-[10px] text-slate-400 mt-3 pt-2 border-t border-slate-900">
                                        <span>Mulai: {table.startTime ? new Date(table.startTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'}</span>
                                        <span>Selesai: {table.endTime ? new Date(table.endTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'}</span>
                                    </div>
                                </div>

                                {/* Action Buttons */}
                                <div className="space-y-2.5 pt-1 relative z-10">
                                    <button
                                        onClick={() => setShowExtendModal(true)}
                                        className="w-full py-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-2xl shadow-xl shadow-emerald-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                                    >
                                        <Clock className="w-4 h-4" />
                                        <span>Tambah Waktu Bermain (+ Menit)</span>
                                    </button>

                                    <button
                                        onClick={() => setActiveTab('FNB')}
                                        className="w-full py-3.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white font-black text-xs uppercase tracking-wider rounded-2xl transition-all flex items-center justify-center gap-2"
                                    >
                                        <Utensils className="w-4 h-4 text-amber-400" />
                                        <span>Pesan Makanan & Minuman</span>
                                    </button>

                                    <button
                                        onClick={() => setShowMyOrders(true)}
                                        className="w-full py-3.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white font-black text-xs uppercase tracking-wider rounded-2xl transition-all flex items-center justify-center gap-2"
                                    >
                                        <Receipt className="w-4 h-4 text-sky-400" />
                                        <span>Pesanan Saya & Invoice</span>
                                    </button>
                                </div>
                            </div>
                            );
                        })()
                        ) : (
                            <form noValidate onSubmit={handleCreateBilliardOrder} className="space-y-2.5">
                                {/* CARD 1: PIN AKTIVASI & IDENTITAS PEMAIN (SIDE BY SIDE / COMPACT) */}
                                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 sm:p-3.5 space-y-2 shadow-lg">
                                    <div className="grid grid-cols-12 gap-2">
                                        {table?.requiresPin && (
                                            <div className="col-span-5 sm:col-span-4 space-y-1">
                                                <div className="flex items-center justify-between">
                                                    <label className="text-[10px] font-black text-emerald-400 uppercase tracking-wider flex items-center gap-1">
                                                        <KeyRound className="w-3 h-3 text-emerald-400 shrink-0" />
                                                        <span>PIN Meja</span>
                                                    </label>
                                                    <span className="text-[7px] font-bold uppercase text-emerald-300 bg-emerald-500/20 px-1 py-0.2 rounded border border-emerald-500/30">
                                                        Lokasi
                                                    </span>
                                                </div>
                                                <input
                                                    type="text"
                                                    maxLength={4}
                                                    inputMode="numeric"
                                                    value={pinCode}
                                                    onChange={(e) => {
                                                        setPinCode(e.target.value.replace(/[^0-9]/g, ''));
                                                        if (errorMsg) setErrorMsg(null);
                                                    }}
                                                    placeholder="4 Digit"
                                                    className="w-full px-2 py-2 bg-slate-950 border border-emerald-500/40 focus:border-emerald-400 rounded-xl text-emerald-300 font-mono font-black text-base tracking-[0.25em] text-center outline-none transition-all placeholder:text-slate-600 placeholder:tracking-normal placeholder:font-sans placeholder:text-[11px]"
                                                />
                                            </div>
                                        )}

                                        <div className={`${table?.requiresPin ? 'col-span-7 sm:col-span-8' : 'col-span-12'} space-y-1`}>
                                            <div className="flex items-center justify-between">
                                                <label className="text-[10px] font-black text-slate-300 uppercase tracking-wider flex items-center gap-1">
                                                    <User className="w-3 h-3 text-emerald-400 shrink-0" />
                                                    <span>Nama Pemain</span>
                                                </label>
                                                <span className="text-[8px] text-rose-400 font-bold uppercase">Wajib</span>
                                            </div>
                                            <input
                                                type="text"
                                                value={customerName}
                                                onChange={(e) => {
                                                    setCustomerName(e.target.value);
                                                    if (errorMsg) setErrorMsg(null);
                                                }}
                                                placeholder="Ketik nama Anda (e.g. Budi)"
                                                autoComplete="off"
                                                autoCorrect="off"
                                                spellCheck={false}
                                                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl text-white font-bold text-xs outline-none transition-all placeholder:text-slate-600"
                                            />
                                        </div>
                                    </div>
                                    {table?.requiresPin && (
                                        <p className="text-[9px] text-slate-500 leading-tight">
                                            * PIN 4 digit tertera di kartu kasir untuk memvalidasi Anda berada di lokasi.
                                        </p>
                                    )}
                                </div>

                                {/* CARD 2: PILIH PAKET RENTAL */}
                                <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 sm:p-3.5 space-y-2 shadow-lg">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] font-black text-slate-300 uppercase tracking-wider flex items-center gap-1">
                                            <Timer className="w-3 h-3 text-emerald-400 shrink-0" />
                                            <span>Pilih Paket Bermain</span>
                                        </label>
                                        <span className="text-[9px] text-emerald-400 font-bold">{packages.length} Pilihan</span>
                                    </div>

                                    <div className={`grid ${packages.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                                        {packages.map((pkg) => {
                                            const isSelected = selectedPackageId === pkg.id;
                                            const isHourly = pkg.type === 'hourly';

                                            return (
                                                <div
                                                    key={pkg.id}
                                                    onClick={() => {
                                                        setSelectedPackageId(pkg.id);
                                                        if (errorMsg) setErrorMsg(null);
                                                    }}
                                                    className={`p-2.5 rounded-xl border-2 transition-all cursor-pointer relative flex flex-col justify-between ${
                                                        isSelected
                                                            ? 'bg-emerald-950/40 border-emerald-500 shadow-md shadow-emerald-500/10 ring-1 ring-emerald-500/40'
                                                            : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                                                    }`}
                                                >
                                                    <div>
                                                        <div className="flex items-start justify-between gap-1">
                                                            <h4 className="text-xs font-black text-white line-clamp-1 leading-snug">{pkg.name}</h4>
                                                            {isSelected ? (
                                                                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 mt-0.5"></span>
                                                            ) : null}
                                                        </div>
                                                        <div className="flex items-center gap-1 text-[10px] text-slate-400 font-semibold mt-0.5">
                                                            <Clock className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                                                            <span>{isHourly ? 'Per Jam' : `${pkg.durationMinutes} Menit`}</span>
                                                        </div>
                                                    </div>

                                                    <div className="mt-2 pt-1.5 border-t border-slate-800/80 flex items-baseline justify-between">
                                                        {pkg.hasQrisDiscount ? (
                                                            <span className="text-[8px] text-emerald-400 font-bold uppercase">Diskon QRIS</span>
                                                        ) : (
                                                            <span className="text-[8px] text-slate-500 uppercase font-semibold">Tarif</span>
                                                        )}
                                                        <div className={`text-xs sm:text-sm font-black ${isSelected ? 'text-emerald-400' : 'text-slate-200'}`}>
                                                            Rp {pkg.displayPrice.toLocaleString('id-ID')}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* RINGKASAN TARIF + PPN SEBELUM BUAT QRIS */}
                                {(() => {
                                    const selPkg = packages.find((p) => p.id === selectedPackageId);
                                    if (!selPkg) return null;
                                    const base = selPkg.type === 'hourly' ? Math.round((customDuration / 60) * selPkg.displayPrice) : selPkg.displayPrice;
                                    const est = previewCharges(base);
                                    if (est.vat <= 0 && est.serviceCharge <= 0) return null;
                                    return (
                                        <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 text-[11px] space-y-1">
                                            <div className="flex justify-between text-slate-400">
                                                <span>Harga Paket ({selPkg.name})</span>
                                                <span className="text-slate-200 font-semibold">Rp {est.subtotal.toLocaleString('id-ID')}</span>
                                            </div>
                                            {est.serviceCharge > 0 && (
                                                <div className="flex justify-between text-slate-400">
                                                    <span>Service Charge ({est.serviceChargePercentage}%)</span>
                                                    <span className="text-slate-200 font-semibold">Rp {est.serviceCharge.toLocaleString('id-ID')}</span>
                                                </div>
                                            )}
                                            {est.vat > 0 && (
                                                <div className="flex justify-between text-slate-400">
                                                    <span>PPN ({est.ppnPercentage}%)</span>
                                                    <span className="text-slate-200 font-semibold">Rp {est.vat.toLocaleString('id-ID')}</span>
                                                </div>
                                            )}
                                            <div className="flex justify-between text-white font-black pt-1 border-t border-slate-800">
                                                <span>Estimasi Total (+Kode Unik)</span>
                                                <span className="text-emerald-400">Rp {est.total.toLocaleString('id-ID')}</span>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {/* ERROR BANNER (JIKA ADA ERROR DARI BACKEND / VALIDASI) */}
                                {errorMsg && (
                                    <div className="bg-rose-500/20 border border-rose-500/50 text-rose-300 rounded-xl p-3 text-xs font-bold flex items-center gap-2 animate-in fade-in">
                                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                                        <span>{errorMsg}</span>
                                    </div>
                                )}

                                {/* SUBMIT BUTTON */}
                                <div className="pt-1">
                                    <button
                                        type="button"
                                        onClick={(e) => handleCreateBilliardOrder(e)}
                                        disabled={submitting || packages.length === 0}
                                        className="w-full py-3 font-black text-xs uppercase tracking-wider rounded-xl shadow-lg active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-emerald-500/20"
                                    >
                                        {submitting ? (
                                            <>
                                                <div className="w-3.5 h-3.5 rounded-full border-2 border-slate-950 border-t-transparent animate-spin"></div>
                                                <span>Menyiapkan QRIS...</span>
                                            </>
                                        ) : (
                                            <>
                                                <QrCode className="w-4 h-4" />
                                                <span>Lanjut Bayar QRIS & Mulai Meja</span>
                                                <ChevronRight className="w-3.5 h-3.5" />
                                            </>
                                        )}
                                    </button>
                                </div>
                            </form>
                        )}
                    </>
                )}

                {/* ═══════════════════════════════════════════════════════════
                    TAB 2: MENU MAKANAN & MINUMAN (F&B CAFE)
                   ═══════════════════════════════════════════════════════════ */}
                {activeTab === 'FNB' && !activeOrder && !isPaid && (
                    table && table.isAvailable ? (
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-3 shadow-xl">
                            <div className="w-12 h-12 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-center text-amber-400 mx-auto">
                                <Lock className="w-6 h-6" />
                            </div>
                            <h3 className="text-base font-black text-white">Nyalakan Meja Terlebih Dahulu</h3>
                            <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                                Meja <span className="font-bold text-white">{table.tableName}</span> belum aktif dimainkan. Silakan pilih paket &amp; mulai bermain terlebih dahulu untuk memesan makanan &amp; minuman di meja billiard.
                            </p>
                            <button
                                type="button"
                                onClick={() => setActiveTab('RENTAL')}
                                className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider transition-all active:scale-95"
                            >
                                <Timer className="w-4 h-4" />
                                <span>Pilih Paket Sewa Meja</span>
                            </button>
                        </div>
                    ) : table && !table.isAvailable && table.isAuthorizedPlayer === false ? (
                        <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-6 text-center space-y-3 shadow-xl">
                            <div className="w-12 h-12 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-center justify-center text-amber-400 mx-auto">
                                <Lock className="w-6 h-6" />
                            </div>
                            <h3 className="text-base font-black text-white">Pemesanan F&B Terkunci</h3>
                            <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                                Meja <span className="font-bold text-white">{table.tableName}</span> sedang aktif dimainkan oleh pelanggan lain. Pemesanan menu F&B hanya dapat dilakukan dari HP yang mengaktifkan meja ini demi keamanan tagihan.
                            </p>
                        </div>
                    ) : (
                    <div className="space-y-4">

                        {/* CATEGORY CHIPS */}
                        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                            <button
                                type="button"
                                onClick={() => setSelectedCategory('SEMUA')}
                                className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all ${
                                    selectedCategory === 'SEMUA'
                                        ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
                                        : 'bg-slate-900 text-slate-400 border border-slate-800'
                                }`}
                            >
                                Semua Menu ({menuItems.length})
                            </button>
                            {categories.map((c) => (
                                <button
                                    key={c.name}
                                    type="button"
                                    onClick={() => setSelectedCategory(c.name)}
                                    className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all ${
                                        selectedCategory === c.name
                                            ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
                                            : 'bg-slate-900 text-slate-400 border border-slate-800'
                                    }`}
                                >
                                    {c.name} ({c.count})
                                </button>
                            ))}
                        </div>

                        {/* MENU LIST */}
                        <div className="space-y-3">
                            {filteredMenuItems.map((item) => {
                                const inCart = cart[item.id];
                                const isKitchen = item.department === 'KITCHEN';

                                return (
                                    <div
                                        key={item.id}
                                        className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 transition-all hover:border-slate-700 space-y-3"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="space-y-1 flex-1">
                                                <div className="flex items-center gap-2">
                                                    <span className={`px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-wider ${
                                                        isKitchen ? 'bg-orange-500/10 text-orange-400 border border-orange-500/20' : 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20'
                                                    }`}>
                                                        {isKitchen ? 'Dapur' : 'Bar'}
                                                    </span>
                                                    <h4 className="text-sm font-black text-white">{item.name}</h4>
                                                </div>
                                                {item.description && (
                                                    <p className="text-[11px] text-slate-400 line-clamp-2">{item.description}</p>
                                                )}
                                                <div className="text-sm font-black text-amber-400 pt-1">
                                                    Rp {item.price.toLocaleString('id-ID')}
                                                </div>
                                            </div>

                                            {/* ACTION ADD/REMOVE */}
                                            <div className="shrink-0 flex items-center gap-1.5 bg-slate-950 p-1.5 rounded-2xl border border-slate-800">
                                                {inCart ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => removeFromCart(item.id)}
                                                            className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center transition-all active:scale-90"
                                                        >
                                                            <Minus className="w-3.5 h-3.5" />
                                                        </button>
                                                        <span className="w-7 text-center font-black text-xs text-white">
                                                            {inCart.quantity}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => addToCart(item)}
                                                            className="w-8 h-8 rounded-xl bg-amber-600 hover:bg-amber-500 text-white flex items-center justify-center transition-all active:scale-90 shadow-md shadow-amber-600/30"
                                                        >
                                                            <Plus className="w-3.5 h-3.5" />
                                                        </button>
                                                    </>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => addToCart(item)}
                                                        className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs flex items-center gap-1.5 transition-all active:scale-95 shadow-md shadow-amber-600/30"
                                                    >
                                                        <Plus className="w-3.5 h-3.5" />
                                                        <span>Tambah</span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        {/* OPTIONAL NOTE JIKA MASUK CART */}
                                        {inCart && (
                                            <div className="pt-2 border-t border-slate-800/80">
                                                <input
                                                    type="text"
                                                    value={inCart.note}
                                                    onChange={(e) => updateCartNote(item.id, e.target.value)}
                                                    placeholder="Catatan untuk koki/bar (cth: pedas, es dikit)..."
                                                    className="w-full px-3 py-2 bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-xl text-xs text-slate-200 outline-none transition-all placeholder:text-slate-600"
                                                />
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            {filteredMenuItems.length === 0 && (
                                <div className="py-12 text-center text-xs text-slate-500 bg-slate-900/50 rounded-3xl border border-slate-800">
                                    Belum ada menu di kategori ini.
                                </div>
                            )}
                        </div>

                    </div>
                    )
                )}

                {/* FOOTER SAFE INFO */}
                <div className="text-center pt-4">
                    <p className="text-[10px] text-slate-600 font-medium">
                        Didukung oleh VOC Billiard & Kitchen Display System (KDS)
                    </p>
                </div>

            </div>

            {/* ═══════════════════════════════════════════════════════════
                FLOATING BOTTOM CART BAR (KETIKA ADA ITEM F&B)
               ═══════════════════════════════════════════════════════════ */}
            {activeTab === 'FNB' && !table?.isAvailable && totalCartCount > 0 && !activeOrder && !isPaid && (
                <div className="fixed bottom-4 left-0 right-0 max-w-md mx-auto px-4 z-40 animate-in slide-in-from-bottom-5 duration-300">
                    <div className="bg-gradient-to-r from-amber-600 to-amber-500 text-slate-950 p-4 rounded-3xl shadow-2xl shadow-amber-600/40 flex items-center justify-between border-2 border-amber-300">
                        <div>
                            <span className="text-[10px] font-black uppercase tracking-wider block text-slate-950/80">
                                {totalCartCount} Menu Dipilih • Meja {table?.tableName}
                            </span>
                            <span className="text-xl font-black tracking-tight">
                                Rp {previewCharges(totalCartPrice).total.toLocaleString('id-ID')}
                            </span>
                            {(Number(merchant?.ppnPercentage || 0) > 0 || Number(merchant?.serviceChargePercentage || 0) > 0) && (
                                <span className="block text-[9px] font-bold text-slate-950/80">
                                    Termasuk PPN {merchant?.ppnPercentage || 0}% (Subtotal Rp {totalCartPrice.toLocaleString('id-ID')})
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={handleCreateFnbOrder}
                            disabled={submitting}
                            className="px-5 py-3 bg-slate-950 hover:bg-slate-900 text-white font-black text-xs uppercase tracking-wider rounded-2xl flex items-center gap-2 transition-all active:scale-95 shadow-xl disabled:opacity-50"
                        >
                            {submitting ? (
                                <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                            ) : (
                                <>
                                    <QrCode className="w-4 h-4 text-emerald-400" />
                                    <span>Bayar QRIS</span>
                                    <ChevronRight className="w-4 h-4" />
                                </>
                            )}
                        </button>
                    </div>
                </div>
            )}
            {/* ═══════════════════════════════════════════════════════════
                MODAL TAMBAH WAKTU BERMAIN (EXTEND SESSION)
               ═══════════════════════════════════════════════════════════ */}
            {showExtendModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-slate-900 border border-emerald-500/30 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl relative">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                            <div className="flex items-center gap-2">
                                <Clock className="w-5 h-5 text-emerald-400" />
                                <h3 className="text-base font-black text-white">Tambah Waktu Meja</h3>
                            </div>
                            <button
                                onClick={() => setShowExtendModal(false)}
                                className="w-8 h-8 rounded-full bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center text-xs font-bold"
                            >
                                ✕
                            </button>
                        </div>

                        <p className="text-xs text-slate-400 leading-relaxed">
                            Pilih durasi perpanjangan untuk <span className="font-bold text-white">{table?.tableName}</span> ({table?.customerName || 'Tamu'}). Waktu akan langsung bertambah otomatis setelah pembayaran QRIS.
                        </p>

                        {/* PILIHAN PAKET / DURASI */}
                        <div className="space-y-2 max-h-60 overflow-y-auto no-scrollbar pr-1">
                            {packages.map((pkg) => {
                                const isSelected = extendPackageId === pkg.id;
                                return (
                                    <div
                                        key={pkg.id}
                                        onClick={() => {
                                            setExtendPackageId(pkg.id);
                                            setExtendDuration(pkg.durationMinutes || 60);
                                        }}
                                        className={`p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex items-center justify-between ${
                                            isSelected
                                                ? 'bg-emerald-950/40 border-emerald-500 shadow-lg shadow-emerald-500/10'
                                                : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                                        }`}
                                    >
                                        <div>
                                            <h4 className="text-xs font-black text-white">{pkg.name}</h4>
                                            <p className="text-[10px] text-slate-400 mt-0.5">+{pkg.durationMinutes || 60} Menit Bermain</p>
                                        </div>
                                        <div className="text-right">
                                            <span className="text-xs font-black text-emerald-400">
                                                Rp {pkg.displayPrice.toLocaleString('id-ID')}
                                            </span>
                                            {pkg.hasQrisDiscount && (
                                                <span className="block text-[8px] text-emerald-300 font-bold uppercase">
                                                    Hemat QRIS
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {(() => {
                            const selExt = packages.find((p) => p.id === extendPackageId);
                            if (!selExt) return null;
                            const est = previewCharges(selExt.displayPrice);
                            if (est.vat <= 0 && est.serviceCharge <= 0) return null;
                            return (
                                <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-3 text-[11px] space-y-1">
                                    <div className="flex justify-between text-slate-400">
                                        <span>Tarif Paket</span>
                                        <span className="text-slate-200 font-semibold">Rp {est.subtotal.toLocaleString('id-ID')}</span>
                                    </div>
                                    {est.serviceCharge > 0 && (
                                        <div className="flex justify-between text-slate-400">
                                            <span>Service Charge ({est.serviceChargePercentage}%)</span>
                                            <span className="text-slate-200 font-semibold">Rp {est.serviceCharge.toLocaleString('id-ID')}</span>
                                        </div>
                                    )}
                                    {est.vat > 0 && (
                                        <div className="flex justify-between text-slate-400">
                                            <span>PPN ({est.ppnPercentage}%)</span>
                                            <span className="text-slate-200 font-semibold">Rp {est.vat.toLocaleString('id-ID')}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between text-white font-black pt-1 border-t border-slate-800">
                                        <span>Estimasi Total (+Kode Unik)</span>
                                        <span className="text-emerald-400">Rp {est.total.toLocaleString('id-ID')}</span>
                                    </div>
                                </div>
                            );
                        })()}

                        {/* ACTION BUTTON */}
                        <div className="pt-2">
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleCreateExtendOrder(extendPackageId, extendDuration)}
                                className="w-full py-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-2xl shadow-xl shadow-emerald-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                            >
                                {submitting ? (
                                    <div className="w-4 h-4 rounded-full border-2 border-slate-950 border-t-transparent animate-spin" />
                                ) : (
                                    <>
                                        <QrCode className="w-4 h-4" />
                                        <span>Lanjut Bayar QRIS (+{extendDuration}m)</span>
                                        <ChevronRight className="w-4 h-4" />
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showMyOrders && (
                <MyOrdersModal
                    tableKey={tableId}
                    onClose={() => setShowMyOrders(false)}
                />
            )}

            {/* ══════════════════════════════════════════════════════════════
                MODAL ALERT KUOTA / LISENSI HABIS (RAMAH CUSTOMER)
               ══════════════════════════════════════════════════════════════ */}
            {licenseAlertModal?.isOpen && (
                <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-rose-500/30 rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-2xl shadow-rose-950/50 relative overflow-hidden animate-in zoom-in-95 duration-200">
                        {/* Glowing ambient background */}
                        <div className="absolute -top-12 -left-12 w-32 h-32 bg-rose-500/10 rounded-full blur-2xl pointer-events-none"></div>
                        <div className="absolute -bottom-12 -right-12 w-32 h-32 bg-amber-500/10 rounded-full blur-2xl pointer-events-none"></div>

                        {/* Close button */}
                        <button
                            type="button"
                            onClick={() => setLicenseAlertModal(null)}
                            className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-full hover:bg-slate-800/60 transition-all"
                        >
                            <X className="w-5 h-5" />
                        </button>

                        {/* Icon Header */}
                        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-rose-500/20 to-amber-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 mx-auto shadow-lg shadow-rose-500/10 relative">
                            <ShieldAlert className="w-8 h-8 animate-pulse text-rose-400" />
                            <div className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-rose-500 rounded-full border-2 border-slate-900 animate-ping"></div>
                        </div>

                        {/* Title & Badge */}
                        <div className="space-y-1.5">
                            <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                Layanan Self-Service
                            </span>
                            <h3 className="text-lg font-black text-white tracking-tight">
                                {licenseAlertModal.title}
                            </h3>
                            <p className="text-xs text-slate-300 leading-relaxed px-1">
                                {licenseAlertModal.message}
                            </p>
                        </div>

                        {/* Guidance Card */}
                        <div className="bg-slate-950/70 border border-slate-800/80 rounded-2xl p-3.5 text-left space-y-1.5">
                            <div className="text-[11px] font-bold text-slate-200 flex items-center gap-1.5">
                                <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                <span>Langkah Selanjutnya:</span>
                            </div>
                            <p className="text-[11px] text-slate-400 leading-relaxed">
                                Silakan hubungi kasir atau staf kami di meja kasir. Staf kami akan membantu mengaktifkan sesi atau menyalakan meja untuk Anda.
                            </p>
                        </div>

                        {/* Action Buttons */}
                        <div className="pt-1">
                            <button
                                type="button"
                                onClick={() => setLicenseAlertModal(null)}
                                className="w-full py-3 bg-gradient-to-r from-rose-500 to-amber-500 hover:from-rose-400 hover:to-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl shadow-lg shadow-rose-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                            >
                                <span>Mengerti & Hubungi Kasir</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
