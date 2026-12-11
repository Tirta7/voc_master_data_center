import {
  Injectable,
  Logger,
  UnauthorizedException,
  BadRequestException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Not } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Transaction, TransactionStatus, TransactionType } from '../transaction/entities/transaction.entity';
import { Table, TableStatus } from '../billiard/entities/table.entity';
import { CafeTable, CafeTableStatus } from '../cafe-table/entities/cafe-table.entity';
import { OrderItem } from '../cafe/entities/order-item.entity';
import { TransactionService } from '../transaction/transaction.service';
import { SettingsService } from '../settings/settings.service';
import { EventsGateway } from '../socket/events.gateway';
import { BilliardService } from '../billiard/billiard.service';
import { CafeService } from '../cafe/cafe.service';

export class PaymentNotificationDto {
  provider?: string;
  source_name?: string;
  method?: string;
  amount?: number | string;
  title?: string;
  text?: string;
  secret?: string;
  [key: string]: any;
}

@Injectable()
export class WebhookService {
  private readonly logger = new Logger('WebhookService');

  constructor(
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Table)
    private readonly tableRepository: Repository<Table>,
    @InjectRepository(CafeTable)
    private readonly cafeTableRepository: Repository<CafeTable>,
    @Inject(forwardRef(() => TransactionService))
    private readonly transactionService: TransactionService,
    private readonly settingsService: SettingsService,
    @Inject(forwardRef(() => EventsGateway))
    private readonly eventsGateway: EventsGateway,
    @Inject(forwardRef(() => BilliardService))
    private readonly billiardService: BilliardService,
    @Inject(forwardRef(() => CafeService))
    private readonly cafeService: CafeService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Parse amount dari field `amount` atau extract dari `text`
   */
  private parseAmount(amountRaw: any, textRaw?: string): number {
    if (typeof amountRaw === 'number' && !isNaN(amountRaw) && amountRaw > 0) {
      return Math.round(amountRaw);
    }
    if (typeof amountRaw === 'string') {
      const clean = amountRaw.replace(/[^0-9]/g, '');
      if (clean) return parseInt(clean, 10);
    }
    if (textRaw) {
      const m =
        textRaw.match(/(?:Rp\.?|IDR)\s*([\d\.,]+)/i) ||
        textRaw.match(/([\d\.,]+)\s*(?:berhasil|sukses|masuk|diterima)/i);
      if (m && m[1]) {
        const clean = m[1].replace(/[^0-9]/g, '');
        if (clean) return parseInt(clean, 10);
      }
    }
    return 0;
  }

  /**
   * Validasi SECRET_KEY dari header `X-VOCML-Secret`
   */
  async validateSecretKey(incomingSecret?: string): Promise<boolean> {
    const settings = await this.settingsService.getSettings();
    const validSecrets = [
      settings.paymentWebhookSecret,
      this.configService.get<string>('PAYMENT_WEBHOOK_SECRET'),
      this.configService.get<string>('VOCML_SECRET_KEY'),
      this.configService.get<string>('VOCML_SECRET'),
    ].filter(Boolean) as string[];

    if (validSecrets.length === 0) {
      // Jika belum ada secret yang diatur, izinkan fallback bawaan
      validSecrets.push('VOCML_UNIVERSAL_SECRET_2026');
    }

    if (!incomingSecret) return false;
    const cleanSecret = incomingSecret.trim().replace(/^Bearer\s+/i, '');
    return validSecrets.some((s) => s.trim() === cleanSecret);
  }

