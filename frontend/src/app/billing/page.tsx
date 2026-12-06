/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import React, { useEffect, useState, Suspense, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { 
    ArrowLeft, ChevronRight, Wallet, Timer, CheckCircle2, 
    QrCode, Receipt as ReceiptIcon, Receipt, Calculator, 
    Coffee, Check, ShieldCheck, Zap, Printer, CreditCard,
    Coins, Monitor, Minus, MousePointer2, Sparkles, Activity, X, RefreshCw, Loader2
} from 'lucide-react';
import axios from 'axios';
import { QRCodeCanvas } from 'qrcode.react';
import { useAlert } from '@/components/ui/AlertProvider';
import PaymentConfirmationModal from '@/components/billing/PaymentConfirmationModal';
import SplitBillDashboard from '@/components/billing/SplitBillDashboard';
import MergeModal from '@/components/billing/MergeModal';
import { useAuth } from '@/context/AuthContext';
import ThermalReceipt from '@/components/ThermalReceipt';
import { useMqtt } from '@/context/MqttContext';
import { socket } from '@/lib/socket';
import { generateIdempotencyKey } from '@/utils/transactionUtils';


function BillingContent() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const { showAlert, showConfirm } = useAlert();
    const { user, terminalId, activeShift } = useAuth();
    const { publish, isConnected } = useMqtt();
    const tableId = searchParams.get('tableId');
    const tableType = searchParams.get('type');
    const transactionId = searchParams.get('transactionId');
    
    const [transaction, setTransaction] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
    const [isPaymentSuccess, setIsPaymentSuccess] = useState(false);
    const [paymentAmount, setPaymentAmount] = useState<string>('');
    const [paymentMethod, setPaymentMethod] = useState<string>('');
    const [settings, setSettings] = useState<any>(null);
    const [selectedItems, setSelectedItems] = useState<number[]>([]);
    const [isSplitBillOpen, setIsSplitBillOpen] = useState(false);
    const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isMobileCheckoutOpen, setIsMobileCheckoutOpen] = useState(false);
    
    // QRIS Modal States
    const [dynamicQrisString, setDynamicQrisString] = useState<string>('');
    const [qrisLoading, setQrisLoading] = useState(false);

    // Voucher States
    const [voucherCodeInput, setVoucherCodeInput] = useState('');
    const [isApplyingVoucher, setIsApplyingVoucher] = useState(false);
    const [lastPaymentInfo, setLastPaymentInfo] = useState<{total: number, method: string, payAmount: number, change: number} | null>(null);
    const [customerRatingStatus, setCustomerRatingStatus] = useState<'PENDING' | 'SUBMITTED'>('PENDING');
    const [customerRatings, setCustomerRatings] = useState<{ waiter: number, kasir: number } | null>(null);
    const [customerMessage, setCustomerMessage] = useState<string>('');
    const [webhookToast, setWebhookToast] = useState<{ amount: number; source: string; invoiceNumber?: string } | null>(null);
    const [paymentSuccessModal, setPaymentSuccessModal] = useState<{ amount: number; source: string; invoiceNumber?: string } | null>(null);
    const [isSocketConnected, setIsSocketConnected] = useState(socket.connected);

    useEffect(() => {
        const onConnect = () => setIsSocketConnected(true);
        const onDisconnect = () => setIsSocketConnected(false);
        socket.on('connect', onConnect);
        socket.on('disconnect', onDisconnect);
        setIsSocketConnected(socket.connected);
        return () => {
            socket.off('connect', onConnect);
            socket.off('disconnect', onDisconnect);
        };
    }, []);

    const isDisplaySync = isConnected || isSocketConnected;

    const fetchSettings = useCallback(async () => {
        try {
            const response = await axios.get(`/settings`);
            setSettings(response.data);
            // Sesuai konsep: jangan auto-select metode bayar saat baru masuk.
            // Biarkan kasir bertanya ke customer terlebih dahulu.
        } catch (error) {
            console.error('Failed to fetch settings:', error);
        }
    }, []);

    const getRemainingBalance = useCallback(() => {
        if (!transaction) return 0;
        const rem = Math.max(0, Number(transaction.grandTotal || 0) - Number(transaction.paidAmount || 0));
        return rem;
    }, [transaction]);

    const fetchDynamicQris = useCallback(async (amount: number) => {
        if (!amount || amount <= 0) return;
        setQrisLoading(true);
        try {
            const res = await axios.get(`/settings/qris/dynamic?amount=${amount}`);
            if (res.data?.qrisString) {
                setDynamicQrisString(res.data.qrisString);
                // Langsung emit ke socket CFD agar QR seketika tampil di layar customer
                if (transaction) {
                    const currentTableId = tableId || transaction.tableId || transaction.table?.id || transaction.cafeTable?.id;
                    const rem = Math.max(0, Number(transaction.grandTotal || 0) - Number(transaction.paidAmount || 0));
                    const payload = {
                        tableId: currentTableId ? Number(currentTableId) : null,
                        transactionId: transaction.id,
                        tableName: transaction.table?.tableName || transaction.cafeTable?.tableName || 'Order Cabinet',
                        grandTotal: Number(transaction.grandTotal),
                        paidAmount: Number(transaction.paidAmount),
                        remaining: rem,
                        paymentAmount: amount,
                        paymentMethod: 'QRIS',
                        change: 0,
                        changeAmount: 0, 
                        customerName: transaction.customerName || (transaction.member ? transaction.member.name : ''),
                        cashierName: user?.name || '',
                        status: 'BILLING_IN_PROGRESS',
                        terminalId: terminalId,
                        lastUpdate: new Date().toISOString(),
                        dynamicQrisString: res.data.qrisString,
                        qrisMerchantName: res.data.merchantName || settings?.qrisMerchantName
                    };
                    publish(currentTableId ? `cfd/table/${currentTableId}` : `cfd/tx/${transaction.id}`, payload);
                    socket.emit('billing_payment_state', payload);
                }
            }
        } catch (error: any) {
            console.error('Failed to generate dynamic QRIS:', error);
            showAlert('QRIS Belum Tersedia', error.response?.data?.message || 'Gagal memuat QRIS dinamis. Pastikan QRIS Merchant String sudah disimpan di Pengaturan Kasir.', { variant: 'error' });
        } finally {
            setQrisLoading(false);
        }
    }, [transaction, tableId, terminalId, user?.name, settings?.qrisMerchantName, publish, showAlert]);

    const handleSelectPaymentMethod = (method: string) => {
        const upper = method.toUpperCase();
        setPaymentMethod(upper);
        const rem = getRemainingBalance();
        const targetAmount = (Number(paymentAmount) && Number(paymentAmount) > 0) ? Number(paymentAmount) : (rem > 0 ? rem : Number(transaction?.grandTotal || 0));

        if (upper === 'QRIS') {
            if (targetAmount > 0) {
                setPaymentAmount(targetAmount.toString());
                fetchDynamicQris(targetAmount);
            }
        } else {
            setDynamicQrisString('');
            if (!paymentAmount || Number(paymentAmount) <= 0) {
                setPaymentAmount(targetAmount.toString());
            }
            // Emit langsung perubahan metode bayar ke CFD
            if (transaction) {
                const currentTableId = tableId || transaction.tableId || transaction.table?.id || transaction.cafeTable?.id;
                const changeAmt = Math.max(0, (Number(paymentAmount) || targetAmount) - rem);
                const payload = {
                    tableId: currentTableId ? Number(currentTableId) : null,
                    transactionId: transaction.id,
                    tableName: transaction.table?.tableName || transaction.cafeTable?.tableName || 'Order Cabinet',
                    grandTotal: Number(transaction.grandTotal),
                    paidAmount: Number(transaction.paidAmount),
                    remaining: rem,
                    paymentAmount: Number(paymentAmount) || targetAmount,
                    paymentMethod: upper,
                    change: changeAmt,
                    changeAmount: changeAmt, 
                    customerName: transaction.customerName || (transaction.member ? transaction.member.name : ''),
                    cashierName: user?.name || '',
                    status: 'BILLING_IN_PROGRESS',
                    terminalId: terminalId,
                    lastUpdate: new Date().toISOString(),
                    dynamicQrisString: undefined
                };
                publish(currentTableId ? `cfd/table/${currentTableId}` : `cfd/tx/${transaction.id}`, payload);
                socket.emit('billing_payment_state', payload);
            }
        }
    };

    const fetchTransaction = useCallback(async () => {
        try {
            const knownTxId = transactionId || transaction?.id;
            const url = knownTxId
                ? `/transactions/${knownTxId}`
                : `/transactions/table/${tableId}${tableType ? `?type=${tableType}` : ''}`;
            const response = await axios.get(url);
            setTransaction(response.data);
            const rem = Math.max(0, Number(response.data.grandTotal || 0) - Number(response.data.paidAmount || 0));
            setPaymentAmount(rem <= 0 ? '0' : Math.round(rem).toString());
        } catch (error) {
            console.error('Failed to fetch transaction:', error);
            showAlert('Data Tidak Ditemukan', 'Tidak ada billing aktif.', { variant: 'error' });
            router.push(tableType === 'cafe' ? '/cafe' : '/');
        } finally {
            setLoading(false);
        }
    }, [transactionId, tableId, transaction?.id, router, showAlert]);

    useEffect(() => {
        if (tableId || transactionId) {
            fetchTransaction();
            fetchSettings();
        }
    }, [tableId, transactionId, fetchTransaction, fetchSettings]);

    const selectedItemsParam = searchParams.get('selectedItems');
    useEffect(() => {
        if (selectedItemsParam) {
            const ids = selectedItemsParam.split(',').map(Number).filter(n => !isNaN(n));
            if (ids.length > 0) {
                setSelectedItems(ids);
                setIsSplitBillOpen(true);
            }
        }
    }, [selectedItemsParam]);

    // Socket Listener for Rating Status
    useEffect(() => {
        if (!socket.connected) {
            socket.connect();
        }
        const handleRatingSubmitted = (data: any) => {
            if (data.transactionId === transaction?.id || data.transactionId === Number(transactionId)) {
                setCustomerRatingStatus('SUBMITTED');
                if (data.waiterRating !== undefined && data.kasirRating !== undefined) {
                    setCustomerRatings({ waiter: data.waiterRating, kasir: data.kasirRating });
                    if (data.ratingMessage) setCustomerMessage(data.ratingMessage);
                }
            }
        };
        socket.on('rating_submitted', handleRatingSubmitted);
        return () => {
            socket.off('rating_submitted', handleRatingSubmitted);
        };
    }, [transaction?.id, transactionId]);

    // REAL-TIME WEBHOOK PAYMENT NOTIFICATION LISTENER (EDC BCA, EDC Mandiri, QRIS Notifier, dsb.)
    useEffect(() => {
        const handleWebhookPayment = (data: any) => {
            if (!data) return;
            // Jika transaksi saat ini yang dilunaskan oleh webhook
            const currentTxId = transaction?.id ? Number(transaction.id) : null;
            const targetTxId = data.transactionId ? Number(data.transactionId) : null;
            const isMatch = (currentTxId && targetTxId && currentTxId === targetTxId) ||
                            (data.invoiceNumber && transaction?.invoiceNumber && data.invoiceNumber === transaction.invoiceNumber);

            if (isMatch) {
                // 1. Tutup modal konfirmasi tagihan jika terbuka
                setIsConfirmModalOpen(false);

                // 2. Tampilkan modal konfirmasi pembayaran persis Gambar 3 (OK & CETAK)
                const sourceName = data.source_name || data.method || 'EDC / QRIS';
                setPaymentSuccessModal({
                    amount: Number(data.amount || 0),
                    source: sourceName,
                    invoiceNumber: data.invoiceNumber || transaction?.invoiceNumber
                });

                // 3. Update status pembayaran kasir
                const finalMethod = sourceName;
                setPaymentMethod(finalMethod);
                setPaymentAmount(String(data.amount));
                setLastPaymentInfo({
                    total: Number(data.amount || 0),
                    method: finalMethod,
                    payAmount: Number(data.amount || 0),
                    change: 0
                });

                if (data.transaction) {
                    setTransaction(data.transaction);
                } else {
                    fetchTransaction();
                }
                setIsPaymentSuccess(true);

                // Trigger animasi & audio sukses ke layar CFD (Customer Facing Display)
                socket.emit('cfd_payment_success', {
                    amount: Number(data.amount || 0),
                    source_name: sourceName,
                    tableName: transaction?.table?.tableName || transaction?.cafeTable?.tableName || `Meja ${tableId}`,
                    customerName: transaction?.customerName || transaction?.member?.name || 'Walk-in Guest',
                    transactionId: transaction?.id,
                });

                // Trigger animasi & audio sukses ke layar CFD (Customer Facing Display)
                socket.emit('cfd_payment_success', {
                    amount: Number(data.amount || 0),
                    source_name: sourceName,
                    tableName: transaction?.table?.tableName || transaction?.cafeTable?.tableName || `Meja ${tableId}`,
                    customerName: transaction?.customerName || transaction?.member?.name || 'Walk-in Guest',
                    transactionId: transaction?.id,
                });

                // JANGAN LANGSUNG handlePrint()! Biarkan modal Gambar 3 tetap tampil dan kasir bisa klik CETAK di bawah OK
            }
        };

        socket.on('payment_webhook_received', handleWebhookPayment);
        socket.on('payment_notification_success', handleWebhookPayment);

        return () => {
            socket.off('payment_webhook_received', handleWebhookPayment);
            socket.off('payment_notification_success', handleWebhookPayment);
        };
    }, [transaction, showAlert, fetchTransaction]);

    // REAL-TIME CFD SYNC (MQTT & SOCKET)
    useEffect(() => {
        if (transaction) {
            const currentTableId = tableId || transaction.tableId || transaction.table?.id || transaction.cafeTable?.id;
            const rem = Math.max(0, Number(transaction.grandTotal || 0) - Number(transaction.paidAmount || 0));
            const changeAmt = Math.max(0, Number(paymentAmount || 0) - rem);
            const topic = currentTableId ? `cfd/table/${currentTableId}` : `cfd/tx/${transaction.id}`;
            const payload = {
                tableId: currentTableId ? Number(currentTableId) : null,
                transactionId: transaction.id,
                tableName: transaction.table?.tableName || transaction.cafeTable?.tableName || 'Order Cabinet',
                grandTotal: Number(transaction.grandTotal),
                paidAmount: Number(transaction.paidAmount),
                remaining: rem,
                paymentAmount: Number(paymentAmount || 0),
                paymentMethod: paymentMethod,
                change: changeAmt,
                changeAmount: changeAmt, 
                customerName: transaction.customerName || (transaction.member ? transaction.member.name : ''),
                cashierName: user?.name || '',
                status: 'BILLING_IN_PROGRESS',
                terminalId: terminalId, // Route specifically to terminal display if linked
                lastUpdate: new Date().toISOString(),
                dynamicQrisString: paymentMethod === 'QRIS' ? dynamicQrisString : undefined,
                qrisMerchantName: settings?.qrisMerchantName
            };
            
            // Sync via MQTT
            publish(topic, payload);
            
            // Sync via Socket.io for CFD Display
            socket.emit('billing_payment_state', payload);
        }
    }, [transaction, paymentAmount, paymentMethod, publish, tableId, terminalId, dynamicQrisString, settings?.qrisMerchantName]);

    const getOriginalGrandTotalBeforeVoucher = useCallback(() => {
        if (!transaction) return 0;
        const vchDisc = Number(transaction.voucherDiscountAmount || 0);
        const currentGrandTotal = Number(transaction.sessionTotals?.grandTotal || transaction.sessionTotals?.total || transaction.grandTotal || 0);
        if (!transaction.voucherCode || vchDisc <= 0) {
            return currentGrandTotal;
        }
        
        // Recalculate what the grand total would be if vchDisc was 0
        const actualSubtotal = (Number(transaction.sessionTotals?.billiardTotal) || Number(transaction.billiardTotal) || 0) + 
                               (Number(transaction.sessionTotals?.cafeTotal) || Number(transaction.cafeTotal) || 0);
        const totalDiscountVal = Number(transaction.sessionTotals?.discountAmount || transaction.discountAmount || 0);
        
        const originalDiscVal = Math.max(0, totalDiscountVal - vchDisc);
        const originalDiscountedSubtotal = Math.max(0, actualSubtotal - originalDiscVal);
        
        const scPercent = Number(settings?.serviceChargePercentage || 0) / 100;
        const vatPercent = Number(settings?.ppnPercentage || 0) / 100;
        
        const originalScAmount = Math.round(originalDiscountedSubtotal * scPercent);
        const originalTaxAmount = Math.round((originalDiscountedSubtotal + originalScAmount) * vatPercent);
        const originalRawTotal = originalDiscountedSubtotal + originalScAmount + originalTaxAmount;
        const originalKelipatan = Math.max(1, Number(settings?.roundingKelipatan || 1));
        return Math.ceil(originalRawTotal / originalKelipatan) * originalKelipatan;
    }, [transaction, settings]);


    const groupedItems = React.useMemo(() => {
        if (!transaction?.orderItems) return [];
        const groups: Record<string, any> = {};
        const items = transaction.orderItems.filter((i: any) => 
            i.status !== 'CANCELLED' && i.status !== 'CANCEL_REQUESTED'
        );
        items.forEach((item: any) => {
            const key = `${item.menuItemId || item.menuItem?.id}-${item.priceAtOrder}-${item.customName || ''}`;
            if (groups[key]) {
                groups[key].quantity += Number(item.quantity);
                groups[key].discountAmount = Number(groups[key].discountAmount || 0) + Number(item.discountAmount || 0);
            } else {
                groups[key] = { ...item, quantity: Number(item.quantity), discountAmount: Number(item.discountAmount || 0) };
            }
        });
        return Object.values(groups);
    }, [transaction?.orderItems]);

    const handleApplyVoucher = async () => {
        if (!voucherCodeInput.trim() || !transaction?.id) return;
        setIsApplyingVoucher(true);
        try {
            await axios.post(`/transactions/${transaction.id}/voucher/apply`, { code: voucherCodeInput });
            showAlert('Sukses', 'Voucher berhasil diterapkan.', { variant: 'success' });
            fetchTransaction();
        } catch (error: any) {
            const errorMsg = error.response?.data?.message;
            const finalMsg = Array.isArray(errorMsg) ? errorMsg.join('\n') : (errorMsg || 'Voucher tidak valid atau tidak memenuhi syarat.');
            showAlert('Gagal', finalMsg, { variant: 'error' });
        } finally {
            setIsApplyingVoucher(false);
            setVoucherCodeInput('');
        }
    };

    const handleRemoveVoucher = async () => {
        if (!transaction?.id) return;
        try {
            await axios.post(`/transactions/${transaction.id}/voucher/remove`);
            showAlert('Sukses', 'Voucher dilepas.', { variant: 'success' });
            fetchTransaction();
        } catch (error: any) {
            showAlert('Gagal', 'Gagal melepas voucher.', { variant: 'error' });
        }
    };

    const remainingBalance = getRemainingBalance();
    const processingPaymentRef = useRef(false);

    const processPayment = async () => {
        if (processingPaymentRef.current || isSubmitting) return;
        processingPaymentRef.current = true;
        setIsSubmitting(true);
        try {
            const currentChange = Math.max(0, Number(paymentAmount || 0) - remainingBalance);
            setLastPaymentInfo({
                total: remainingBalance,
                method: paymentMethod || 'CASH',
                payAmount: Number(paymentAmount || 0),
                change: currentChange
            });
            const idempotencyKey = generateIdempotencyKey('payment', user?.id);
            
            const res = await axios.post(`/transactions/${transaction.id}/pay`, {
                amount: Number(paymentAmount),
                method: (paymentMethod || 'CASH').toUpperCase(),
                userId: user?.id,
                idempotencyKey
            });
            
            // Perbarui state transaction dengan data terbaru dari respons pembayaran
            if (res.data && res.data.id) {
                setTransaction(res.data);
            } else {
                await fetchTransaction();
            }
            
            processingPaymentRef.current = false;
            setIsSubmitting(false);
            
            if (remainingBalance === 0 && Number(transaction.grandTotal || 0) === 0) {
                // Jangan tampilkan struk jika memang tidak ada tagihan (meja kosong/batal)
                setIsConfirmModalOpen(false);
                setIsPaymentSuccess(false);
                setLastPaymentInfo(null);
                router.push(tableType === 'cafe' ? '/cafe' : '/');
            } else {
                // Jangan langsung navigate — biarkan kasir melihat modal sukses & tombol cetak
                setIsConfirmModalOpen(false);
                setPaymentSuccessModal({
                    amount: Number(paymentAmount || transaction.grandTotal || 0),
                    source: paymentMethod || 'CASH',
                    invoiceNumber: transaction?.invoiceNumber
                });
                // Trigger animasi & audio sukses ke layar CFD (Customer Facing Display)
                socket.emit('cfd_payment_success', {
                    amount: Number(paymentAmount || transaction.grandTotal || 0),
                    source_name: paymentMethod || 'CASH',
                    tableName: transaction?.table?.tableName || transaction?.cafeTable?.tableName || `Meja ${tableId}`,
                    customerName: transaction?.customerName || transaction?.member?.name || 'Walk-in Guest',
                    transactionId: transaction.id,
                });
                // Trigger animasi & audio sukses ke layar CFD (Customer Facing Display)
                socket.emit('cfd_payment_success', {
                    amount: Number(paymentAmount || transaction.grandTotal || 0),
                    source_name: paymentMethod || 'CASH',
                    tableName: transaction?.table?.tableName || transaction?.cafeTable?.tableName || `Meja ${tableId}`,
                    customerName: transaction?.customerName || transaction?.member?.name || 'Walk-in Guest',
                    transactionId: transaction.id,
                });
                setIsPaymentSuccess(true);
            }
        } catch (error) {
            processingPaymentRef.current = false;
            setIsSubmitting(false);
            showAlert('Gagal', 'Pembayaran gagal.', { variant: 'error' });
        }
    };

    const handleModalDone = () => {
        socket.emit('cfd_payment_reset');
        setPaymentSuccessModal(null);
        handlePaymentDone();
    };

    const handleModalPrintAndDone = () => {
        socket.emit('cfd_payment_reset');
        handlePrint();
        setPaymentSuccessModal(null);
        handlePaymentDone();
    };

    const handlePaymentDone = async () => {
        if (processingPaymentRef.current || isSubmitting) return;
        processingPaymentRef.current = true;
        setIsSubmitting(true);
        try {
            if (transaction?.id) {
                await axios.post(`/transactions/${transaction.id}/pay`, {
                    amount: 0,
                    method: 'CASH',
                });
            }
        } catch (e) {
            console.error('Failed to release table on payment done:', e);
        }
        setIsConfirmModalOpen(false);
        setIsPaymentSuccess(false);
        setLastPaymentInfo(null);
        processingPaymentRef.current = false;
        setIsSubmitting(false);
        router.push(tableType === 'cafe' ? '/cafe' : '/');
    };

    // Keyboard Shortcuts (Enter to confirm, Esc to go back)
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Enter') {
                const canPay = !isSubmitting && paymentMethod && Number(paymentAmount) >= remainingBalance;
                if (canPay && !isConfirmModalOpen) {
                    if (remainingBalance === 0) {
                        if (transaction.status === 'PAID' || transaction.status === 'COMPLETED') {
                            handlePaymentDone();
                        } else {
                            processPayment();
                        }
                    } else {
                        setIsConfirmModalOpen(true);
                    }
                } else if (isConfirmModalOpen) {
                    processPayment();
                }
            } else if (e.key === 'Escape') {
                if (isConfirmModalOpen) setIsConfirmModalOpen(false);
                else if (isSplitBillOpen) setIsSplitBillOpen(false);
                else if (isMergeModalOpen) setIsMergeModalOpen(false);
                else router.push(tableType === 'cafe' ? '/cafe' : '/');
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isSubmitting, paymentMethod, paymentAmount, remainingBalance, isConfirmModalOpen, isSplitBillOpen, router, tableType, processPayment]);

    const transactionRef = useRef<any>(null);
    useEffect(() => { 
        transactionRef.current = transaction; 
        if (transaction && (tableId || transactionId)) {
            socket.emit('billing_view_focus', { 
                tableId: Number(tableId || transaction.tableId), 
                type: tableType || (transaction.cafeTable ? 'cafe' : 'billiard'),
                transactionId: transaction.id,
                terminalId: terminalId
            });
        }
        return () => { socket.emit('billing_view_focus', { terminalId: terminalId }); };
    }, [transaction, tableId, transactionId, tableType, terminalId]);

    const handleMergePrompt = async () => {
        setIsMergeModalOpen(true);
    };

    const handleConfirmMerge = async (targetTableId: number) => {
        setIsMergeModalOpen(false);
        if (isSubmitting) return;
        setIsSubmitting(true);
        try {
            await axios.post(`/transactions/merge`, {
                sourceTableId: Number(tableId),
                targetTableId: Number(targetTableId),
                type: tableType || 'billiard',
                userId: user?.id,
                idempotencyKey: generateIdempotencyKey('merge', user?.id)
            });
            setIsSubmitting(false);
            showAlert('Berhasil', 'Billing digabung!', { variant: 'success' });
            router.push(tableType === 'cafe' ? '/cafe' : '/');
        } catch (error) {
            setIsSubmitting(false);
            showAlert('Gagal', 'Gagal menggabung meja.', { variant: 'error' });
        }
    };

    const handleHoldBill = async () => {
        const isConfirmed = await showConfirm('Simpan Billing', 'Simpan transaksi ini sebagai piutang / bon?', { confirmLabel: 'Simpan' });
        if (isConfirmed) {
            let customerName = transaction.customerName || '';
            let customerPhone = transaction.customerPhone || '';

            if (!transaction.member && !customerName) {
                customerName = window.prompt('Masukkan Nama Pelanggan:', '') || '';
            }
            
            customerPhone = window.prompt('Masukkan Nomor WhatsApp (Opsional):', customerPhone) || '';

            setIsSubmitting(true);
            try {
                await axios.post(`/transactions/${transaction.id}/hold`, { 
                    userId: user?.id, 
                    idempotencyKey: generateIdempotencyKey('hold', user?.id),
                    customerName,
                    customerPhone
                });
                
                setIsSubmitting(false);
                showAlert('Berhasil', 'Billing telah disimpan sebagai piutang.', { variant: 'success' });
                router.push('/admin/finance/debts');
            } catch (error) {
                setIsSubmitting(false);
                showAlert('Gagal', 'Gagal menyimpan billing.', { variant: 'error' });
            }
        }
    };

    const handlePrint = () => { window.print(); };

    if (loading || !transaction) return null;

    // Fix for Subtotal if showing 0
    const displaySubtotal = Number(transaction.subtotal) || (Number(transaction.grandTotal) - Number(transaction.vatAmount || 0) - Number(transaction.serviceChargeAmount || 0) + Number(transaction.discountAmount || 0));

    return (
        <>
        <div className="h-[100dvh] bg-[#F0F4F8] flex flex-col font-sans text-slate-900 overflow-hidden print:hidden selection:bg-indigo-100 italic-none">
            <main className="flex-1 overflow-y-auto overflow-x-hidden lg:overflow-hidden block lg:grid lg:grid-cols-12 bg-gradient-to-br from-slate-50 via-[#F0F4F8] to-slate-100">
                {/* 02. LEFT PANEL: ORDER DETAILS & SUMMARY */}
                <section className="col-span-12 lg:col-span-7 xl:col-span-8 flex flex-col relative h-auto lg:h-full min-h-0 lg:min-h-0 flex-shrink-0">
                    {/* COMPACT AESTHETIC TOP BAR (HANYA DI SISI KIRI — PANEL KANAN FULL HEIGHT) */}
                    <div className="px-3 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 flex items-center justify-between gap-2 flex-shrink-0">
                        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                            <button 
                                onClick={() => router.push(tableType === 'cafe' ? '/cafe' : '/')} 
                                className="group flex items-center gap-1.5 px-2.5 py-1.5 bg-white hover:bg-slate-900 text-slate-700 hover:text-white border border-slate-200/80 rounded-xl shadow-sm transition-all active:scale-95 shrink-0"
                                title="Kembali"
                            >
                                <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
                                <span className="text-[10px] font-black uppercase tracking-wider hidden sm:inline">Kembali</span>
                            </button>
                            <div className="flex items-center gap-2 min-w-0">
                                <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                                    {transaction.table?.tableName || transaction.cafeTable?.tableName || 'Order Cabinet'}
                                </h1>
                                <span className="text-indigo-600 font-black text-[9px] sm:text-[10px] bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-lg uppercase tracking-wider shrink-0">
                                    {terminalId}
                                </span>
                                <span className="hidden md:inline-flex items-center gap-1 text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                                    <Activity className="w-2.5 h-2.5 text-indigo-400" />
                                    v2.6
                                </span>
                            </div>
                        </div>

                        <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[9px] font-black uppercase tracking-wider shrink-0 transition-all ${isDisplaySync ? 'bg-white/90 border-emerald-200/80 text-emerald-700 shadow-sm' : 'bg-rose-50 border-rose-200 text-rose-600'}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${isDisplaySync ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500 animate-ping'}`}></span>
                            <span className="inline sm:hidden">{isDisplaySync ? 'Sync' : 'Offline'}</span>
                            <span className="hidden sm:inline">{isDisplaySync ? 'Display Sync' : 'Display Offline'}</span>
                        </div>
                    </div>

                    <div className="lg:flex-1 lg:overflow-y-auto px-3 pb-24 lg:pb-6 pt-1 sm:px-6 custom-scrollbar">
                        <div className="max-w-3xl mx-auto space-y-3 sm:space-y-5">
                            
                            {/* 02a. SESSION CARD: DEEP GLASS */}
                            {Number(transaction.billiardTotal) > 0 && (
                                <div className="group relative overflow-hidden bg-slate-900 rounded-xl sm:rounded-3xl p-3 sm:p-5 text-white shadow-xl shadow-indigo-900/15 flex justify-between items-center gap-3 sm:gap-5 transition-all hover:scale-[1.003]">
                                    <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/20 via-transparent to-white/5 opacity-50"></div>
                                    <div className="absolute -right-20 -top-20 w-64 h-64 bg-indigo-500/10 blur-[80px] rounded-full"></div>
                                    
                                    <div className="flex items-center gap-3 sm:gap-6 relative z-10 flex-1 min-w-0">
                                        <div className="w-9 h-9 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl bg-white/10  flex items-center justify-center border border-white/10 shadow-inner flex-shrink-0">
                                            <Timer className="w-4 h-4 sm:w-7 sm:h-7 text-indigo-300" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-[8px] sm:text-[10px] font-black text-indigo-400 uppercase tracking-[0.2em] mb-0.5 sm:mb-1.5 opacity-80">Active Service</p>
                                            <h3 className="text-[11px] sm:text-xl font-black tracking-tight leading-tight uppercase">
                                                {transaction.fareName || 'Standard'}
                                                <span className="mx-1.5 sm:mx-3 opacity-20 font-light">|</span>
                                                <span className="text-indigo-200 text-[11px] sm:text-xl">{transaction.sessionDuration}</span>
                                            </h3>
                                        </div>
                                    </div>
                                    <div className="text-right relative z-10 flex-shrink-0">
                                        <p className="text-[8px] sm:text-sm font-bold text-white/40 uppercase tracking-widest mb-0.5 sm:mb-1">Fee</p>
                                        <p className="text-base sm:text-[36px] font-black tracking-tighter tabular-nums leading-none">
                                            <span className="text-[10px] sm:text-sm opacity-40 mr-1">Rp</span>
                                            {Number(transaction.billiardTotal).toLocaleString()}
                                        </p>
                                    </div>
                                </div>
                            )}

                            {/* 02b. SUMMARY BIAYA — mobile only (ringkas di atas) */}
                            <div className="lg:hidden bg-white rounded-2xl border border-slate-200/60 overflow-hidden shadow-sm">
                                <div className="grid grid-cols-4 divide-x divide-slate-100">
                                    <div className="p-2 text-center flex flex-col justify-center">
                                        <p className="text-[7px] sm:text-[8px] font-black text-slate-400 uppercase tracking-wider mb-0.5">Subtotal</p>
                                        <p className="text-[9px] sm:text-[11px] font-black text-slate-800 tabular-nums leading-tight">Rp {((Number(transaction.billiardTotal)||0)+(Number(transaction.cafeTotal)||0)).toLocaleString()}</p>
                                    </div>
                                    <div className="p-2 text-center flex flex-col justify-center bg-rose-50/30">
                                        <p className="text-[7px] sm:text-[8px] font-black text-rose-400 uppercase tracking-wider mb-0.5">Disc</p>
                                        <p className="text-[9px] sm:text-[11px] font-black text-rose-500 tabular-nums leading-tight">-Rp {(Number(transaction.discountAmount ?? transaction.sessionTotals?.discountAmount ?? 0)).toLocaleString()}</p>
                                    </div>
                                    <div className="p-2 text-center flex flex-col justify-center">
                                        <p className="text-[7px] sm:text-[8px] font-black text-slate-400 uppercase tracking-wider mb-0.5">Tax+Svc</p>
                                        <p className="text-[9px] sm:text-[11px] font-black text-slate-800 tabular-nums leading-tight">Rp {((Number(transaction.vatAmount??0))+(Number(transaction.serviceChargeAmount??0))).toLocaleString()}</p>
                                    </div>
                                    <div className="p-2 text-center flex flex-col justify-center bg-indigo-50/50">
                                        <p className="text-[7px] sm:text-[8px] font-black text-indigo-400 uppercase tracking-wider mb-0.5">Total Bill</p>
                                        <p className="text-[9px] sm:text-[11px] font-black text-indigo-600 tabular-nums leading-tight">Rp {(Number(transaction.grandTotal??0)).toLocaleString()}</p>
                                    </div>
                                </div>
                                {Number(transaction.paidAmount??0) > 0 && (
                                    <div className="border-t border-slate-100 px-3 py-1.5 flex justify-between items-center bg-emerald-50/40">
                                        <span className="text-[8px] font-black text-emerald-500 uppercase tracking-wider">Paid</span>
                                        <span className="text-[11px] font-black text-emerald-600">Rp {Number(transaction.paidAmount??0).toLocaleString()}</span>
                                    </div>
                                )}
                                <div className="border-t-2 border-indigo-100 px-3 py-2 flex justify-between items-center bg-gradient-to-r from-indigo-50 to-white">
                                    <span className="text-[9px] font-black text-slate-500 uppercase tracking-wider italic">Tagihan Tersisa</span>
                                    <span className={`text-sm font-black tabular-nums ${remainingBalance > 0 ? 'text-slate-900' : 'text-emerald-600'}`}>
                                        Rp {remainingBalance.toLocaleString()}
                                        {remainingBalance === 0 && <span className="ml-1.5 text-emerald-500">✓</span>}
                                    </span>
                                </div>
                            </div>

                            {/* 02b. ORDER LIST: SOFT TILES */}
                            <div className="space-y-2 sm:space-y-6">
                                <div className="flex items-center gap-3 sm:gap-5 px-1">
                                    <div className="flex items-center gap-2 sm:gap-2.5">
                                        <div className="w-1.5 h-1.5 rounded-full bg-slate-300"></div>
                                        <h3 className="text-[8px] sm:text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] sm:tracking-[0.4em]">Item Pesanan</h3>
                                    </div>
                                    <div className="flex-1 h-px bg-gradient-to-r from-slate-200 to-transparent"></div>
                                    <span className="text-[8px] font-black text-slate-300 tabular-nums">{groupedItems.length} item</span>
                                </div>
                                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3 content-start">
                                    {groupedItems.map((item: any, i: number) => (
                                        <div key={i} className="flex flex-col justify-between p-2.5 sm:p-4 bg-white border border-slate-100 rounded-xl sm:rounded-3xl cursor-default h-full min-h-[90px] shadow-sm hover:shadow-md hover:border-indigo-100 transition-all">
                                            <div className="flex items-start gap-2 sm:gap-3 min-w-0 w-full mb-2">
                                                <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-lg sm:rounded-2xl bg-indigo-50 border border-indigo-100/60 flex items-center justify-center text-[11px] sm:text-xs font-black text-indigo-600 flex-shrink-0">
                                                    {Number(item.quantity)}x
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <h4 className="text-[10px] sm:text-[13px] font-black uppercase text-slate-800 leading-tight line-clamp-2">{(item.customName || item.menuItem?.name)}</h4>
                                                        {Number(item.discountAmount) > 0 && (
                                                            <span className="text-[8px] font-black px-1.5 py-0.5 bg-rose-100 text-rose-600 rounded-md">PROMO</span>
                                                        )}
                                                    </div>
                                                    <p className="text-[8px] sm:text-[10px] text-slate-400 mt-0.5 font-bold">@Rp {Number(item.priceAtOrder).toLocaleString('id-ID')}</p>
                                                </div>
                                            </div>
                                            <div className="text-right w-full mt-auto pt-2 border-t border-slate-50">
                                                {Number(item.discountAmount) > 0 ? (
                                                    <div>
                                                        <span className="text-[9px] line-through text-slate-400 font-semibold block">
                                                            Rp {(item.priceAtOrder * item.quantity).toLocaleString()}
                                                        </span>
                                                        <p className="text-[11px] sm:text-sm font-black text-rose-600 tabular-nums">
                                                            Rp {((item.priceAtOrder * item.quantity) - Number(item.discountAmount)).toLocaleString()}
                                                        </p>
                                                        <span className="text-[8px] font-black text-rose-500">
                                                            -Rp {Number(item.discountAmount).toLocaleString()}
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <p className="text-[11px] sm:text-sm font-black text-indigo-600 tabular-nums">
                                                        Rp {(item.priceAtOrder * item.quantity).toLocaleString()}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                    {groupedItems.length === 0 && (
                                        <div className="py-10 sm:py-20 flex flex-col items-center justify-center bg-white/50 border border-dashed border-slate-200 rounded-2xl sm:rounded-[2.5rem]">
                                            <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-full bg-slate-100 flex items-center justify-center mb-3 sm:mb-4 opacity-40">
                                                <Receipt className="w-6 h-6 sm:w-8 sm:h-8 text-slate-400" />
                                            </div>
                                            <p className="text-[10px] font-black text-slate-300 uppercase tracking-[0.3em]">No Items Ordered</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* 02c. LEFT FOOTER: CRYSTAL SUMMARY — Desktop only */}
                    <div className="hidden lg:block p-8 pb-12 bg-white/20  border-t border-white/40 mt-auto">
                        <div className="max-w-3xl mx-auto">
                            <div className="grid grid-cols-6 gap-6 mb-8">
                                <div className="space-y-1">
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Subtotal</p>
                                    <p className="text-sm font-black text-slate-900 tabular-nums">Rp {((Number(transaction.billiardTotal) || Number(transaction.sessionTotals?.billiardTotal) || 0) + (Number(transaction.cafeTotal) || Number(transaction.sessionTotals?.cafeTotal) || 0)).toLocaleString()}</p>
                                </div>
                                <div className="space-y-1">
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Disc</p>
                                    <p className="text-sm font-black text-rose-500 tabular-nums">Rp {(Number(transaction.discountAmount ?? transaction.sessionTotals?.discountAmount ?? 0)).toLocaleString()}</p>
                                </div>
                                <div className="space-y-1">
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Service</p>
                                    <p className="text-sm font-black text-slate-800 tabular-nums">Rp {(Number(transaction.serviceChargeAmount ?? transaction.sessionTotals?.serviceChargeAmount ?? 0)).toLocaleString()}</p>
                                </div>
                                <div className="space-y-1">
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Tax ({settings?.ppnPercentage}%)</p>
                                    <p className="text-sm font-black text-slate-800 tabular-nums">Rp {(Number(transaction.vatAmount ?? transaction.sessionTotals?.vatAmount ?? 0)).toLocaleString()}</p>
                                </div>
                                <div className="space-y-1 border-l border-slate-200 pl-6">
                                    <p className="text-[10px] font-black text-indigo-400 uppercase tracking-widest">Total Bill</p>
                                    <p className="text-sm font-black text-indigo-600 tabular-nums">Rp {(Number(transaction.grandTotal ?? transaction.sessionTotals?.grandTotal ?? transaction.sessionTotals?.total ?? 0)).toLocaleString()}</p>
                                </div>
                                <div className="space-y-1">
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Paid</p>
                                    <p className="text-sm font-black text-emerald-600 tabular-nums">Rp {(Number(transaction.paidAmount) || 0).toLocaleString()}</p>
                                </div>
                            </div>

                            <div className="flex justify-between items-center pt-6 border-t border-slate-200/50">
                                <div className="flex items-baseline gap-3">
                                    <span className="text-xs font-black text-slate-300 uppercase tracking-[0.2em] italic">Required Amount</span>
                                    <span className={`text-6xl font-black tracking-tighter leading-none tabular-nums ${remainingBalance > 0 ? 'text-slate-900' : 'text-emerald-500'}`}>
                                        <span className="text-2xl mr-2 opacity-20">Rp</span>
                                        {remainingBalance.toLocaleString()}
                                    </span>
                                </div>
                                {remainingBalance === 0 && (
                                    <div className="flex items-center gap-2 text-emerald-600">
                                        <div className="w-5 h-5 rounded-full bg-emerald-100 flex items-center justify-center">
                                            <CheckCircle2 className="w-3 h-3" />
                                        </div>
                                        <span className="text-[10px] font-black uppercase tracking-[0.2em]">Settlement Complete</span>
                                    </div>
                                )}
                                {transaction.voucherCode && Number(transaction.voucherDiscountAmount) > 0 && (
                                    <div className="text-right">
                                        <div className="bg-emerald-50/80 border border-emerald-200 p-3 rounded-2xl max-w-sm ml-auto relative overflow-hidden shadow-sm shadow-emerald-100/50">
                                            <p className="text-[11px] text-emerald-800 font-medium leading-relaxed">
                                                Voucher <span className="font-black bg-emerald-200/50 px-1.5 py-0.5 rounded uppercase">{transaction.voucherCode}</span> = <span className="font-black text-emerald-600">-Rp {(Number(transaction.voucherDiscountAmount)).toLocaleString()}</span>
                                            </p>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                    {/* Mobile Proceed to Payment Button */}
                    <div className="lg:hidden fixed bottom-0 left-0 right-0 p-4 bg-white/90  border-t border-slate-100 z-30 shadow-[0_-10px_20px_rgba(0,0,0,0.05)] pb-safe">
                        <button 
                            onClick={() => setIsMobileCheckoutOpen(true)}
                            className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-black text-[11px] uppercase tracking-widest rounded-2xl shadow-xl shadow-indigo-600/30 transition-all flex items-center justify-between px-6 group"
                        >
                            <span className="flex items-center gap-2"><Wallet className="w-4 h-4 opacity-70" /> Lanjutkan Pembayaran</span>
                            <span className="bg-white/20 px-2 py-1 rounded-lg">Rp {remainingBalance.toLocaleString()}</span>
                        </button>
                    </div>
                </section>

                {/* 03. RIGHT PANEL: GLASS COMMAND HUB (Mobile Popup) */}
                <section className={`
                    col-span-12 lg:col-span-5 xl:col-span-4 flex-col lg:h-full lg:min-h-0 border-t lg:border-t-0 lg:border-l border-white/20 overflow-hidden
                    ${isMobileCheckoutOpen ? 'fixed inset-0 z-[100] bg-slate-900 animate-in slide-in-from-bottom-4 duration-300 flex' : 'hidden lg:flex relative h-auto'}
                `}>
                    {/* Mobile Popup Header */}
                    <div className="lg:hidden flex flex-col px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] border-b border-white/10 shrink-0 relative z-50 bg-slate-900/50 ">
                        <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-xl bg-indigo-500/20 flex items-center justify-center border border-indigo-500/30">
                                    <Wallet className="w-4 h-4 text-indigo-400" />
                                </div>
                                <div>
                                    <h3 className="text-white font-black text-sm uppercase tracking-widest leading-none mb-1">Pembayaran</h3>
                                    <p className="text-indigo-300 text-[10px] font-bold tracking-widest">Remaining: Rp {remainingBalance.toLocaleString()}</p>
                                </div>
                            </div>
                            <button 
                                onClick={() => setIsMobileCheckoutOpen(false)}
                                className="p-2 bg-white/5 rounded-full hover:bg-white/20 transition-all border border-white/10"
                            >
                                <X className="w-5 h-5 text-white" />
                            </button>
                        </div>
                        {/* Mobile Mini Summary in Checkout */}
                        <div className="flex items-center justify-between bg-white/5 p-2 rounded-xl border border-white/10 ">
                            <div className="flex flex-col text-center w-1/4">
                                <span className="text-[7px] font-black text-white/40 uppercase tracking-widest mb-0.5">Subtotal</span>
                                <span className="text-[9px] font-black text-white">Rp {displaySubtotal.toLocaleString()}</span>
                            </div>
                            <div className="flex flex-col text-center w-1/4 border-l border-white/10">
                                <span className="text-[7px] font-black text-rose-400/70 uppercase tracking-widest mb-0.5">Disc</span>
                                <span className="text-[9px] font-black text-rose-400">-Rp {(Number(transaction.discountAmount ?? transaction.sessionTotals?.discountAmount ?? 0)).toLocaleString()}</span>
                            </div>
                            <div className="flex flex-col text-center w-1/4 border-l border-white/10">
                                <span className="text-[7px] font-black text-white/40 uppercase tracking-widest mb-0.5">Tax+Svc</span>
                                <span className="text-[9px] font-black text-white">Rp {((Number(transaction.vatAmount??0))+(Number(transaction.serviceChargeAmount??0))).toLocaleString()}</span>
                            </div>
                            <div className="flex flex-col text-center w-1/4 border-l border-white/10 bg-indigo-500/10 rounded-r-lg">
                                <span className="text-[7px] font-black text-indigo-300/70 uppercase tracking-widest mb-0.5">Total Bill</span>
                                <span className="text-[9px] font-black text-indigo-400">Rp {(Number(transaction.grandTotal??0)).toLocaleString()}</span>
                            </div>
                        </div>
                    </div>

                    <div className="absolute inset-0 bg-slate-900 pointer-events-none"></div>
                    <div className="absolute inset-0 bg-gradient-to-br from-indigo-900/40 via-transparent to-slate-900 pointer-events-none"></div>
                    <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-indigo-500/10 blur-[120px] rounded-full pointer-events-none -mr-40 -mt-40"></div>
                    
                    <div className="relative flex-1 min-h-0 flex flex-col justify-between">
                      <div className="flex-1 overflow-y-auto p-2.5 sm:p-3 flex flex-col gap-2 custom-scrollbar scrollbar-dark">
                        
                        {/* INPUT NOMINAL & CHANGE (ULTRA-COMPACT) */}
                        <div className="bg-white/5 rounded-xl border border-white/10 shadow-xl overflow-hidden flex flex-col group/terminal transition-all hover:bg-white/[0.07] flex-shrink-0">
                            <div className="px-2.5 py-2 border-b border-white/5 space-y-1">
                                <div className="flex justify-between items-center">
                                    <div className="flex items-center gap-1.5">
                                        <div className="w-6 h-6 rounded-md bg-indigo-500/20 flex items-center justify-center border border-indigo-400/20 flex-shrink-0">
                                            <Monitor className="w-3 h-3 text-indigo-400" />
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-[8px] font-black text-indigo-400 uppercase tracking-[0.15em]">Processor</span>
                                            <span className="text-[8px] text-white/20">•</span>
                                            <span className="text-[8px] font-bold text-white/40 uppercase tracking-wider">Active Payment</span>
                                        </div>
                                    </div>
                                    <div className="h-4 px-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-full flex items-center gap-1">
                                        <div className="w-1 h-1 rounded-full bg-emerald-400 animate-ping"></div>
                                        <span className="text-[7px] font-black text-emerald-400 uppercase tracking-widest">Live</span>
                                    </div>
                                </div>

                                <div className="flex items-baseline justify-between gap-2 pt-0.5">
                                    <span className="text-[9px] font-black text-white/30 uppercase tracking-[0.2em] shrink-0">Tendered Rp</span>
                                    <input 
                                        type="text"
                                        autoFocus
                                        value={paymentAmount ? Number(paymentAmount).toLocaleString('id-ID') : ''}
                                        onChange={(e) => {
                                            const val = e.target.value.replace(/[^0-9]/g, '');
                                            setPaymentAmount(val);
                                            if (paymentMethod === 'QRIS' && Number(val) > 0) {
                                                fetchDynamicQris(Number(val));
                                            }
                                        }}
                                        placeholder="0"
                                        className="bg-transparent text-right text-2xl sm:text-3xl font-black text-white tracking-tighter tabular-nums outline-none w-full placeholder:text-white/10 leading-none selection:bg-indigo-500/40"
                                    />
                                </div>
                            </div>

                            <div className="p-2 space-y-1.5">
                                <div className={`py-1.5 px-2.5 rounded-lg flex justify-between items-center transition-all duration-300 ${Number(paymentAmount) >= remainingBalance ? 'bg-emerald-500/10 border border-emerald-500/20' : 'bg-white/5 border border-white/5'}`}>
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="text-[8px] font-black uppercase tracking-[0.15em] text-white/40 shrink-0">{Number(paymentAmount) >= remainingBalance ? 'Change' : 'Still Due'}</span>
                                        <div className="flex items-baseline gap-1">
                                            <span className="text-[9px] font-bold text-white/30 uppercase">Rp</span>
                                            <span className={`text-base sm:text-xl font-black tabular-nums tracking-tight leading-none ${Number(paymentAmount) >= remainingBalance ? 'text-emerald-400' : 'text-white'}`}>
                                                {Math.abs(Number(paymentAmount) - remainingBalance).toLocaleString()}
                                            </span>
                                        </div>
                                    </div>
                                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all duration-500 ${Number(paymentAmount) >= remainingBalance ? 'bg-emerald-500 shadow-md shadow-emerald-500/20' : 'bg-white/5'} flex-shrink-0`}>
                                        {Number(paymentAmount) >= remainingBalance ? <CheckCircle2 className="w-3.5 h-3.5 text-white" /> : <Calculator className="w-3.5 h-3.5 text-white/25" />}
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-1.5">
                                    <button onClick={() => {
                                        const amtStr = remainingBalance.toString();
                                        setPaymentAmount(amtStr);
                                        if (paymentMethod === 'QRIS' && Number(amtStr) > 0) {
                                            fetchDynamicQris(Number(amtStr));
                                        }
                                    }} className="h-7 sm:h-8 bg-white/5 border border-white/10 text-white text-[8px] sm:text-[9px] font-extrabold rounded-lg uppercase tracking-[0.12em] hover:bg-white/10 hover:border-white/20 transition-all active:scale-95 flex items-center justify-center gap-1">
                                        <MousePointer2 className="w-2.5 h-2.5 text-indigo-400" /> Exact Change
                                    </button>
                                    <button onClick={() => setPaymentAmount((Math.ceil(remainingBalance/10000)*10000).toString())} className="h-7 sm:h-8 bg-white/5 border border-white/10 text-white text-[8px] sm:text-[9px] font-extrabold rounded-lg uppercase tracking-[0.12em] hover:bg-white/10 hover:border-white/20 transition-all active:scale-95 flex items-center justify-center gap-1">
                                        <Zap className="w-2.5 h-2.5 text-indigo-400" /> Round Up
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* QUICK ACTIONS (1 BARIS RINGKAS) */}
                        <div className="grid grid-cols-4 gap-1.5 flex-shrink-0">
                            <button onClick={() => setIsSplitBillOpen(true)} className="h-8 bg-indigo-500 text-white rounded-lg flex items-center justify-center gap-1 hover:bg-indigo-400 active:scale-95 transition-all shadow-md shadow-indigo-500/20 border-b-2 border-indigo-700 group">
                                <Zap className="w-3 h-3 group-hover:scale-110 transition-transform" />
                                <span className="text-[8px] font-black uppercase tracking-wider">Split</span>
                            </button>
                            <button onClick={handleMergePrompt} className="h-8 bg-white/5 border border-white/10 text-white rounded-lg flex items-center justify-center gap-1 hover:bg-white/10 active:scale-95 transition-all group">
                                <ChevronRight className="w-3 h-3 rotate-90 text-indigo-400" />
                                <span className="text-[8px] font-black uppercase tracking-wider">Merge</span>
                            </button>
                            <button onClick={handleHoldBill} className="h-8 bg-white/5 border border-white/10 text-white rounded-lg flex items-center justify-center gap-1 hover:bg-white/10 active:scale-95 transition-all group">
                                <Coins className="w-3 h-3 text-indigo-400" />
                                <span className="text-[8px] font-black uppercase tracking-wider">Hold</span>
                            </button>
                            <button onClick={handlePrint} className="h-8 bg-white/5 border border-white/10 text-white rounded-lg flex items-center justify-center gap-1 hover:bg-white/10 active:scale-95 transition-all group">
                                <Printer className="w-3 h-3 text-indigo-400" />
                                <span className="text-[8px] font-black uppercase tracking-wider">Print</span>
                            </button>
                        </div>

                        {/* VOUCHER INPUT */}
                        <div className="bg-white/5 px-2.5 py-2 rounded-xl border border-white/10 flex flex-col gap-1 flex-shrink-0">
                            <div className="flex gap-1.5 items-center">
                                <span className="text-[8px] font-black text-white/40 uppercase tracking-wider flex items-center gap-1 shrink-0"><ReceiptIcon className="w-3 h-3" /> Voucher</span>
                                {transaction?.voucherCode ? (
                                    <>
                                        <div className="flex-1 bg-indigo-500/10 border border-indigo-500/20 rounded-md px-2 py-1 flex items-center justify-between">
                                            <span className="text-[11px] font-black text-indigo-400 uppercase tracking-widest">{transaction.voucherCode}</span>
                                            <span className="text-[8px] font-bold text-indigo-300">Aktif</span>
                                        </div>
                                        <button onClick={handleRemoveVoucher} className="px-2 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/20 rounded-md font-bold text-[8px] tracking-wider uppercase transition-all active:scale-95 flex items-center gap-0.5">
                                            <X className="w-3 h-3" /> Batal
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <input type="text" placeholder="Ketik kode..." value={voucherCodeInput} onChange={(e) => setVoucherCodeInput(e.target.value.toUpperCase())} className="flex-1 min-w-0 bg-black/20 border border-white/10 rounded-md px-2 py-1 text-[11px] font-black text-yellow-400 uppercase tracking-widest placeholder:text-white/20 outline-none focus:border-indigo-500" />
                                        <button onClick={handleApplyVoucher} disabled={isApplyingVoucher || !voucherCodeInput.trim()} className={`px-2.5 py-1 rounded-md font-bold text-[8px] tracking-wider uppercase transition-all shrink-0 ${isApplyingVoucher || !voucherCodeInput.trim() ? 'bg-white/5 text-white/20 cursor-not-allowed' : 'bg-indigo-600 text-white hover:bg-indigo-500 active:scale-95'}`}>
                                            {isApplyingVoucher ? '...' : 'Terapkan'}
                                        </button>
                                    </>
                                )}
                            </div>
                            {transaction?.cashbackEarned > 0 && (
                                <div className="text-[8px] font-bold text-emerald-400 bg-emerald-400/10 p-1 rounded-md text-center flex items-center justify-center gap-1">
                                    <Sparkles className="w-3 h-3" /> Cashback Rp {Number(transaction.cashbackEarned).toLocaleString()} setelah lunas!
                                </div>
                            )}
                        </div>

                        {/* PAYMENT METHODS (FLEKSIBEL & SELALU PADAT SESUAI JUMLAH METODE) */}
                        {(() => {
                            const paymentMethods = Array.from(
                                new Set([
                                    ...(settings?.availablePaymentMethods || ['CASH', 'QRIS', 'BCA', 'BNI', 'BRI', 'DANA', 'OVO', 'GOPAY']),
                                    'MEMBERSHIP',
                                ])
                            );
                            const gridColsClass =
                                paymentMethods.length === 1
                                    ? 'grid-cols-1'
                                    : paymentMethods.length <= 4
                                        ? 'grid-cols-2'
                                        : 'grid-cols-3';
                            const btnHeightClass =
                                paymentMethods.length <= 4 ? 'h-11' : 'h-9 sm:h-10';

                            return (
                                <div className="bg-white/5 p-2.5 rounded-xl border border-white/10 flex flex-col gap-2 flex-shrink-0">
                                    <div className="flex items-center gap-2 justify-center">
                                        <div className="w-4 h-px bg-gradient-to-r from-transparent to-white/15"></div>
                                        <h3 className="text-[8px] font-black text-white/40 uppercase tracking-[0.3em]">Payment Cluster</h3>
                                        <div className="w-4 h-px bg-gradient-to-l from-transparent to-white/15"></div>
                                    </div>
                                    <div className={`grid ${gridColsClass} gap-1.5`}>
                                        {paymentMethods.map((m: string) => {
                                            const isSelected = paymentMethod === m.toUpperCase();
                                            const isQrisLoading = isSelected && m.toUpperCase() === 'QRIS' && qrisLoading;
                                            return (
                                                <button 
                                                    key={m} 
                                                    onClick={() => handleSelectPaymentMethod(m)} 
                                                    className={`group relative ${btnHeightClass} rounded-lg flex items-center justify-center transition-all border ${isSelected ? 'bg-indigo-600 border-indigo-400 text-white shadow-lg shadow-indigo-500/40 scale-[1.02] z-10' : 'bg-white/5 border-white/5 text-white/50 hover:border-white/20 hover:text-white hover:bg-white/10'}`}
                                                >
                                                    {isSelected && <div className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-white rounded-full flex items-center justify-center shadow-lg"><div className="w-1 h-1 bg-indigo-600 rounded-full animate-pulse"></div></div>}
                                                    {isQrisLoading ? (
                                                        <div className="flex items-center gap-1 text-[8px] font-black uppercase tracking-wider text-indigo-200">
                                                            <Loader2 className="w-3 h-3 animate-spin" />
                                                            <span>QR...</span>
                                                        </div>
                                                    ) : (
                                                        <span className="text-[8px] sm:text-[9px] font-black uppercase tracking-wider truncate px-1">{m}</span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })()}
                        {/* QUICK CASH & NUMPAD (MENGISI CELAH SECARA FUNGSIONAL & RESPONSIF) */}
                        <div className="bg-white/5 p-2 rounded-xl border border-white/10 flex flex-col gap-1.5 flex-1 min-h-[140px]">
                            <div className="grid grid-cols-4 gap-1.5 flex-shrink-0">
                                {[20000, 50000, 100000, 200000].map((nominal) => (
                                    <button
                                        key={nominal}
                                        type="button"
                                        onClick={() => {
                                            const amtStr = String(nominal);
                                            setPaymentAmount(amtStr);
                                            if (paymentMethod === 'QRIS') fetchDynamicQris(nominal);
                                        }}
                                        className="h-7 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-400/20 text-indigo-200 text-[9px] font-black tracking-wider transition-all active:scale-95"
                                    >
                                        {nominal / 1000}K
                                    </button>
                                ))}
                            </div>
                            <div className="grid grid-cols-3 gap-1.5 flex-1">
                                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((key) => (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => {
                                            let next = paymentAmount || '';
                                            if (key === 'C') {
                                                next = '';
                                            } else if (key === '⌫') {
                                                next = next.slice(0, -1);
                                            } else {
                                                next = (next === '0' ? '' : next) + key;
                                            }
                                            setPaymentAmount(next);
                                            if (paymentMethod === 'QRIS' && Number(next) > 0) {
                                                fetchDynamicQris(Number(next));
                                            }
                                        }}
                                        className={`min-h-[30px] rounded-lg font-black text-xs sm:text-sm transition-all active:scale-95 flex items-center justify-center border ${
                                            key === 'C'
                                                ? 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/20 text-rose-300'
                                                : key === '⌫'
                                                    ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/20 text-amber-300'
                                                    : 'bg-white/[0.06] hover:bg-white/15 border-white/10 text-white'
                                        }`}
                                    >
                                        {key}
                                    </button>
                                ))}
                            </div>
                        </div>
                      </div>

                      {/* PINNED BOTTOM ACTION AREA — SELALU TERLIHAT TANPA SCROLL */}
                      <div className="flex-shrink-0 px-2.5 sm:px-3 pb-2.5 pt-2 border-t border-white/10 bg-slate-950/70 backdrop-blur-md space-y-1.5">
                            {/* RATING STATUS INDICATOR */}
                            <div className={`py-1.5 px-2.5 rounded-lg border flex flex-col items-center justify-center gap-1 ${customerRatingStatus === 'SUBMITTED' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-amber-500/10 border-amber-500/20 text-amber-400 animate-pulse'}`}>
                                {customerRatingStatus === 'SUBMITTED' ? (
                                    <>
                                        <div className="flex items-center gap-1.5">
                                            <CheckCircle2 className="w-3.5 h-3.5" /> 
                                            <span className="text-[9px] font-black uppercase tracking-widest">Customer Sudah Menilai</span>
                                        </div>
                                        {customerRatings && (
                                            <div className="flex flex-col gap-1">
                                                <div className="flex items-center justify-center gap-4 text-slate-300">
                                                    <div className="flex items-center gap-1">
                                                        <span className="text-[8px] font-bold uppercase tracking-wider">Waiter</span>
                                                        <div className="flex gap-0.5">
                                                            {[1, 2, 3, 4, 5].map((star) => (
                                                                <svg key={star} className={`w-3 h-3 ${star <= customerRatings.waiter ? 'text-yellow-400 fill-yellow-400' : 'text-slate-600/50 fill-slate-600/20'}`} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
                                                            ))}
                                                        </div>
                                                    </div>
                                                    <div className="w-px h-3.5 bg-emerald-500/20"></div>
                                                    <div className="flex items-center gap-1">
                                                        <span className="text-[8px] font-bold uppercase tracking-wider">Kasir</span>
                                                        <div className="flex gap-0.5">
                                                            {[1, 2, 3, 4, 5].map((star) => (
                                                                <svg key={star} className={`w-3 h-3 ${star <= customerRatings.kasir ? 'text-yellow-400 fill-yellow-400' : 'text-slate-600/50 fill-slate-600/20'}`} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </div>
                                                {customerMessage && (
                                                    <div className="text-[9px] text-center italic text-emerald-200 bg-emerald-900/20 px-2 py-0.5 rounded border border-emerald-500/10">
                                                        "{customerMessage}"
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </>
                                ) : (
                                    <span className="text-[9px] font-black uppercase tracking-widest">⌛ Menunggu Penilaian Customer...</span>
                                )}
                            </div>

                            {/* LUNASKAN BUTTON */}
                            {(() => {
                                const isQrisWaiting = paymentMethod === 'QRIS' && remainingBalance > 0;
                                const isButtonDisabled = isSubmitting || (remainingBalance > 0 && (!paymentMethod || Number(paymentAmount) < remainingBalance));

                                return (
                                    <div className="space-y-1">
                                        <button
                                            onClick={() => {
                                                if (remainingBalance === 0) {
                                                    if (transaction.status === 'PAID' || transaction.status === 'COMPLETED') {
                                                        handlePaymentDone();
                                                    } else {
                                                        processPayment();
                                                    }
                                                } else {
                                                    setIsConfirmModalOpen(true);
                                                }
                                            }}
                                            disabled={isButtonDisabled}
                                            className={`w-full group relative overflow-hidden h-12 rounded-xl font-black transition-all duration-300 ${
                                                isButtonDisabled
                                                ? 'bg-white/5 text-white/10 border border-white/5 cursor-not-allowed grayscale'
                                                : isQrisWaiting
                                                ? 'bg-gradient-to-r from-indigo-600 via-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-500/30 hover:shadow-indigo-500/50 active:scale-[0.99]'
                                                : 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-500/30 hover:shadow-emerald-500/50 active:scale-[0.99]'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between px-3 sm:px-4 relative z-10">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-300 ${
                                                        isButtonDisabled ? 'bg-white/5' : 'bg-white/20'
                                                    }`}>
                                                        {isQrisWaiting ? (
                                                            <QrCode className="w-4 h-4 text-white animate-pulse" />
                                                        ) : (
                                                            <ShieldCheck className={`w-4 h-4 ${remainingBalance === 0 || (paymentMethod && remainingBalance > 0 && Number(paymentAmount) >= remainingBalance) ? 'animate-pulse text-white' : 'text-white/20'}`} />
                                                        )}
                                                    </div>
                                                    <div className="text-left min-w-0">
                                                        <span className="block text-[7.5px] sm:text-[8px] font-black uppercase tracking-[0.18em] opacity-80 truncate">
                                                            {isQrisWaiting ? 'AUTO-WEBHOOK AKTIF • BISA MANUAL' : remainingBalance === 0 ? 'Verified Paid' : !paymentMethod ? 'Tanyakan ke Customer' : `Metode: ${paymentMethod}`}
                                                        </span>
                                                        <span className="text-sm sm:text-base font-black tracking-tight leading-none uppercase truncate block">
                                                            {isQrisWaiting ? 'LUNASKAN QRIS (MANUAL)' : remainingBalance === 0 ? 'SELESAIKAN MEJA' : !paymentMethod ? 'PILIH METODE BAYAR' : 'LUNASKAN'}
                                                        </span>
                                                    </div>
                                                </div>
                                                {isQrisWaiting ? (
                                                    <div className="flex items-center px-2 py-0.5 bg-white/20 border border-white/30 rounded-md text-[8px] font-black text-white uppercase tracking-widest shrink-0">
                                                        BYPASS
                                                    </div>
                                                ) : (
                                                    <ChevronRight className="w-5 h-5 opacity-40 group-hover:translate-x-1 transition-transform shrink-0" />
                                                )}
                                            </div>
                                            <div className="absolute inset-0 bg-gradient-to-r from-white/10 to-transparent translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-1000 ease-in-out"></div>
                                        </button>

                                        {isQrisWaiting && (
                                            <p className="text-[8.5px] text-center text-indigo-300/75 font-medium leading-tight">
                                                💡 Jika HP webhook offline, klik tombol di atas untuk lunaskan manual.
                                            </p>
                                        )}
                                    </div>
                                );
                            })()}
                      </div>
                    </div>
                </section>
            </main>
            

            <style jsx global>{`
                .custom-scrollbar::-webkit-scrollbar { width: 5px; }
                .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
                .custom-scrollbar::-webkit-scrollbar-thumb { background: #E2E8F0; border-radius: 20px; }
                .scrollbar-dark::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); }
                .scrollbar-dark::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,0.2); }
                @keyframes shimmer { 0% { transform: translateX(-100%); } 100% { transform: translateX(100%); } }
                .animate-shimmer { animation: shimmer 2s infinite linear; }
            `}</style>

            <PaymentConfirmationModal
                isOpen={isConfirmModalOpen}
                onClose={() => { if (!isPaymentSuccess) setIsConfirmModalOpen(false); }}
                onConfirm={processPayment}
                onPrint={handlePrint}
                onDone={handlePaymentDone}
                isPaid={isPaymentSuccess}
                isLoading={isSubmitting}
                transaction={transaction}
                settings={settings}
                customerRatingStatus={customerRatingStatus}
                data={lastPaymentInfo || {
                    total: remainingBalance,
                    method: paymentMethod,
                    payAmount: Number(paymentAmount || 0),
                    change: Math.max(0, Number(paymentAmount || 0) - remainingBalance)
                }}
            />

            <MergeModal
                isOpen={isMergeModalOpen}
                onClose={() => setIsMergeModalOpen(false)}
                onMerge={handleConfirmMerge}
                sourceTableId={Number(tableId)}
                tableType={(tableType as 'billiard' | 'cafe') || 'billiard'}
            />

            {isSplitBillOpen && (
                <SplitBillDashboard
                    transaction={transaction}
                    settings={settings}
                    initialSelectedItems={selectedItems}
                    onPaymentSuccess={(updatedTx) => { if (updatedTx) setTransaction(updatedTx); else fetchTransaction(); }}
                    onClose={() => setIsSplitBillOpen(false)}
                />
            )}

            {/* FLOATING NON-BLOCKING TOAST (PRINT HIDDEN - TIDAK MENUTUPI STRUK / TIDAK MEMERLUKAN KLIK OK) */}
            {webhookToast && (
                <div className="fixed top-6 right-6 z-[99999] print:hidden max-w-md w-full animate-in slide-in-from-top-4 fade-in duration-300 pointer-events-auto">
                    <div className="bg-gradient-to-r from-emerald-600 via-teal-700 to-emerald-800 text-white p-4 rounded-2xl shadow-2xl border border-emerald-400/30 flex items-center gap-4">
                        <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center shrink-0 shadow-inner">
                            <CheckCircle2 className="w-7 h-7 text-white animate-bounce" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                                <span className="text-[9px] font-black uppercase tracking-widest bg-white/20 px-2 py-0.5 rounded-full">
                                    MUTASI DITERIMA
                                </span>
                                {webhookToast.invoiceNumber && (
                                    <span className="text-[10px] text-emerald-200 font-mono">
                                        {webhookToast.invoiceNumber}
                                    </span>
                                )}
                            </div>
                            <h4 className="text-base font-black truncate mt-1">
                                Rp {webhookToast.amount.toLocaleString('id-ID')} via {webhookToast.source}
                            </h4>
                            <p className="text-[11px] text-emerald-100 font-medium">
                                Transaksi lunas otomatis. Invoice sedang dicetak...
                            </p>
                        </div>
                        <button 
                            onClick={() => setWebhookToast(null)} 
                            className="p-1 hover:bg-white/10 rounded-lg text-white/70 hover:text-white"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>
            )}

        </div>



        {/* MODAL PEMBAYARAN DITERIMA (GAMBAR 3) DENGAN TOMBOL OK DAN CETAK */}
        {paymentSuccessModal && (
            <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm print:hidden overscroll-contain animate-in fade-in duration-200">
                <div className="bg-white rounded-3xl shadow-2xl max-w-sm w-full p-6 sm:p-8 text-center animate-in zoom-in-95 duration-200 border border-slate-100 relative">
                    <div className="flex justify-center mb-4">
                        <div className="p-3.5 rounded-full bg-emerald-50 text-emerald-500 shadow-inner">
                            <CheckCircle2 className="w-12 h-12" />
                        </div>
                    </div>

                    <h3 className="text-xl sm:text-2xl font-black text-slate-800 mb-2 leading-tight">
                        Pembayaran Diterima
                    </h3>

                    <p className="text-slate-500 text-sm font-medium leading-relaxed mb-6">
                        Pembayaran Rp {Number(paymentSuccessModal.amount || 0).toLocaleString('id-ID')} diterima via {paymentSuccessModal.source}!
                    </p>

                    <div className="flex flex-col gap-2.5">
                        {/* TOMBOL OK */}
                        <button
                            onClick={handleModalDone}
                            className="w-full py-3.5 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-black text-sm shadow-lg shadow-emerald-600/30 transition-all uppercase tracking-wider"
                        >
                            OK
                        </button>

                        {/* TOMBOL CETAK DI BAWAH TOMBOL OK */}
                        <button
                            onClick={handleModalPrintAndDone}
                            className="w-full py-3 px-5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 active:scale-95 font-black text-xs border border-slate-200 flex items-center justify-center gap-2 transition-all uppercase tracking-wider shadow-sm"
                        >
                            <Printer className="w-4 h-4 text-slate-600" />
                            <span>CETAK INVOICE / STRUK</span>
                        </button>
                    </div>
                </div>
            </div>
        )}

        {/* PRINT ONLY SECTION - Located outside the main h-screen to avoid layout shifts */}
        <div id="printable-invoice" className="hidden print:block font-mono text-[10px]">
            <ThermalReceipt 
                tx={transaction} 
                settings={settings} 
                paymentMethodOverride={paymentMethod}
                cashierName={user?.name ? `${user?.name}${activeShift?.shiftName ? ` (${activeShift.shiftName})` : ''}` : (activeShift?.shiftName || 'ADMIN')}
            />
        </div>
    </>
    );
}

export default function BillingPage() {
    return (
        <Suspense fallback={<div className="h-screen bg-slate-50 flex items-center justify-center animate-pulse text-[9px] font-black text-slate-400 tracking-widest italic">PREPARING...</div>}>
            <BillingContent />
        </Suspense>
    );
}
