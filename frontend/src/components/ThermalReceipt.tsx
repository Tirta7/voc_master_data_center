'use client';

import React from 'react';
import { QRCodeSVG } from 'qrcode.react';

interface ThermalReceiptProps {
    tx: any;
    settings: any;
    isTemporary?: boolean;
    cashierName?: string;
    selectedItemIds?: number[];
    isReprint?: boolean;
    paymentMethodOverride?: string;
}

const fmt = (n: number) => Math.round(n).toLocaleString('id-ID');

export default function ThermalReceipt({ tx, settings, isTemporary, cashierName, selectedItemIds, isReprint, paymentMethodOverride }: ThermalReceiptProps) {
    if (!tx || !settings) return null;

    const isBirthday = (birthDateStr: any, targetDateStr: any) => {
        if (!birthDateStr) return false;
        const birth = new Date(birthDateStr);
        const target = targetDateStr ? new Date(targetDateStr) : new Date();
        return birth.getDate() === target.getDate() && birth.getMonth() === target.getMonth();
    };

    const isBirthdayToday = tx.member?.birthDate && isBirthday(tx.member.birthDate, tx.createdAt);
    const birthdayPct = Number(tx.member?.tier?.birthdayDiscountPct || 0);
    const useBirthdayDiscount = isBirthdayToday && birthdayPct > 0;

    // Headers from settings
    const bizName = (settings.invoiceBusinessName || settings.businessName || 'PENTAGON').toUpperCase();
    const bizAddress = (settings.invoiceAddress || settings.address || 'Jakarta').toUpperCase();
    const bizContact = settings.invoiceContact || settings.contact;
    const bizSocmed = settings.invoiceSocialMedia || settings.socialMediaLink;

    // 1. Filter out CANCELLED orders
    const rawItems = (tx.orderItems || []).filter((i: any) => i.status?.toUpperCase() !== 'CANCELLED' && i.status?.toUpperCase() !== 'CANCEL_REQUESTED');

    // 2. Determine which items to show
    let items = rawItems;
    let isSubset = false;

    // Totals Calculation - PRIORITIZE SESSION TOTALS FOR ACCURATE BILL DISPLAY
    const sessionTotals = (tx as any).sessionTotals || {};

    let currentBilliardPortion = (sessionTotals.billiardTotal !== undefined)
        ? Number(sessionTotals.billiardTotal)
        : Number(tx.billiardTotal || 0);

    // 🛡️ Sanitize OPEN table billingDetails to prevent double counting partial 60m slot vs final summary
    let effectiveBillingDetails: any[] = Array.isArray(tx.billingDetails) ? [...tx.billingDetails] : [];
    if (tx.sessionType === 'open' && effectiveBillingDetails.length > 1) {
        const summaryEntry = effectiveBillingDetails.find(
            (d: any) =>
                Number(d.duration) >= 60 &&
                (d.title === tx.fareName ||
                    d.title?.includes('PAKET') ||
                    d.title?.includes('Open Table') ||
                    d.title?.includes('REGULER'))
        );
        const slotEntries = effectiveBillingDetails.filter(
            (d: any) => d.title?.includes(':') || d.title?.includes('-')
        );
        if (summaryEntry && slotEntries.length > 0) {
            const slotDuration = slotEntries.reduce(
                (s: number, x: any) => s + Number(x.duration || 0),
                0
            );
            if (Number(summaryEntry.duration) >= slotDuration) {
                effectiveBillingDetails = [summaryEntry];
            } else {
                effectiveBillingDetails = slotEntries;
            }
        }
    }

    const wasSanitized = effectiveBillingDetails.length < (Array.isArray(tx.billingDetails) ? tx.billingDetails.length : 0);

    // Fallback/Force-sync: Use segments if they sum to more than the reported total (ensures consistency for multi-day sessions)
    const segmentsSum = effectiveBillingDetails.reduce((sum: number, seg: any) => sum + (Number(seg.subtotal || seg.amount || 0)), 0);
    if (tx.sessionType === 'open' && segmentsSum > 0) {
        currentBilliardPortion = segmentsSum;
    } else if (segmentsSum > currentBilliardPortion) {
        currentBilliardPortion = segmentsSum;
    }

    if (isReprint) {
        items = rawItems;
        isSubset = false;
    } else if (selectedItemIds && selectedItemIds.length > 0) {
        // Case A: Explicit Partial Selection
        items = rawItems.filter((i: any) => selectedItemIds.includes(i.id));
        currentBilliardPortion = 0;
        isSubset = true;
    } else {
        items = rawItems;
        isSubset = false;
    }

    // ─── MEMBERSHIP BILLIARD PRE-PAID DETECTION ────────────────────────────
    // Check if billiard was already paid via member wallet (auto-debit at session start or stop)
    const groups: Record<string, any[]> = {};
    const bundleChildren: Record<string, any[]> = {};
    const topLevelItems: any[] = [];

    // 1. Separate bundle children from top-level items (Headers or Standalone)
    items.forEach((item: any) => {
        const isChild = !!item.bundleGroupId && Number(item.priceAtOrder || 0) === 0;
        if (isChild) {
            const gid = item.bundleGroupId as string;
            if (!bundleChildren[gid]) bundleChildren[gid] = [];
            bundleChildren[gid].push(item);
        } else {
            topLevelItems.push(item);
        }
    });

    // 2. Group only top-level items by category
    topLevelItems.forEach((item: any) => {
        let groupName = 'LAIN-LAIN';
        if (item.bundleGroupId) {
            groupName = 'PROMO';
        } else if (Number(item.priceAtOrder || 0) === 0) {
            groupName = 'PROMO / BONUS';
        } else {
            const rawCat = item.menuItem?.category;
            if (typeof rawCat === 'object' && rawCat?.name) {
                groupName = rawCat.name;
            } else if (typeof rawCat === 'string' && rawCat) {
                groupName = rawCat;
            }
        }

        const target = groupName.toUpperCase();
        if (!groups[target]) groups[target] = [];
        groups[target].push(item);
    });

    // CALCULATE DERIVED TOTALS FROM RENDERED ITEMS
    const itemsSubtotal = items.reduce((sum: number, i: any) => sum + (Number(i.priceAtOrder || 0) * Number(i.quantity || 0)), 0);

    const getCategoryDiscount = (cfg: any, catName: string) => {
        const categoryUpper = String(catName || 'LAINNYA').trim().toUpperCase();
        let matchedPercent = 0;
        let found = false;
        const configEntries = Object.entries(cfg).sort((a, b) => b[0].length - a[0].length);

        // 1. Exact or bidirectional prefix match
        for (const [k, v] of configEntries) {
            const keyUpper = k.trim().toUpperCase();
            if (keyUpper === categoryUpper || categoryUpper.startsWith(keyUpper) || keyUpper.startsWith(categoryUpper)) {
                matchedPercent = Number(v) || 0;
                found = true;
                break;
            }
        }

        // 2. Fallbacks for common keywords
        if (!found || matchedPercent === 0) {
            if (categoryUpper.includes('MAKAN') || categoryUpper.includes('FOOD')) {
                matchedPercent = Number(cfg.food ?? cfg.other ?? 0);
            } else if (categoryUpper.includes('MINUM') || categoryUpper.includes('DRINK') || categoryUpper.includes('BEVERAGE')) {
                matchedPercent = Number(cfg.drink ?? cfg.other ?? 0);
            } else {
                matchedPercent = Number(cfg.other || 0);
            }
        }
        return matchedPercent;
    };

    // Calculate Total Potential Session Discount (for footers)
    let sessionTotalDiscount = 0;
    if (tx.member?.tier?.discountConfig) {
        const cfg = tx.member.tier.discountConfig as any;

        // 1. Billiard Discount
        const billiardDiscPercent = useBirthdayDiscount
            ? birthdayPct
            : Number(cfg.billiardOpen || cfg.billiardPackage || 0);
        sessionTotalDiscount += Math.round(currentBilliardPortion * (billiardDiscPercent / 100));

        // 2. Cafe Discounts (all items in session)
        items.forEach((item: any) => {
            // Priority: Use pre-calculated discount from backend
            if (Number(item.discountAmount) > 0) {
                sessionTotalDiscount += Number(item.discountAmount);
            } else {
                // Fallback: Dynamic calculation for legacy items or pending orders
                const catName = typeof item.menuItem?.category === 'object' ? item.menuItem?.category?.name : item.menuItem?.category;
                const percent = useBirthdayDiscount
                    ? birthdayPct
                    : getCategoryDiscount(cfg, catName);
                sessionTotalDiscount += Math.round((Number(item.priceAtOrder || 0) * Number(item.quantity || 0)) * (percent / 100));
            }
        });
    } else {
        // Walk-in / non-member: calculate item-level discounts (Harga Coret / Promo Item)
        items.forEach((item: any) => {
            if (Number(item.discountAmount) > 0) {
                sessionTotalDiscount += Number(item.discountAmount);
            }
        });
    }

    // Subtotal (Original price before discounts)
    const itemsSubtotalRaw = items.reduce((sum: number, i: any) => sum + (Number(i.priceAtOrder || 0) * Number(i.quantity || 0)), 0);
    const subtotal = (sessionTotals.billiardTotal !== undefined && !wasSanitized)
        ? (Number(sessionTotals.billiardTotal) + itemsSubtotalRaw)
        : (itemsSubtotal + currentBilliardPortion);

    const totalDiscount = (sessionTotals.discountAmount !== undefined && Number(sessionTotals.discountAmount) > 0)
        ? Number(sessionTotals.discountAmount)
        : (isSubset ? sessionTotalDiscount : Number(tx.discountAmount || sessionTotalDiscount));

    const discountedSubtotal = Math.max(0, subtotal - totalDiscount);

    const scAmount = (sessionTotals.serviceChargeAmount !== undefined && !wasSanitized)
        ? Number(sessionTotals.serviceChargeAmount)
        : (isSubset || wasSanitized ? Math.round(discountedSubtotal * (Number(settings.serviceChargePercentage || 0) / 100)) : Number(tx.serviceChargeAmount || 0));

    const taxAmount = (sessionTotals.vatAmount !== undefined && !wasSanitized)
        ? Number(sessionTotals.vatAmount)
        : (isSubset || wasSanitized ? Math.round((discountedSubtotal + scAmount) * (Number(settings.ppnPercentage || 0) / 100)) : Number(tx.vatAmount || 0));

    const rawTotal = discountedSubtotal + scAmount + taxAmount;
    const kelipatan = Math.max(1, Number(settings.roundingKelipatan || 1));
    const grandTotal = (sessionTotals.grandTotal !== undefined && !wasSanitized)
        ? Number(sessionTotals.grandTotal)
        : (isSubset || wasSanitized ? (Math.ceil(rawTotal / kelipatan) * kelipatan) : Number(tx.grandTotal || 0));

    const vchDisc = Number(tx.voucherDiscountAmount || 0);
    let originalGrandTotal = grandTotal;
    if (tx.voucherCode && vchDisc > 0) {
        const originalDiscVal = Math.max(0, totalDiscount - vchDisc);
        const originalDiscountedSubtotal = Math.max(0, subtotal - originalDiscVal);
        const scPercent = Number(settings.serviceChargePercentage || 0) / 100;
        const vatPercent = Number(settings.ppnPercentage || 0) / 100;
        
        const originalScAmount = Math.round(originalDiscountedSubtotal * scPercent);
        const originalTaxAmount = Math.round((originalDiscountedSubtotal + originalScAmount) * vatPercent);
        const originalRawTotal = originalDiscountedSubtotal + originalScAmount + originalTaxAmount;
        const originalKelipatan = Math.max(1, Number(settings.roundingKelipatan || 1));
        originalGrandTotal = Math.ceil(originalRawTotal / originalKelipatan) * originalKelipatan;
    }

    const rounding = (sessionTotals.roundingAmount !== undefined && !wasSanitized)
        ? Number(sessionTotals.roundingAmount)
        : (isSubset || wasSanitized ? (grandTotal - rawTotal) : Number(tx.roundingAmount || 0));

    const paid = isSubset || wasSanitized ? grandTotal : Number(tx.paidAmount || 0);
    const latestPmtRecord = (tx.paymentDetails && tx.paymentDetails?.length > 0) ? tx.paymentDetails[tx.paymentDetails.length - 1] : null;
    const method = paymentMethodOverride || ((isSubset && latestPmtRecord) ? latestPmtRecord.method : (isReprint ? (tx.paymentDetails?.[(tx.paymentDetails?.length || 0) - 1]?.method || 'TUNAI') : (tx.paymentDetails?.[0]?.method || (tx.payments?.[0]?.paymentMethod) || 'TUNAI')));

    const tDate = new Date(tx.updatedAt || tx.createdAt).toLocaleDateString('id-ID', { year: '2-digit', month: '2-digit', day: '2-digit' });
    const tTime = new Date(tx.updatedAt || tx.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }).replace(':', '.');

    // Detect if this session is self-service QRIS
    const isSelfService = Boolean(
        tx.billingDetails?.selfService ||
        tx.remarks?.includes('[SELF-SERVICE QRIS]') ||
        (Array.isArray(tx.paymentDetails) && tx.paymentDetails.some((p: any) => p?.selfService || (p?.note || '').toLowerCase().includes('qris mandiri') || (p?.note || '').toLowerCase().includes('self-service'))) ||
        (Array.isArray(tx.billingDetails) && tx.billingDetails.some((b: any) => b?.selfService))
    );

    // Deteksi Kasir & Waiter secara dinamis berdasarkan role akun masing-masing (tanpa hardcode)
    const getRoleName = (u: any) => String(u?.role?.name || u?.role || '').toUpperCase();
    const isWaiterRole = (u: any) => {
        const r = getRoleName(u);
        return r.includes('WAITER') || r.includes('SERVER') || r.includes('PELAYAN');
    };
    const isCashierRole = (u: any) => {
        const r = getRoleName(u);
        return r.includes('KASIR') || r.includes('CASHIER') || r.includes('ADMIN') || r.includes('MANAGER') || r.includes('OWNER');
    };

    const latestPaymentUser = Array.isArray(tx.payments) && tx.payments.length > 0
        ? tx.payments[tx.payments.length - 1]?.createdBy
        : null;
    const shiftUser = tx.shift?.user || null;

    // 1. Cari akun Kasir: prioritaskan prop cashierName -> paidBy -> payment.createdBy -> shift.user -> user ber-role kasir/non-waiter
    const cashierCandidates = [
        tx.paidBy,
        latestPaymentUser,
        shiftUser,
        tx.createdBy,
        tx.openedBy,
        tx.commissionUser,
    ].filter((u: any) => u && u.name);

    const resolvedCashierUser =
        cashierCandidates.find((u: any) => isCashierRole(u)) ||
        cashierCandidates.find((u: any) => !isWaiterRole(u)) ||
        cashierCandidates[0] ||
        null;

    const displayCashier = isSelfService
        ? 'SISTEM QRIS'
        : (cashierName || resolvedCashierUser?.name || settings.posWaitName || 'ADMIN').toUpperCase();

    // 2. Cari akun Waiter: prioritaskan user yang benar-benar ber-role WAITER, lalu commissionUser/openedBy yang bukan kasir
    const waiterCandidates = [
        tx.commissionUser,
        tx.openedBy,
        tx.createdBy,
    ].filter((u: any) => u && u.name);

    const resolvedWaiterUser =
        waiterCandidates.find((u: any) => isWaiterRole(u)) ||
        waiterCandidates.find((u: any) => !isCashierRole(u) && u.name?.toUpperCase() !== displayCashier) ||
        waiterCandidates.find((u: any) => u.name?.toUpperCase() !== displayCashier) ||
        null;

    const displayWaiter = isSelfService
        ? 'SELF-SERVICE'
        : (resolvedWaiterUser?.name || '').toUpperCase();

    // Billiard Session Times
    const startTime = tx.startTime || tx.table?.startTime || tx.createdAt;
    // Detect ongoing open session: ONLY if NOT a reprint, AND table is actively IN_USE/WARNING, and no persisted endTime
    const tableStatus = String(tx.table?.status || '').toLowerCase();
    const isTableActive = tableStatus === 'in_use' || tableStatus === 'warning';
    const isOngoing = !isReprint && !tx.endTime && !tx.table?.endTime && isTableActive;
    const endTime = isOngoing ? null : (tx.endTime || tx.table?.endTime || tx.updatedAt || tx.createdAt || new Date());

    const formatTime = (date: any) => {
        if (!date) return '--.--';
        return new Date(date).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/:/g, '.');
    };

    const calculateDuration = (start: any, end: any) => {
        if (!start || !end) return '0 Hour : 0 Minute : 00 Second';
        const diff = Math.max(0, new Date(end).getTime() - new Date(start).getTime());
        const totalMins = Math.round(diff / 60000);
        const h = Math.floor(totalMins / 60);
        const m = totalMins % 60;
        return `${h} Hour : ${m} Minute : 00 Second`;
    };

    const calculatedDuration = () => {
        if (effectiveBillingDetails && effectiveBillingDetails.length > 0) {
            const totalMins = effectiveBillingDetails.reduce((sum: number, seg: any) => {
                const raw = seg.duration;
                if (typeof raw === 'number') return sum + raw;
                if (typeof raw === 'string') {
                    const parsed = parseFloat(raw.replace(/[^\d.]/g, ''));
                    return sum + (isNaN(parsed) ? 0 : parsed);
                }
                return sum;
            }, 0);
            if (totalMins > 0) {
                const rounded = Math.round(totalMins);
                const h = Math.floor(rounded / 60);
                const m = rounded % 60;
                return `${h} Hour : ${m} Minute : 00 Second`;
            }
        }
        const endToUse = isOngoing ? new Date() : endTime;
        return calculateDuration(startTime, endToUse);
    };

    // Prioritaskan total durasi dari rincian segmen/paket agar selalu konsisten dengan daftar item di atasnya
    const hasSegmentDuration =
        Array.isArray(effectiveBillingDetails) &&
        effectiveBillingDetails.some((seg: any) => Number(seg.duration) > 0);
    const displayDuration = hasSegmentDuration
        ? calculatedDuration()
        : (startTime && (endTime || isOngoing))
        ? calculateDuration(startTime, isOngoing ? new Date() : endTime)
        : (tx.sessionDuration && tx.sessionDuration !== '0 Hour : 0 Minute : 0 Second'
            ? tx.sessionDuration
            : calculatedDuration());

    // Payer mapping for items
    const payerMap: Record<number, string> = {};
    if (tx.payments && Array.isArray(tx.payments)) {
        tx.payments.forEach((p: any) => {
            if (p.id && p.payerName) payerMap[p.id] = p.payerName;
        });
    } else if (tx.paymentDetails && Array.isArray(tx.paymentDetails)) {
        tx.paymentDetails.forEach((p: any) => {
            if (p.paymentId && p.payer) payerMap[p.paymentId] = p.payer;
        });
    }

    const pWidth = Number(settings.printerWidth || 80);
    const containerWidth = pWidth === 58 ? '48mm' : (pWidth === 75 ? '64mm' : '72mm');
    const fontSizeBase = pWidth === 58 ? '10px' : '11px';
    const headerSize = pWidth === 58 ? '14px' : '16px';

    const tableNameStr = (
        tx.tableName ||
        tx.table?.tableName ||
        tx.cafeTable?.tableName ||
        (tx.tableId ? `MEJA ${tx.tableId}` : (tx.cafeTableId ? `CAFE-${tx.cafeTableId}` : 'WALK-IN'))
    ).toUpperCase();

    const custNameStr = (
        tx.customerName && tx.customerName.toUpperCase() !== 'CUSTOMER'
            ? tx.customerName
            : (tx.member?.name || tx.customerName || '-')
    ).toUpperCase();

    const hasContact = Boolean((bizContact && bizContact !== '-') || bizSocmed);
    const hasAdjustments =
        (tx.voucherCode && Number(tx.voucherDiscountAmount) > 0) ||
        totalDiscount > 0 ||
        scAmount > 0 ||
        taxAmount > 0 ||
        rounding !== 0;

    return (
        <div className="receipt-container mx-auto">
            <style jsx>{`
                .receipt-container {
                    font-family: 'Courier New', Courier, monospace;
                    width: ${containerWidth};
                    max-width: 100%;
                    background: #ffffff;
                    padding: 2mm ${pWidth === 58 ? '1.5mm' : '2.5mm'} 4mm ${pWidth === 58 ? '1.5mm' : '2.5mm'};
                    line-height: 1.25;
                    color: #000000;
                    box-sizing: border-box;
                    margin: 0 auto !important;
                    font-weight: 600;
                    font-size: ${fontSizeBase};
                    letter-spacing: 0px;
                    -webkit-font-smoothing: none;
                    -moz-osx-font-smoothing: grayscale;
                }

                .receipt-container * {
                    color: #000000 !important;
                    border-color: #000000 !important;
                }

                .dashed-line {
                    border-top: 1px dashed #000000;
                    margin: 3px 0;
                    width: 100%;
                }

                @media print {
                    @page {
                        margin: 2mm auto;
                        size: ${pWidth}mm auto;
                    }
                    *, *::before, *::after {
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                        color-adjust: exact !important;
                    }
                    html, body {
                        margin: 0 auto !important;
                        padding: 0 !important;
                        height: auto !important;
                        background: #ffffff !important;
                    }
                    .receipt-container {
                        width: ${containerWidth};
                        max-width: ${containerWidth};
                        padding: 1mm 1.5mm 3mm 1.5mm !important;
                        margin: 0 auto !important;
                        border: none !important;
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                    }
                    .receipt-container * {
                        page-break-inside: avoid !important;
                        break-inside: avoid !important;
                    }
                }

                .reprint-watermark {
                    border: 1.5px solid #000000;
                    padding: 2px 4px;
                    font-size: 11px;
                    font-weight: 700;
                    text-align: center;
                    margin: 0 0 4px 0;
                }

                .temporary-watermark {
                    border: 1.5px dashed #000000;
                    padding: 3px 4px;
                    font-size: 11px;
                    font-weight: 700;
                    text-align: center;
                    margin: 0 0 4px 0;
                    line-height: 1.2;
                }
            `}</style>

            {isReprint && (
                <div className="reprint-watermark">
                    REPRINT / SALINAN
                </div>
            )}

            {isTemporary && (
                <div className="temporary-watermark">
                    *** NOTA SEMENTARA ***<br />
                    BUKAN BUKTI BAYAR SAH
                </div>
            )}

            {/* Header Branding */}
            <div className="text-center">
                <p className="font-bold uppercase leading-tight" style={{ fontSize: headerSize }}>{bizName}</p>
                {bizAddress && <p className="text-[10px] leading-tight">{bizAddress}</p>}
                {hasContact && (
                    <p className="text-[10px] leading-tight">
                        {bizContact && bizContact !== '-' ? `Telp:${bizContact}` : ''}
                        {bizContact && bizContact !== '-' && bizSocmed ? ' | ' : ''}
                        {bizSocmed ? `IG:${bizSocmed}` : ''}
                    </p>
                )}
            </div>
            <div className="dashed-line"></div>

            {/* Meta Info Section (Padat & Hemat Kertas) */}
            <div className="space-y-0.5 text-[10px]">
                <div className="flex justify-between gap-1">
                    <span className="font-bold truncate">#{tx.invoiceNumber}</span>
                    <span className="shrink-0">{tDate} {tTime}</span>
                </div>
                <div className="flex justify-between gap-1">
                    <span className="font-bold truncate">{tableNameStr} • {custNameStr}</span>
                    <span className="shrink-0">{isSelfService ? 'QRIS' : displayCashier}</span>
                </div>
                {!isSelfService && displayWaiter && displayWaiter !== '-' && displayWaiter !== displayCashier && (
                    <div className="flex justify-between gap-1">
                        <span>Waiter: {displayWaiter}</span>
                    </div>
                )}
                {tx.member && (
                    <div className="flex justify-between gap-1">
                        <span>Member: {(tx.member.tier?.name || 'REGULER').toUpperCase()}</span>
                        <span>{tx.member.memberCode}</span>
                    </div>
                )}
            </div>
            <div className="dashed-line"></div>

            {/* Table Header */}
            <div className="flex justify-between text-[10px] font-bold">
                <span className="flex-1 text-left">ITEM</span>
                <span className="w-7 text-center">QTY</span>
                <span className="w-16 text-right">JUMLAH</span>
            </div>
            <div className="dashed-line"></div>

            {/* ── Billiard Session (Ringkas & Jelas) ── */}
            {(currentBilliardPortion > 0 || tx.type === 'BILLIARD' || tx.tableId) && (
                <div className="space-y-0.5 text-[10px]">
                    {effectiveBillingDetails.length > 0 ? (
                        (() => {
                            const initial = effectiveBillingDetails.filter((seg: any) => !seg.isExtension);
                            const extensions = effectiveBillingDetails.filter((seg: any) => seg.isExtension);

                            return (
                                <>
                                    {initial.map((seg: any, i: number) => {
                                        const durLabel = typeof seg.duration === 'string'
                                            ? seg.duration
                                            : (seg.duration > 0 ? `${seg.duration}m` : '');
                                        return (
                                            <div key={`init-${i}`} className="flex justify-between items-baseline gap-1">
                                                <span className="font-bold flex-1 uppercase truncate">
                                                    {seg.title || tx.fareName || 'SEWA MEJA'}{durLabel ? ` (${durLabel})` : ''}
                                                </span>
                                                <span className="w-7 text-center">1</span>
                                                <span className="w-16 text-right font-bold shrink-0">Rp{fmt(seg.subtotal || seg.amount || 0)}</span>
                                            </div>
                                        );
                                    })}
                                    {extensions.map((seg: any, i: number) => {
                                        const mins = Number(seg.duration || 0);
                                        const durLabel = mins % 60 === 0 && mins > 0 ? `${mins / 60}j` : `${mins}m`;
                                        return (
                                            <div key={`ext-${i}`} className="flex justify-between items-baseline gap-1">
                                                <span className="font-bold flex-1 uppercase truncate">
                                                    + {seg.title || 'EXTEND'} ({durLabel})
                                                </span>
                                                <span className="w-7 text-center">1</span>
                                                <span className="w-16 text-right font-bold shrink-0">Rp{fmt(seg.subtotal || seg.amount || 0)}</span>
                                            </div>
                                        );
                                    })}
                                </>
                            );
                        })()
                    ) : (
                        <div className="flex justify-between items-baseline gap-1">
                            <span className="font-bold flex-1 uppercase truncate">{String(tx.fareName || 'OPEN TABLE').toUpperCase()}</span>
                            <span className="w-7 text-center">1</span>
                            <span className="w-16 text-right font-bold shrink-0">Rp{fmt(currentBilliardPortion)}</span>
                        </div>
                    )}

                    {/* Jam Main dalam 1 baris padat (HH:MM tanpa detik) */}
                    {(() => {
                        const fmtHM = (d: any) => {
                            if (!d) return '--:--';
                            const dt = new Date(d);
                            if (isNaN(dt.getTime())) return '--:--';
                            return dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }).replace('.', ':');
                        };
                        const cleanDur = (displayDuration || '')
                            .replace(' Hour : ', 'j ')
                            .replace(' Minute : ', 'm ')
                            .replace(' Second', 'd')
                            .replace(/\s*00d$/, '')
                            .replace(/^0j\s*/, '')
                            .trim();
                        return (
                            <div className="text-[9px] pl-1">
                                {fmtHM(startTime)} - {isOngoing ? 'BERJALAN' : fmtHM(endTime)}
                                {cleanDur ? ` (${cleanDur})` : ''}
                            </div>
                        );
                    })()}

                    {/* Inline Billiard Discount */}
                    {(() => {
                        let billiardDiscPercent = 0;
                        if (tx.member?.tier?.discountConfig) {
                            const cfg = tx.member.tier.discountConfig as any;
                            billiardDiscPercent = useBirthdayDiscount
                                ? birthdayPct
                                : Number(cfg.billiardOpen || cfg.billiardPackage || 0);
                        }
                        if (billiardDiscPercent <= 0) return null;
                        const billiardDiscVal = Math.round(currentBilliardPortion * (billiardDiscPercent / 100));
                        return (
                            <div className="flex justify-between text-[9px] pl-1">
                                <span>{useBirthdayDiscount ? 'Disc Birthday' : `Disc ${tx.member?.tier?.name}`} ({billiardDiscPercent}%)</span>
                                <span>-Rp{fmt(billiardDiscVal)}</span>
                            </div>
                        );
                    })()}
                </div>
            )}

            {/* ── Topup Section ── */}
            {tx.type === 'TOPUP' && (
                <div className="text-[10px]">
                    <div className="flex justify-between items-baseline gap-1">
                        <span className="flex-1 font-bold">TOPUP SALDO</span>
                        <span className="w-7 text-center">1</span>
                        <span className="w-16 text-right font-bold">Rp{fmt(tx.grandTotal)}</span>
                    </div>
                </div>
            )}

            {/* ── Cafe Items grouped by category ── */}
            {Object.values(groups).some((arr) => arr.length > 0) && (
                <div className={`${(currentBilliardPortion > 0 || tx.type === 'BILLIARD' || tx.tableId) ? 'mt-1 pt-1 border-t border-dashed border-black' : ''} space-y-0.5 text-[10px]`}>
                    {Object.entries(groups).map(([label, catItems]) => {
                        if (catItems.length === 0) return null;
                        return (
                            <React.Fragment key={label}>
                                {catItems.map((item: any, i: number) => {
                                    const isBundle = item.bundleGroupId || item.isBundle;
                                    const origTotal = item.priceAtOrder * item.quantity;
                                    const children = item.bundleGroupId ? (bundleChildren[item.bundleGroupId] || []) : [];

                                    let itemDiscPercent = 0;
                                    let discVal = 0;
                                    if (Number(item.discountAmount) > 0) {
                                        discVal = Number(item.discountAmount);
                                        itemDiscPercent = Number(item.discountPercentage) || 0;
                                    } else if (tx.member?.tier?.discountConfig) {
                                        const cfg = tx.member.tier.discountConfig as any;
                                        const catName = typeof item.menuItem?.category === 'object' ? item.menuItem?.category?.name : item.menuItem?.category;
                                        itemDiscPercent = useBirthdayDiscount
                                            ? birthdayPct
                                            : getCategoryDiscount(cfg, catName);
                                        discVal = Math.round(origTotal * (itemDiscPercent / 100));
                                    }

                                    return (
                                        <React.Fragment key={`${label}-${i}`}>
                                            <div className="flex justify-between items-start gap-1">
                                                <span className="flex-1 uppercase leading-tight">
                                                    {isBundle && !((item.customName || item.menuItem?.name || '').toUpperCase().includes('[PAKET]')) ? `[PKT] ` : ''}
                                                    {(item.customName || item.menuItem?.name || 'ITEM').toUpperCase()}
                                                    {isTemporary && item.isPaid ? ' [LUNAS]' : ''}
                                                </span>
                                                <span className="w-7 text-center shrink-0">{Number(item.quantity)}</span>
                                                <span className="w-16 text-right font-bold shrink-0">
                                                    Rp{fmt(Math.max(0, origTotal - discVal))}
                                                </span>
                                            </div>
                                            {discVal > 0 && (
                                                <div className="text-[9px] text-right">
                                                    Disc {itemDiscPercent > 0 ? `${itemDiscPercent}% ` : ''}-Rp{fmt(discVal)}
                                                </div>
                                            )}
                                            {children.map((child: any, idx: number) => {
                                                const childTotal = child.priceAtOrder * child.quantity;
                                                return (
                                                    <div key={`child-${idx}`} className="flex justify-between items-start gap-1 text-[9px] pl-2">
                                                        <span className="flex-1 leading-tight">
                                                            - {(child.customName || child.menuItem?.name || 'ITEM').toUpperCase()}
                                                        </span>
                                                        <span className="w-7 text-center shrink-0">{Number(child.quantity)}</span>
                                                        <span className="w-16 text-right shrink-0">
                                                            {childTotal > 0 ? `Rp${fmt(childTotal)}` : ''}
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </React.Fragment>
                                    );
                                })}
                            </React.Fragment>
                        );
                    })}
                </div>
            )}

            <div className="dashed-line"></div>

            {/* ── Totals Section (Hanya tampilkan Subtotal jika ada diskon/pajak/SC) ── */}
            <div className="text-[10px] space-y-0.5">
                {hasAdjustments && (
                    <div className="flex justify-between">
                        <span>SUBTOTAL</span>
                        <span>Rp{fmt(subtotal)}</span>
                    </div>
                )}
                {tx.voucherCode && Number(tx.voucherDiscountAmount) > 0 && (
                    <div className="flex justify-between">
                        <span>VOUCHER ({tx.voucherCode.toUpperCase()})</span>
                        <span>-Rp{fmt(Number(tx.voucherDiscountAmount))}</span>
                    </div>
                )}
                {(() => {
                    const remainingDisc = totalDiscount - Number(tx.voucherDiscountAmount || 0);
                    if (remainingDisc <= 0) return null;
                    return (
                        <div className="flex justify-between">
                            <span>DISC {tx.member ? (useBirthdayDiscount ? 'BIRTHDAY' : (tx.member?.tier?.name || 'MEMBER').toUpperCase()) : 'PROMO'}</span>
                            <span>-Rp{fmt(remainingDisc)}</span>
                        </div>
                    );
                })()}
                {scAmount > 0 && (
                    <div className="flex justify-between">
                        <span>SERVICE ({Number(settings.serviceChargePercentage || 0)}%)</span>
                        <span>Rp{fmt(scAmount)}</span>
                    </div>
                )}
                {taxAmount > 0 && (
                    <div className="flex justify-between">
                        <span>PPN ({Number(settings.ppnPercentage || 0)}%)</span>
                        <span>Rp{fmt(taxAmount)}</span>
                    </div>
                )}
                {rounding !== 0 && (
                    <div className="flex justify-between">
                        <span>PEMBULATAN</span>
                        <span>Rp{fmt(rounding)}</span>
                    </div>
                )}

                <div className="flex justify-between text-[13px] font-bold pt-0.5">
                    <span>TOTAL</span>
                    <span>Rp{fmt(grandTotal)}</span>
                </div>
            </div>

            {/* ── Payment Detail ── */}
            <div className="text-[10px] space-y-0.5 mt-0.5">
                {isTemporary ? (() => {
                    const paidAmt = Math.round(Number(tx.paidAmount || 0));
                    const remainAmt = Math.max(0, Math.round(grandTotal - paidAmt));
                    if (paidAmt > 0 && remainAmt > 0) {
                        return (
                            <>
                                <div className="flex justify-between">
                                    <span>SUDAH DIBAYAR</span>
                                    <span>Rp{fmt(paidAmt)}</span>
                                </div>
                                <div className="flex justify-between font-bold">
                                    <span>SISA TAGIHAN</span>
                                    <span>Rp{fmt(remainAmt)}</span>
                                </div>
                            </>
                        );
                    }
                    return (
                        <div className="flex justify-between font-bold">
                            <span>STATUS</span>
                            <span>{remainAmt === 0 && grandTotal > 0 ? 'LUNAS' : 'BELUM LUNAS'}</span>
                        </div>
                    );
                })() : (
                    <div className="flex justify-between">
                        <span>BAYAR ({['MEMBER', 'MEMBERSHIP'].includes(method?.toUpperCase()) ? 'SALDO MEMBER' : method?.toUpperCase() || 'TUNAI'})</span>
                        <span className="font-bold">Rp{fmt(grandTotal)}</span>
                    </div>
                )}
                {(() => {
                    const paymentDetails = tx.paymentDetails || [];
                    const totalTendered = paymentDetails.reduce((sum: number, p: any) => sum + Number(p.tenderedAmount || p.amount || 0), 0);
                    const totalChange = paymentDetails.reduce((sum: number, p: any) => sum + Number(p.changeAmount || 0), 0);
                    const isCash = method?.toUpperCase() === 'CASH' || method?.toUpperCase() === 'TUNAI';

                    if (isCash && totalTendered > 0 && totalChange > 0) {
                        return (
                            <>
                                <div className="flex justify-between">
                                    <span>TUNAI</span>
                                    <span>Rp{fmt(totalTendered)}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span>KEMBALI</span>
                                    <span>Rp{fmt(totalChange)}</span>
                                </div>
                            </>
                        );
                    }
                    return null;
                })()}

                {/* Riwayat Pembayaran (hanya jika split / multi-bayar) */}
                {tx.paymentDetails && tx.paymentDetails.length > 1 && (
                    <div className="pt-1 mt-1 border-t border-dashed border-black space-y-0.5">
                        <p className="text-center font-bold text-[9px]">RINCIAN PEMBAYARAN</p>
                        {tx.paymentDetails.map((p: any, idx: number) => {
                            const rawMethod = (p.method || 'TUNAI').toUpperCase();
                            return (
                                <div key={idx} className="flex justify-between text-[9px]">
                                    <span className="truncate pr-1">
                                        {new Date(p.timestamp || tx.updatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace(':', '.')} {rawMethod}
                                    </span>
                                    <span className="shrink-0 font-bold">Rp{fmt(p.amount)}</span>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Info Member (ringkas) */}
                {tx.member && (() => {
                    let memberPaidAmount = 0;
                    if (Array.isArray(tx.payments) && tx.payments.length > 0) {
                        const memPayments = tx.payments.filter((p: any) =>
                            ['MEMBER', 'MEMBERSHIP'].includes((p.paymentMethod || p.method || '').toUpperCase())
                        );
                        memberPaidAmount += memPayments.reduce((s: number, p: any) => s + Number(p.totalPaid ?? p.amount ?? 0), 0);
                    }
                    const currentBal = Number(tx.member.balance || 0);
                    return (
                        <div className="pt-1 mt-1 border-t border-dashed border-black text-[9px] space-y-0.5">
                            {memberPaidAmount > 0 && (
                                <div className="flex justify-between">
                                    <span>DEBET SALDO</span>
                                    <span>-Rp{fmt(memberPaidAmount)}</span>
                                </div>
                            )}
                            <div className="flex justify-between font-bold">
                                <span>SISA SALDO</span>
                                <span>Rp{fmt(currentBal)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span>POIN REWARD</span>
                                <span>{fmt(tx.member.points || 0)} Pts</span>
                            </div>
                        </div>
                    );
                })()}
            </div>

            <div className="dashed-line"></div>

            {/* ── Bounce-Back Promo (jika ada) ── */}
            {tx.generatedBounceBackCode && (() => {
                let bCode = tx.generatedBounceBackCode;
                let bExpiry = 'H+14';
                if (bCode.includes('|')) {
                    const parts = bCode.split('|');
                    bCode = parts[0];
                    bExpiry = parts[2] || 'H+14';
                }
                return (
                    <div className="text-center text-[10px] py-1 border-b border-dashed border-black">
                        <p className="font-bold">PROMO VOUCHER: {bCode}</p>
                        <p className="text-[9px]">Berlaku s/d {bExpiry} • Tunjukkan ke kasir</p>
                    </div>
                );
            })()}

            {/* ── QR Verifikasi Ringkas & Footer Standar Printer ── */}
            <div className="text-center pt-1 space-y-1">
                <div className="flex flex-col items-center">
                    <QRCodeSVG
                        value={`${isTemporary ? 'NOTA SEMENTARA' : bizName}\nINV:${tx.invoiceNumber}\nTGL:${tDate} ${tTime}\nMEJA:${tableNameStr}\nCUST:${custNameStr}\nTOTAL:Rp${fmt(grandTotal)}\nSTATUS:${isTemporary ? 'UNPAID' : 'LUNAS'}`}
                        size={pWidth === 58 ? 82 : 94}
                        level="M"
                        includeMargin={false}
                    />
                    <p className="text-[9px] font-bold uppercase mt-1">
                        {isTemporary ? 'NOTA SEMENTARA - BUKAN BUKTI BAYAR' : 'SCAN VERIFIKASI NOTA'}
                    </p>
                </div>

                <p className="font-bold text-[10px] uppercase leading-tight pt-0.5">
                    {settings.invoiceFooterNote || 'TERIMA KASIH ATAS KUNJUNGAN ANDA'}
                </p>

                <div className="pt-1 border-t border-dashed border-black text-[9px] leading-tight">
                    <p className="font-bold">POWERED BY VOC BILLIARD SYSTEM</p>
                    <p>IG: @voc_billiard_management</p>
                    <p>WA: 08-9999-64538</p>
                </div>
            </div>
        </div>
    );
}