  /**
   * Handler utama webhook payment notification
   */
  async handlePaymentNotification(
    payload: PaymentNotificationDto,
    secretHeader?: string,
  ) {
    this.logger.log(
      `[Webhook Notification] Received: ${JSON.stringify(payload)} | Header: ${secretHeader ? 'PROVIDED' : 'NONE'}`,
    );

    // 1. Validasi Secret Key
    const incomingSecret = secretHeader || payload.secret;
    const isValid = await this.validateSecretKey(incomingSecret);
    if (!isValid) {
      this.logger.warn(
        `[Webhook Notification] ❌ Unauthorized: Secret mismatch or missing (provided: "${incomingSecret}")`,
      );
      throw new UnauthorizedException(
        'Akses ditolak: X-VOCML-Secret tidak valid atau tidak cocok dengan pengaturan kasir.',
      );
    }

    // 2. Parse & Validasi Amount
    const amount = this.parseAmount(payload.amount, payload.text);
    if (!amount || amount <= 0) {
      this.logger.warn(
        `[Webhook Notification] ❌ Bad Request: Amount tidak terbaca dari payload`,
      );
      throw new BadRequestException(
        'Nominal pembayaran tidak valid atau bernilai 0.',
      );
    }

    const provider = String(payload.provider || 'UNIVERSAL').toUpperCase();
    const methodType = String(payload.method || 'QRIS').toUpperCase();
    const sourceName =
      payload.source_name ||
      `${payload.provider || 'Bank'} (${payload.method || 'QRIS'})`;

    this.logger.log(
      `[Webhook Notification] Processing: Rp ${amount.toLocaleString('id-ID')} via ${sourceName} [${provider}]`,
    );

    // Helper untuk mengekstrak metadata order self-service dari berbagai struktur penyimpanan
    const extractSelfServiceMeta = (tx: Transaction) => {
      const pDetails = tx.paymentDetails;
      const bDetails = tx.billingDetails;

      const selfBukaMeja =
        (Array.isArray(pDetails) ? pDetails.find((p: any) => p?.selfService) : (pDetails as any)?.selfService ? pDetails : null) ||
        (Array.isArray(bDetails) ? bDetails.find((b: any) => b?.selfService) : (bDetails as any)?.selfService ? bDetails : null) ||
        (tx.remarks && tx.remarks.includes('[SELF-SERVICE QRIS]') ? { selfService: true, packageName: tx.fareName } : null);

      const selfExtend =
        (bDetails as any)?.pendingSelfServiceExtend ||
        (Array.isArray(pDetails) ? pDetails.find((p: any) => p?.selfExtendMeta) : (pDetails as any)?.selfExtendMeta);

      const selfCafe =
        (bDetails as any)?.pendingSelfServiceCafe ||
        (Array.isArray(pDetails) ? pDetails.find((p: any) => p?.selfServiceCafe) : (pDetails as any)?.selfServiceCafe);

      const selfBill = (bDetails as any)?.pendingSelfServiceBillPayment;

      return { selfBukaMeja, selfExtend, selfCafe, selfBill };
    };

    // 3. Cari Transaksi yang Sedang Menunggu Pembayaran
    const candidates = await this.transactionRepository.find({
      where: [
        { status: TransactionStatus.UNPAID },
        { status: TransactionStatus.PARTIAL },
      ],
      relations: [
        'table',
        'cafeTable',
        'orderItems',
        'orderItems.menuItem',
        'payments',
        'member',
      ],
      order: { updatedAt: 'DESC' },
      take: 60,
    });

    let matchedTx: Transaction | null = null;

    // 🛡️ PRIORITAS 1: Cocokkan Transaksi Self-Service QRIS (Buka Meja, Extend, F&B, Pelunasan Tagihan)
    // Transaksi self-service memiliki nominal QRIS eksak (termasuk kode unik) yang tidak boleh diubah transien.
    for (const tx of candidates) {
      const { selfBukaMeja, selfExtend, selfCafe, selfBill } = extractSelfServiceMeta(tx);

      // 1. Cek Self-Service Buka Meja
      if (selfBukaMeja) {
        const meta = selfBukaMeja as any;
        const calculatedWithUnique = meta?.charges?.total != null
          ? Number(meta.charges.total) + Number(meta.uniqueCode || 0)
          : null;
        const expectedAmt = Math.round(Number(
          meta?.amount ?? meta?.finalAmount ?? calculatedWithUnique ?? tx.grandTotal ?? 0
        ));
        if (expectedAmt === amount) {
          matchedTx = tx;
          this.logger.log(
            `[Webhook Notification] 🎯 MATCH SELF-SERVICE BUKA MEJA! Meja: ${tx.table?.tableName || tx.tableId} | TX #${tx.invoiceNumber} -> Rp ${amount}`,
          );
          break;
        }
      }

      // 2. Cek Pending Self-Service Extend
      if (selfExtend && Math.round(Number(selfExtend.amount || 0)) === amount) {
        matchedTx = tx;
        this.logger.log(
          `[Webhook Notification] 🎯 MATCH SELF-SERVICE EXTEND! Meja: ${tx.table?.tableName || tx.tableId} | TX #${tx.invoiceNumber} -> Rp ${amount}`,
        );
        break;
      }

      // 3. Cek Pending Self-Service Cafe
      if (selfCafe && Math.round(Number(selfCafe.amount || 0)) === amount) {
        matchedTx = tx;
        this.logger.log(
          `[Webhook Notification] 🎯 MATCH SELF-SERVICE F&B! Meja: ${tx.table?.tableName || tx.cafeTable?.tableName || tx.tableId || tx.cafeTableId} | TX #${tx.invoiceNumber} -> Rp ${amount}`,
        );
        break;
      }

      // 4. Cek Pending Self-Service Bill Payment
      if (selfBill && Math.round(Number(selfBill.amount || 0)) === amount) {
        matchedTx = tx;
        this.logger.log(
          `[Webhook Notification] 🎯 MATCH SELF-SERVICE BILL SETTLEMENT! Meja: ${tx.table?.tableName || tx.tableId} | TX #${tx.invoiceNumber} -> Rp ${amount}`,
        );
        break;
      }
    }

    // 🛡️ PRIORITAS 2: Cek pending self-service F&B / Extend pada meja yang sedang aktif bermain (Unified Billing)
    if (!matchedTx) {
      try {
        const activeTableTxs = await this.transactionRepository.find({
          where: [
            {
              table: {
                status: Not(TableStatus.AVAILABLE),
              },
            },
            {
              cafeTable: {
                status: CafeTableStatus.OCCUPIED,
              },
            },
          ],
          relations: [
            'table',
            'cafeTable',
            'orderItems',
            'orderItems.menuItem',
            'payments',
            'member',
          ],
          order: { updatedAt: 'DESC' },
          take: 30,
        });

        for (const tx of activeTableTxs) {
          const { selfExtend, selfCafe, selfBill } = extractSelfServiceMeta(tx);
          if (selfCafe && Math.round(Number(selfCafe.amount || 0)) === amount) {
            matchedTx = tx;
            this.logger.log(
              `[Webhook Notification] 🎯 MATCH UNIFIED F&B! Meja: ${tx.table?.tableName} | TX #${tx.invoiceNumber} -> Rp ${amount}`,
            );
            break;
          }
          if (selfExtend && Math.round(Number(selfExtend.amount || 0)) === amount) {
            matchedTx = tx;
            this.logger.log(
              `[Webhook Notification] 🎯 MATCH UNIFIED EXTEND! Meja: ${tx.table?.tableName} | TX #${tx.invoiceNumber} -> Rp ${amount}`,
            );
            break;
          }
          if (selfBill && Math.round(Number(selfBill.amount || 0)) === amount) {
            matchedTx = tx;
            this.logger.log(
              `[Webhook Notification] 🎯 MATCH UNIFIED BILL SETTLEMENT! Meja: ${tx.table?.tableName} | TX #${tx.invoiceNumber} -> Rp ${amount}`,
            );
            break;
          }
        }
      } catch (e: any) {
        this.logger.error(`Error checking unified pending transactions: ${e.message}`);
      }
    }

    // PRIORITAS 3: Cek kandidat reguler POS kasir
    if (!matchedTx) {
      const matchingList: { tx: Transaction; remaining: number; isWaiting: boolean }[] = [];

      for (const tx of candidates) {
        const { selfBukaMeja, selfExtend, selfCafe, selfBill } = extractSelfServiceMeta(tx);
        const isSelfServiceOrder = Boolean(selfBukaMeja || selfExtend || selfCafe || selfBill);

        // Pastikan transient totals HANYA dihitung untuk transaksi billiard aktif reguler kasir.
        // Transaksi self-service QRIS TIDAK BOLEH dihitung ulang transien karena nominalnya fixed.
        if (tx.type !== TransactionType.CAFE && !isSelfServiceOrder) {
          try {
            await this.transactionService.calculateTransientTotals(tx);
          } catch {}
        }

        const grandTotal = Math.round(Number(tx.grandTotal || 0));
        const paidAmount = Math.round(Number(tx.paidAmount || 0));
        const remaining = Math.max(0, grandTotal - paidAmount);

        const isMatch = remaining === amount || (remaining === 0 && grandTotal === amount);
        if (isMatch) {
          const isWaiting =
            tx.table?.status === TableStatus.WAITING_PAYMENT ||
            tx.cafeTable?.status === CafeTableStatus.OCCUPIED;
          matchingList.push({ tx, remaining, isWaiting });
        }
      }

      if (matchingList.length > 0) {
        const activeTx = (this.eventsGateway as any)?.activeBillingTx;
        const isFreshActive = activeTx && (Date.now() - activeTx.updatedAt < 300_000); // 5 menit terakhir

        // Prioritaskan meja yang sedang aktif dibuka di kasir/CFD, lalu status WAITING_PAYMENT, lalu yang paling baru
        matchingList.sort((a, b) => {
          if (isFreshActive && activeTx) {
            const aIsActive =
              (activeTx.transactionId && a.tx.id === activeTx.transactionId) ||
              (activeTx.tableId && a.tx.tableId === activeTx.tableId);
            const bIsActive =
              (activeTx.transactionId && b.tx.id === activeTx.transactionId) ||
              (activeTx.tableId && b.tx.tableId === activeTx.tableId);
            if (aIsActive && !bIsActive) return -1;
            if (!aIsActive && bIsActive) return 1;
          }
          if (a.isWaiting && !b.isWaiting) return -1;
          if (!a.isWaiting && b.isWaiting) return 1;
          return (
            new Date(b.tx.updatedAt || b.tx.createdAt).getTime() -
            new Date(a.tx.updatedAt || a.tx.createdAt).getTime()
          );
        });
        matchedTx = matchingList[0].tx;
      }
    }

    // 4. Jika Transaksi Cocok Ditemukan
    if (matchedTx) {
      this.logger.log(
        `[Webhook Notification] ✅ MATCH FOUND! TX #${matchedTx.invoiceNumber} (ID: ${matchedTx.id}) -> Rp ${amount}`,
      );

      // ── EKSTRAKSI METADATA ORDER SELF-SERVICE ──
      const {
        selfBukaMeja: selfMeta,
        selfCafe: selfCafeMeta,
        selfExtend: selfExtendMeta,
        selfBill: selfBillMeta,
      } = extractSelfServiceMeta(matchedTx);

      let cafeOrderProcessed = false;
      let orderedItemIds: number[] = [];

      if (selfCafeMeta && (matchedTx.tableId || matchedTx.cafeTableId)) {
        try {
          const targetLabel = matchedTx.table?.tableName
            ? `Meja Billiard ${matchedTx.table.tableName}`
            : matchedTx.cafeTable?.tableName
            ? `Meja Cafe ${matchedTx.cafeTable.tableName}`
            : `Meja #${matchedTx.tableId || matchedTx.cafeTableId}`;

          this.logger.log(
            `[Self-Service F&B Auto-Dispatch] Dispatching F&B order for ${targetLabel} (TRX #${matchedTx.id}) to Kitchen/Bar before payment finalization...`,
          );

          orderedItemIds = await this.cafeService.processOrder(
            selfCafeMeta.items,
            matchedTx.tableId || undefined,
            matchedTx.id,
            matchedTx.createdByUserId || 1,
            'Self-Service QRIS',
          );

          // Safeguard: jika orderedItemIds kosong, cari item unpaid terbaru untuk transaksi ini
          if (!orderedItemIds || orderedItemIds.length === 0) {
            const OrderItemEntity = this.transactionRepository.manager.getRepository(OrderItem);
            const freshItems = await OrderItemEntity.find({
              where: { transactionId: matchedTx.id, isPaid: false },
              order: { id: 'DESC' },
              take: selfCafeMeta.items?.length || 10,
            });
            orderedItemIds = freshItems.map((i) => i.id);
          }

          cafeOrderProcessed = true;

          this.logger.log(
            `[Self-Service F&B Auto-Dispatch] ✅ Pesanan F&B berhasil diteruskan ke Dapur (KDS) & Bar (BDS)! Items: ${orderedItemIds.join(', ')}`,
          );
        } catch (fnbErr: any) {
          this.logger.error(
            `[Self-Service F&B Auto-Dispatch] ❌ Gagal meneruskan order ke dapur: ${fnbErr?.message || fnbErr}`,
          );
        }
      }

      let extendExecuted = false;
      if (selfExtendMeta && matchedTx.tableId) {
        try {
          this.logger.log(
            `[Self-Service Extend] Extending Meja #${matchedTx.tableId} (+${selfExtendMeta.durationMinutes} mins) for ${matchedTx.customerName || 'Pelanggan'} BEFORE payment finalization...`,
          );

          await this.billiardService.extendSession(
            matchedTx.tableId,
            selfExtendMeta.durationMinutes,
            selfExtendMeta.packageId,
            'Self-Service QRIS',
            true, // ignoreConflict
          );
          extendExecuted = true;

          // Re-fetch matchedTx to ensure latest grandTotal and billingDetails are used in processPayment
          const updatedTx = await this.transactionRepository.findOne({
            where: { id: matchedTx.id },
            relations: ['member', 'table', 'table.categoryRelation', 'cafeTable', 'payments'],
          });
          if (updatedTx) {
            matchedTx = updatedTx;
          }

          this.logger.log(
            `[Self-Service Extend] ✅ Meja #${matchedTx.tableId} BERHASIL DIPERPANJANG OTOMATIS (+${selfExtendMeta.durationMinutes}m)! GrandTotal now: ${matchedTx.grandTotal}`,
          );
        } catch (extErr: any) {
          this.logger.error(
            `[Self-Service Extend] ❌ Gagal extend meja sebelum pembayaran: ${extErr?.message || extErr}`,
          );
        }
      }

      // Tentukan label cerdas untuk sumber transaksi (QR Mandiri vs Kasir)
      let smartPaymentNote = `Auto-Lunas Webhook (${sourceName})`;

      if (selfBillMeta) {
        smartPaymentNote = `QRIS Mandiri - Pelunasan Tagihan Meja`;
      } else if (selfExtendMeta) {
        smartPaymentNote = `QRIS Mandiri - Tambah Waktu (+${selfExtendMeta.durationMinutes}m)`;
      } else if (selfCafeMeta) {
        smartPaymentNote = `QRIS Mandiri - Pesan F&B`;
      } else if (selfMeta || (matchedTx.remarks && matchedTx.remarks.includes('[SELF-SERVICE QRIS]'))) {
        smartPaymentNote = `QRIS Mandiri - Buka Meja`;
      }

      // 🛡️ ACCURATE SETTLEMENT AMOUNT:
      // Untuk order self-service QRIS (buka meja atau extend waktu atau pelunasan tagihan), nominal yang dikreditkan
      // ke invoice pelanggan HANYA harga paket riil (charges.total atau basePrice atau billAmount), BUKAN transfer bank + kode unik (uniqueCode).
      // Kode unik hanya token verifikasi mutasi bank, bukan saldo lebih milik pelanggan.
      let settlementAmount = amount;
      if (selfBillMeta) {
        settlementAmount = Number(
          selfBillMeta.billAmount ?? (amount - (selfBillMeta.uniqueCode || 0))
        );
      } else if (selfExtendMeta) {
        settlementAmount = Number(
          selfExtendMeta.charges?.total ??
          selfExtendMeta.basePrice ??
          (amount - (selfExtendMeta.uniqueCode || 0))
        );
      } else if (selfMeta) {
        settlementAmount = Number(
          selfMeta.charges?.total ??
          selfMeta.basePrice ??
          (amount - (selfMeta.uniqueCode || 0))
        );
      }

      // Jalankan pelunasan transaksi
      const paymentMethodRecord = sourceName || `${provider} ${methodType}`;
      let payResult: Transaction;

      if (cafeOrderProcessed && orderedItemIds.length > 0) {
        // 🛡️ SEGREGATED BILLING: Pelanggan hanya membayar pesanan F&B ini.
        // Sewa billiard (jika ada yang belum dibayar kasir) TIDAK IKUT LUNAS.
        this.logger.log(
          `[Self-Service F&B Segregation] Settling ONLY F&B order items (${orderedItemIds.join(',')}) for Meja #${matchedTx.tableId}. Billiard rental remains UNTOUCHED.`,
        );

        payResult = await this.transactionService.processMultiPayerPayment(
          matchedTx.id,
          {
            orderItemIds: orderedItemIds,
            payerName: matchedTx.customerName || selfCafeMeta.customerName || 'Pelanggan (QRIS)',
            paymentMethod: paymentMethodRecord,
            billiardPortion: 0, // 🛡️ JANGAN sentuh atau lunaskan sewa billiard meja!
          },
          1, // System / Admin ID
        );
      } else {
        // Normal payment (Full table checkout, pure cafe, atau sewa billiard meja)
        payResult = await this.transactionService.processPayment(
          matchedTx.id,
          {
            amount: settlementAmount,
            tenderedAmount: amount,
            method: paymentMethodRecord,
            payer:
              matchedTx.customerName ||
              matchedTx.member?.name ||
              'Pelanggan',
            note: smartPaymentNote,
            billiardPortion: selfExtendMeta ? settlementAmount : undefined,
          },
          1, // System / Admin ID
        );
      }

      const tableName =
        matchedTx.table?.tableName ||
        matchedTx.cafeTable?.tableName ||
        'Order Cabinet';
      const customerName =
        matchedTx.customerName ||
        matchedTx.member?.name ||
        'Pelanggan';

      const actualRemaining = Math.max(
        0,
        Number(payResult.grandTotal || 0) - Number(payResult.paidAmount || 0),
      );

      const socketPayload = {
        transactionId: matchedTx.id,
        invoiceNumber: matchedTx.invoiceNumber,
        tableId:
          matchedTx.tableId ||
          matchedTx.table?.id ||
          matchedTx.cafeTable?.id ||
          null,
        tableName: tableName,
        customerName: customerName,
        amount: amount,
        provider: provider,
        source_name: sourceName,
        method: methodType,
        transaction: payResult,
        status: payResult.status,
        paidAmount: payResult.paidAmount,
        remaining: actualRemaining,
        timestamp: new Date().toISOString(),
      };

      // ── AUTO-START MEJA UNTUK CUSTOMER SELF-SERVICE (DILAKUKAN TERLEBIH DAHULU AGAR 0 DELAY DI KASIR) ──
      let startedTable: Table | null = null;
      if (selfMeta && matchedTx.tableId) {
        try {
          const selfServiceDetails = selfMeta;
          const targetTable = await this.tableRepository.findOne({
            where: { id: matchedTx.tableId },
          });

          if (targetTable && targetTable.status === TableStatus.AVAILABLE) {
            const packageIdToStart = selfServiceDetails.packageId || matchedTx.packageId || (matchedTx as any).billiardPackageId;
            const durationToStart = selfServiceDetails.durationMinutes || 60;

            this.logger.log(
              `[Self-Service Auto-Start] Auto-starting Meja ${targetTable.tableName} (ID: ${targetTable.id}) for Customer: ${customerName} (Package: #${packageIdToStart}, ${durationToStart}m)`,
            );

            await this.billiardService.startSession(
              targetTable.id,
              'prepaid',
              durationToStart,
              customerName,
              packageIdToStart,
              undefined,
              undefined,
              matchedTx.createdByUserId || 1,
              'Self-Service QRIS',
              undefined,
              undefined,
              undefined,
              matchedTx.id,
              selfServiceDetails.sessionSecret,
            );

            startedTable = await this.tableRepository.findOne({
              where: { id: targetTable.id },
              relations: ['categoryRelation'],
            });
            if (startedTable) {
              await this.billiardService.attachTransactionData(startedTable);
              await this.billiardService.clearAllTablesCache();
              // Emit ke kedua gateway dengan event tableUpdate (huruf besar U) yang didengar oleh RealtimeDataContext
              try {
                this.eventsGateway.server.emit('tableUpdate', startedTable);
                this.eventsGateway.server.emit('table_update', startedTable);
              } catch {}
            }

            this.logger.log(
              `[Self-Service Auto-Start] ✅ Meja ${targetTable.tableName} BERHASIL MENYALA OTOMATIS!`,
            );
          } else {
            this.logger.warn(
              `[Self-Service Auto-Start] Meja ${targetTable?.tableName} tidak berstatus AVAILABLE (status: ${targetTable?.status}), sesi tidak otomatis di-start.`,
            );
          }
        } catch (autoStartErr: any) {
          this.logger.error(
            `[Self-Service Auto-Start] ❌ Gagal auto-start meja: ${autoStartErr?.message || autoStartErr}`,
          );
        }
      }

      // ── AUTO-EXTEND WAKTU BERMAIN UNTUK CUSTOMER SELF-SERVICE (FALLBACK) ────────
      if (!extendExecuted && selfExtendMeta && matchedTx.tableId) {
        try {
          this.logger.log(
            `[Self-Service Extend] Fallback Extending Meja #${matchedTx.tableId} (+${selfExtendMeta.durationMinutes} mins) for ${customerName}...`,
          );

          await this.billiardService.extendSession(
            matchedTx.tableId,
            selfExtendMeta.durationMinutes,
            selfExtendMeta.packageId,
            'Self-Service QRIS',
            true, // ignoreConflict
          );

          this.logger.log(
            `[Self-Service Extend] ✅ Meja #${matchedTx.tableId} BERHASIL DIPERPANJANG OTOMATIS (+${selfExtendMeta.durationMinutes}m)!`,
          );
        } catch (extErr: any) {
          this.logger.error(
            `[Self-Service Extend] ❌ Gagal extend meja: ${extErr?.message || extErr}`,
          );
        }
      }

      // ── AUTO-OCCUPY MEJA CAFE UNTUK SELF-ORDER QR MANDIRI ─────────────
      // Agar kasir & waiter di halaman /cafe langsung melihat daftar pesanan & progres KDS/BDS
      // dan HP pelanggan dapat memantau status pesanan aktifnya secara real-time.
      if (selfCafeMeta && matchedTx.cafeTableId) {
        try {
          const cafeTableRepo = this.transactionRepository.manager.getRepository(CafeTable);
          const cafeTbl = await cafeTableRepo.findOne({
            where: { id: matchedTx.cafeTableId },
          });
          if (cafeTbl) {
            if (cafeTbl.status === CafeTableStatus.AVAILABLE) {
              cafeTbl.status = CafeTableStatus.OCCUPIED;
              cafeTbl.currentTransactionId = matchedTx.id;
              cafeTbl.currentCustomer = customerName;
              await cafeTableRepo.save(cafeTbl);
              this.logger.log(
                `[Self-Service Meja Cafe] ✅ ${cafeTbl.tableName} ditandai TERISI (QR Mandiri • Lunas) untuk ${customerName}`,
              );
            }
            try {
              this.eventsGateway.server.emit('tableUpdate', { ...cafeTbl, type: 'cafe' });
              this.eventsGateway.server.emit('table_update', { ...cafeTbl, type: 'cafe' });
            } catch {}
          }
        } catch (cafeTblErr: any) {
          this.logger.error(
            `[Self-Service Meja Cafe] Gagal memperbarui status Meja Cafe #${matchedTx.cafeTableId}: ${cafeTblErr?.message || cafeTblErr}`,
          );
        }
      }

      // ── TRIGGER REAL-TIME KE LAYAR KASIR, CFD & CUSTOMER ─────────────
      // Dipancarkan SETELAH startSession tuntas agar saat browser kasir me-refetch data meja,
      // meja sudah 100% berstatus IN_USE (tidak ada jeda/delay lagi)
      try {
        this.eventsGateway.server.emit('payment_webhook_received', socketPayload);
        this.eventsGateway.server.emit('payment_notification_success', socketPayload);
        this.eventsGateway.server.emit('self_service_order_paid', {
          ...socketPayload,
          tableId: matchedTx.tableId || null,
          cafeTableId: matchedTx.cafeTableId || null,
          publicToken:
            startedTable?.publicToken ||
            matchedTx.table?.publicToken ||
            matchedTx.cafeTable?.publicToken,
          sessionSecret: startedTable?.activeSessionSecret || selfMeta?.sessionSecret,
        });

        const isSelfServicePayment = Boolean(selfMeta || selfCafeMeta || selfExtendMeta || selfBillMeta);

        // Layar CFD (depan kasir): HANYA tampilkan animasi pembayaran berhasil jika pembayaran dilakukan di kasir,
        // BUKAN pembayaran self-service QRIS mandiri dari HP customer di meja.
        if (!isSelfServicePayment) {
          this.eventsGateway.server.emit('cfd_payment_success', socketPayload);

          // Update state display CFD agar sinkron
          this.eventsGateway.server.emit('billing_payment_state', {
            ...socketPayload,
            remaining: socketPayload.remaining,
            paidAmount: socketPayload.paidAmount,
            status: socketPayload.status,
          });
        }
      } catch (err: any) {
        this.logger.error(`Failed to emit socket events: ${err?.message || err}`);
      }

      // ── BERSIHKAN PENDING SELF-SERVICE FLAGS SETELAH PELUNASAN ────────
      try {
        const freshTx = await this.transactionRepository.findOne({ where: { id: matchedTx.id } });
        if (freshTx?.billingDetails) {
          let detailsChanged = false;
          if (freshTx.billingDetails.pendingSelfServiceCafe) {
            freshTx.billingDetails.lastPaidSelfServiceCafe = {
              amount: freshTx.billingDetails.pendingSelfServiceCafe.amount,
              paidAt: new Date().toISOString(),
            };
            delete freshTx.billingDetails.pendingSelfServiceCafe;
            detailsChanged = true;
          }
          if (freshTx.billingDetails.pendingSelfServiceExtend) {
            delete freshTx.billingDetails.pendingSelfServiceExtend;
            detailsChanged = true;
          }
          if (freshTx.billingDetails.pendingSelfServiceBillPayment) {
            delete freshTx.billingDetails.pendingSelfServiceBillPayment;
            detailsChanged = true;
          }
          if (detailsChanged) {
            await this.transactionRepository.save(freshTx);
          }
        }

        // Broadcast status meja ter-update lengkap dengan item F&B / durasi baru ke kasir & client
        if (matchedTx.tableId) {
          const freshTable = await this.tableRepository.findOne({
            where: { id: matchedTx.tableId },
            relations: ['categoryRelation'],
          });
          if (freshTable) {
            await this.billiardService.attachTransactionData(freshTable);
            await this.billiardService.clearAllTablesCache();
            this.eventsGateway.server.emit('tableUpdate', freshTable);
            this.eventsGateway.server.emit('table_update', freshTable);
            this.eventsGateway.server.emit('table_updated', freshTable);
          }
        }
      } catch (cleanErr: any) {
        this.logger.error(`Error cleaning pending flags or broadcasting table: ${cleanErr?.message || cleanErr}`);
      }

      return {
        success: true,
        matched: true,
        message: `Pembayaran Rp ${amount.toLocaleString('id-ID')} berhasil dicocokkan & dilunaskan via ${sourceName}`,
        transactionId: matchedTx.id,
        invoiceNumber: matchedTx.invoiceNumber,
        tableName: tableName,
        amount: amount,
        source_name: sourceName,
        method: methodType,
        provider: provider,
      };
    }

    // 5. Jika TIDAK Ditemukan Tagihan yang Pas
    this.logger.warn(
      `[Webhook Notification] ⚠️ NO MATCH: Tidak ada tagihan pending dengan nominal pas Rp ${amount.toLocaleString('id-ID')}`,
    );

    // Kirim notifikasi broadcast ke kasir agar kasir tetap tahu ada uang masuk
    try {
      this.eventsGateway.server.emit('payment_webhook_unmatched', {
        amount,
        source_name: sourceName,
        provider,
        method: methodType,
        title: payload.title || 'Pembayaran Masuk',
        text: payload.text || '',
        timestamp: new Date().toISOString(),
      });
    } catch {}

    return {
      success: false,
      matched: false,
      message: `Notifikasi diterima, namun tidak ada tagihan kasir/meja pending dengan nominal Rp ${amount.toLocaleString('id-ID')}`,
      amount,
      source_name: sourceName,
    };
  }
}
