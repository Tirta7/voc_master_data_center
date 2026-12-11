import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import * as crypto from 'crypto';
import * as QRCode from 'qrcode';
import { QrisUtil } from '../license/qris.util';
import { SettingsService } from '../settings/settings.service';
import { CafeService } from '../cafe/cafe.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Not, IsNull, DataSource } from 'typeorm';
import { CafeTable, CafeTableStatus } from './entities/cafe-table.entity';
import {
  Transaction,
  TransactionStatus,
  TransactionType,
} from '../transaction/entities/transaction.entity';
import { OrderItem } from '../cafe/entities/order-item.entity';
import { Table, TableStatus } from '../billiard/entities/table.entity';
import { BilliardService } from '../billiard/billiard.service';
import { forwardRef, Inject } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

let invoiceCounter = 1;
function genInvoice() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `CAFE-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${String(invoiceCounter++).padStart(4, '0')}-${Math.floor(Math.random() * 1000)}`;
}

import { FinanceService } from '../finance/finance.service';
import { CashflowType } from '../finance/entities/cashflow.entity';
import { BilliardGateway } from '../socket/billiard.gateway';
import { TransactionService } from '../transaction/transaction.service';
import { ShiftService } from '../finance/shift.service';
import { AIService } from '../ai/ai.service';

@Injectable()
export class CafeTableService {
  private readonly logger = new Logger(CafeTableService.name);

  constructor(
    @InjectRepository(CafeTable)
    private cafeTableRepo: Repository<CafeTable>,

    @InjectRepository(Transaction)
    private transactionRepo: Repository<Transaction>,

    @InjectRepository(OrderItem)
    private orderItemRepo: Repository<OrderItem>,

    private financeService: FinanceService,
    private billiardGateway: BilliardGateway,
    private transactionService: TransactionService,
    private shiftService: ShiftService,

    @Inject(forwardRef(() => BilliardService))
    private billiardService: BilliardService,

    @Inject(forwardRef(() => CafeService))
    private cafeService: CafeService,

    private readonly settingsService: SettingsService,
    private readonly dataSource: DataSource,
    private readonly aiService: AIService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private openingSessions = new Set<number>();
  private checkingOut = new Set<number>();

  // ── CRUD ─────────────────────────────────────────────────────────────────

  /**
   * Optimized findAll() for scalability - single query with JOINs
   * Previously had N+1 problem: 1 + N queries for N tables
   * Now uses single query with LEFT JOINs
   */
  async findAll(): Promise<
    (CafeTable & { activeTransaction?: any; grandTotal: number })[]
  > {
    // 1. Fetch all cafe tables
    const tables = await this.cafeTableRepo.find({
      where: { deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });

    // 2. Extract active transaction IDs
    const activeTxIds = tables
      .map((t) => t.currentTransactionId)
      .filter((id) => id != null);

    // 3. Fetch active transactions in a single batch query
    let activeTransactions: Transaction[] = [];
    if (activeTxIds.length > 0) {
      activeTransactions = await this.transactionRepo.find({
        where: {
          id: In(activeTxIds),
          status: In([
            TransactionStatus.UNPAID,
            TransactionStatus.PARTIAL,
            TransactionStatus.PAID,
          ]),
        },
        relations: [
          'orderItems',
          'orderItems.menuItem',
          'orderItems.menuItem.category',
          'openedBy',
          'createdBy',
          'member',
          'member.tier',
        ],
      });
    }

    // 4. Map transactions back to tables
    return tables.map((t) => {
      const activeTransaction =
        activeTransactions.find((tx) => tx.id === t.currentTransactionId) ||
        null;
      const grandTotal = activeTransaction
        ? Number(activeTransaction.grandTotal || 0)
        : 0;
      return { ...t, type: 'cafe', activeTransaction, grandTotal };
    });
  }

  async create(data: {
    tableName: string;
    capacity?: number;
  }): Promise<CafeTable> {
    const tableName = data.tableName?.trim();
    if (!tableName) throw new BadRequestException('Nama meja harus diisi.');

    const existing = await this.cafeTableRepo
      .createQueryBuilder('table')
      .where('LOWER(table.tableName) = LOWER(:tableName)', { tableName })
      .getOne();
    if (existing)
      throw new BadRequestException(
        `Meja dengan nama "${tableName}" sudah ada.`,
      );

    const table = this.cafeTableRepo.create({
      tableName: tableName,
      capacity: data.capacity ?? 4,
      status: CafeTableStatus.AVAILABLE,
    });
    const savedTable = await this.cafeTableRepo.save(table);
    this.billiardGateway.broadcastTableUpdate({
      ...savedTable,
      type: 'cafe',
      _action: 'ADD',
    });
    return savedTable;
  }

  async bulkGenerateTables(params: {
    count: number;
    prefix: string;
    startIndex: number;
    capacity?: number;
  }) {
    const { count, prefix, startIndex, capacity } = params;
    if (!prefix || count < 1) {
      throw new BadRequestException('Parameter tidak valid untuk bulk generate.');
    }

    let createdCount = 0;
    const skippedNames: string[] = [];

    for (let i = 0; i < count; i++) {
      const idx = startIndex + i;
      const tName = `${prefix.trim()} ${idx}`;

      const existing = await this.cafeTableRepo
        .createQueryBuilder('table')
        .where('LOWER(table.tableName) = LOWER(:tableName)', { tableName: tName.toLowerCase() })
        .getOne();

      if (existing) {
        skippedNames.push(tName);
        continue;
      }

      const table = this.cafeTableRepo.create({
        tableName: tName,
        capacity: capacity ?? 4,
        status: CafeTableStatus.AVAILABLE,
      });

      const savedTable = await this.cafeTableRepo.save(table);
      
      this.billiardGateway.broadcastTableUpdate({
        ...savedTable,
        type: 'cafe',
        _action: 'ADD',
      });

      createdCount++;
    }

    return {
      created: createdCount,
      skipped: skippedNames,
    };
  }

  async update(
    id: number,
    data: Partial<{ tableName: string; capacity: number }>,
  ): Promise<CafeTable> {
    const table = await this.cafeTableRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!table) throw new NotFoundException(`Meja Cafe #${id} tidak ditemukan`);

    if (data.tableName) {
      const tableName = data.tableName.trim();
      const existing = await this.cafeTableRepo
        .createQueryBuilder('table')
        .where(
          'LOWER(table.tableName) = LOWER(:tableName) AND table.id != :id',
          { tableName, id },
        )
        .getOne();
      if (existing)
        throw new BadRequestException(
          `Meja dengan nama "${tableName}" sudah ada.`,
        );
      table.tableName = tableName;
    }

    if (data.capacity !== undefined) table.capacity = data.capacity;

    const savedTable = await this.cafeTableRepo.save(table);
    this.billiardGateway.broadcastTableUpdate({
      ...savedTable,
      type: 'cafe',
      _action: 'UPDATE',
    });
    return savedTable;
  }

  async remove(id: number): Promise<void> {
    const table = await this.cafeTableRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!table) throw new NotFoundException(`Meja Cafe #${id} tidak ditemukan`);
    if (table.status !== CafeTableStatus.AVAILABLE)
      throw new BadRequestException(
        `Meja tidak bisa dihapus karena statusnya masih ${table.status}. Harap selesaikan sesi/pembayaran terlebih dahulu.`,
      );

    // Soft delete: set deletedAt and rename to avoid unique constraint conflicts
    const timestamp = new Date().getTime();
    table.deletedAt = new Date();
    table.tableName = `${table.tableName} (DELETED-${timestamp})`;
    await this.cafeTableRepo.save(table);
    this.billiardGateway.broadcastTableUpdate({
      id,
      type: 'cafe',
      _action: 'DELETE',
    } as any);
  }

  // ── Session Management ────────────────────────────────────────────────────

  async openSession(
    id: number,
    customerName?: string,
    userId?: number,
    memberId?: number,
  ): Promise<{ cafeTable: CafeTable; transaction: Transaction }> {
    if (this.openingSessions.has(id)) {
      throw new ConflictException('Meja sedang dalam proses pembukaan sesi.');
    }
    this.openingSessions.add(id);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const table = await queryRunner.manager.findOne(CafeTable, {
        where: { id, deletedAt: IsNull() },
      });
      if (!table)
        throw new NotFoundException(`Meja Cafe #${id} tidak ditemukan`);
      if (table.status === CafeTableStatus.OCCUPIED)
        throw new BadRequestException('Meja sudah terpakai');

      if (memberId) {
        // 1. Cek sesi meja billiard yang sedang berjalan
        const activeBilliard = await queryRunner.manager.findOne(Table, {
          where: { memberId, status: Not(TableStatus.AVAILABLE) },
        });
        if (activeBilliard) {
          throw new ConflictException(
            `Member ini sedang aktif digunakan di Meja Billiard ${activeBilliard.tableName}. Harap selesaikan sesi sebelumnya terlebih dahulu.`,
          );
        }

        // 2. Cek transaksi aktif meja cafe lain
        const activeCafeSession = await queryRunner.manager.findOne(Transaction, {
          where: {
            memberId,
            status: In([TransactionStatus.UNPAID, TransactionStatus.PARTIAL]),
          },
          relations: ['cafeTable', 'table'],
        });
        if (activeCafeSession) {
          const tableLabel = activeCafeSession.cafeTable?.tableName
            ? `Meja Cafe ${activeCafeSession.cafeTable.tableName}`
            : activeCafeSession.table?.tableName
            ? `Meja Billiard ${activeCafeSession.table.tableName}`
            : 'meja lain';
          throw new ConflictException(
            `Member ini sedang digunakan di ${tableLabel}. Harap selesaikan sesi sebelumnya terlebih dahulu.`,
          );
        }
      }

      const activeDay = await this.shiftService.getOrCreateActiveBusinessDay();
      const activeShift = userId ? await this.shiftService.getActiveShift(userId) : null;

      // Pemilik komisi: waiter yang ditugaskan di meja ini (jika ada), selain itu akun yang
      // MEMBUKA meja. Diisi eksplisit agar saat pembayaran (createdByUserId ditimpa kasir)
      // komisi tidak berpindah ke akun kasir.
      const assignedWaiterId = await this.shiftService.findAssignedWaiterForTable('CAFE', id);

      const tx = queryRunner.manager.create(Transaction, {
        invoiceNumber: genInvoice(),
        customerName: customerName ?? undefined,
        cafeTableId: id,
        status: TransactionStatus.UNPAID,
        type: TransactionType.CAFE,
        cafeTotal: 0,
        billiardTotal: 0,
        grandTotal: 0,
        sessionType: 'cafe-only',
        startTime: new Date(),
        openedByUserId: userId ?? null,
        createdByUserId: userId ?? null,
        commissionUserId: assignedWaiterId ?? userId ?? null,
        memberId: memberId ?? null,
        businessDayId: activeDay.id,
        shiftId: activeShift?.id ?? null,
      });
      const savedTx = await queryRunner.manager.save(tx);

      table.status = CafeTableStatus.OCCUPIED;
      table.currentTransactionId = savedTx.id;
      table.currentCustomer = customerName ?? null;
      await queryRunner.manager.save(table);

      await queryRunner.commitTransaction();

      this.billiardGateway.broadcastTableUpdate({ ...table, type: 'cafe' });

      // Trigger AI Upselling Prompt
      this.aiService.broadcastUpsellPrompt(id, table.tableName);

      // Notifikasi: tampilkan nama KASIR yang sedang shift aktif, bukan user yang buka meja
      let cashierName = 'Admin';
      try {
        const activeCashierShift = await this.shiftService.findActiveCashierShift();
        if (activeCashierShift?.user?.name) {
          cashierName = activeCashierShift.user.name;
        } else if (userId) {
          // Fallback: nama user pembuka meja (misal waiter)
          const userRepo = this.dataSource.getRepository('User');
          const userRecord = await userRepo.findOne({ where: { id: userId }, select: ['name', 'fullName'] } as any);
          cashierName = (userRecord as any)?.name || (userRecord as any)?.fullName || activeShift?.user?.name || 'Admin';
        } else if (activeShift?.user?.name) {
          cashierName = activeShift.user.name;
        }
      } catch (e) {
        cashierName = activeShift?.user?.name || 'Admin';
      }

      this.eventEmitter.emit('session.started', {
        tableName: table.tableName,
        customerName: customerName ?? 'Tamu',
        tableType: 'Cafe',
        cashierName: cashierName,
        userName: cashierName,
      });

      return { cafeTable: table, transaction: savedTx };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
      this.openingSessions.delete(id);
    }
  }

  async getActiveTransaction(id: number): Promise<Transaction | null> {
    const table = await this.cafeTableRepo.findOne({ where: { id } });
    if (!table || !table.currentTransactionId) return null;

    return this.transactionRepo.findOne({
      where: {
        id: table.currentTransactionId,
        status: In([TransactionStatus.UNPAID, TransactionStatus.PARTIAL]),
      },
      relations: [
        'orderItems',
        'orderItems.menuItem',
        'orderItems.menuItem.category',
        'member',
        'member.tier',
      ],
    });
  }

  // ── Transfer to Billiard ─────────────────────────────────────────────────

  async transferToBilliard(
    cafeTableId: number,
    billiardTableId: number,
  ): Promise<{ billiardTransaction: Transaction }> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // 1. Get data within transaction
      const cafeTable = await queryRunner.manager.findOne(CafeTable, {
        where: { id: cafeTableId },
      });
      if (!cafeTable)
        throw new NotFoundException(
          `Meja Cafe #${cafeTableId} tidak ditemukan`,
        );
      if (
        cafeTable.status !== CafeTableStatus.OCCUPIED ||
        !cafeTable.currentTransactionId
      )
        throw new BadRequestException('Meja cafe tidak memiliki sesi aktif');

      const cafeTxId = cafeTable.currentTransactionId;

      const billiardTx = await queryRunner.manager.findOne(Transaction, {
        where: { tableId: billiardTableId, status: TransactionStatus.UNPAID },
      });
      if (!billiardTx)
        throw new BadRequestException(
          'Meja billiard tujuan tidak memiliki sesi aktif.',
        );

      // 2. Move items
      await queryRunner.manager.update(
        OrderItem,
        { transactionId: cafeTxId },
        { transactionId: billiardTx.id },
      );

      // 3. Clear source cafe table
      cafeTable.status = CafeTableStatus.AVAILABLE;
      cafeTable.currentTransactionId = null;
      cafeTable.currentCustomer = null;
      await queryRunner.manager.save(cafeTable);

      // 4. Update source tx status
      await queryRunner.manager.update(Transaction, cafeTxId, {
        status: TransactionStatus.CANCELLED,
        remarks: 'MOVED CAFE TO BILLIARD TABLE',
        cafeTotal: 0,
        serviceChargeAmount: 0,
        vatAmount: 0,
        roundingAmount: 0,
        grandTotal: 0,
      });

      await queryRunner.commitTransaction();

      // 5. Success broadcast (outside tx)
      await this.transactionService.updateTotals(billiardTx.id);
      this.billiardGateway.broadcastTableUpdate({ ...cafeTable, type: 'cafe' });

      const billiardTable =
        await this.billiardService.getTableById(billiardTableId);
      if (billiardTable) {
        await this.billiardService.attachTransactionData(billiardTable);
        this.billiardGateway.broadcastTableUpdate(billiardTable);
      }

      const updated = await this.transactionService.getTransactionById(
        billiardTx.id,
      );
      return { billiardTransaction: updated };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  // ── Checkout ─────────────────────────────────────────────────────────────

  async checkout(
    cafeTableId: number,
    paymentData: { method: string; amount: number },
    userId?: number,
  ): Promise<Transaction> {
    const cafeTable = await this.cafeTableRepo.findOneBy({ id: cafeTableId });
    if (!cafeTable || !cafeTable.currentTransactionId)
      throw new BadRequestException('Tidak ada sesi aktif di meja ini');

    const tx = await this.transactionRepo.findOne({
      where: { id: cafeTable.currentTransactionId },
      relations: [
        'orderItems',
        'orderItems.menuItem',
        'orderItems.menuItem.category',
      ],
    });
    if (!tx) throw new NotFoundException('Transaksi tidak ditemukan');

    // Recalculate total from order items
    const cafeTotal =
      tx.orderItems?.reduce(
        (s, i) => s + Number(i.priceAtOrder) * i.quantity,
        0,
      ) || 0;
    tx.cafeTotal = cafeTotal;
    tx.grandTotal = cafeTotal;
    tx.paidAmount = paymentData.amount;
    tx.status = TransactionStatus.PAID;
    tx.endTime = new Date();
    tx.paymentDetails = [
      { method: paymentData.method, amount: paymentData.amount },
    ];
    if (userId) tx.createdByUserId = userId; // The person who handles the payment/checkout
    await this.transactionRepo.save(tx);

    cafeTable.status = CafeTableStatus.AVAILABLE;
    cafeTable.currentTransactionId = null;
    cafeTable.currentCustomer = null;
    await this.cafeTableRepo.save(cafeTable);
    this.billiardGateway.broadcastTableUpdate({ ...cafeTable, type: 'cafe' });

    // Log financial cashflow
    await this.financeService.logCashflow({
      amount: tx.paidAmount,
      type: CashflowType.IN,
      source: 'sale:cafe',
      referenceId: tx.invoiceNumber,
      description: `Payment for INV: ${tx.invoiceNumber} (${paymentData.method})`,
      businessDayId: tx.businessDayId ?? undefined,
      shiftId: tx.shiftId ?? undefined,
    });

    return tx;
  }

  // ── Close / Force Close ───────────────────────────────────────────────────

  async closeSession(cafeTableId: number): Promise<void> {
    const cafeTable = await this.cafeTableRepo.findOneBy({ id: cafeTableId });
    if (!cafeTable) throw new NotFoundException('Meja tidak ditemukan');
    if (cafeTable.currentTransactionId) {
      const tx = await this.transactionRepo.findOneBy({
        id: cafeTable.currentTransactionId,
      });
      // Hanya batalkan transaksi jika benar-benar UNPAID & belum ada pembayaran.
      // Jika sudah PAID (mis. Self-Order QR Mandiri), JANGAN batalkan transaksinya — cukup kosongkan meja!
      if (
        tx &&
        tx.status === TransactionStatus.UNPAID &&
        Number(tx.paidAmount || 0) === 0
      ) {
        await this.transactionRepo.update(cafeTable.currentTransactionId, {
          status: TransactionStatus.CANCELLED,
          remarks: 'CANCEL ORDER',
        });
      }
    }
    cafeTable.status = CafeTableStatus.AVAILABLE;
    cafeTable.currentTransactionId = null;
    cafeTable.currentCustomer = null;
    await this.cafeTableRepo.save(cafeTable);
    this.billiardGateway.broadcastTableUpdate({ ...cafeTable, type: 'cafe' });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  CUSTOMER SELF-SERVICE: CAFE TABLE QR & F&B ORDERING VIA QRIS
  // ═══════════════════════════════════════════════════════════════════════════

  private generatePublicToken(): string {
    return 'cf_' + crypto.randomBytes(5).toString('hex');
  }

  async findCafeTableByIdOrToken(idOrToken: string | number): Promise<CafeTable> {
    const raw = String(idOrToken ?? '').trim();
    if (!raw) {
      throw new NotFoundException('Meja Cafe tidak ditemukan.');
    }

    let table: CafeTable | null = null;
    if (/^\d+$/.test(raw)) {
      table = await this.cafeTableRepo.findOne({
        where: { id: Number(raw), deletedAt: IsNull() },
      });
    } else {
      table = await this.cafeTableRepo.findOne({
        where: { publicToken: raw, deletedAt: IsNull() },
      });
    }

    if (!table) {
      throw new NotFoundException('Meja Cafe tidak ditemukan atau QR Code sudah tidak berlaku.');
    }

    if (!table.publicToken) {
      table.publicToken = this.generatePublicToken();
      await this.cafeTableRepo.save(table);
    }

    return table;
  }

  async regeneratePublicToken(id: number): Promise<CafeTable> {
    const table = await this.cafeTableRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!table) {
      throw new NotFoundException(`Meja Cafe #${id} tidak ditemukan.`);
    }

    table.publicToken = this.generatePublicToken();
    const saved = await this.cafeTableRepo.save(table);
    this.billiardGateway.broadcastTableUpdate({ ...saved, type: 'cafe' });
    return saved;
  }

  async getCafeTableQrCode(id: number, reqBaseUrl?: string) {
    const table = await this.cafeTableRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!table) {
      throw new NotFoundException(`Meja Cafe #${id} tidak ditemukan.`);
    }

    if (!table.publicToken) {
      table.publicToken = this.generatePublicToken();
      await this.cafeTableRepo.save(table);
    }

    let baseUrl = 'http://localhost:3000';
    if (reqBaseUrl) {
      try {
        baseUrl = new URL(reqBaseUrl).origin;
      } catch {
        baseUrl = reqBaseUrl.replace(/\/+$/, '');
      }
    }
    const playUrl = `${baseUrl}/play/cafe/${table.publicToken}`;

    const qrDataUrl = await QRCode.toDataURL(playUrl, {
      margin: 1,
      width: 400,
      color: { dark: '#000000', light: '#ffffff' },
    });

    return {
      tableId: table.id,
      tableName: table.tableName,
      publicToken: table.publicToken,
      url: playUrl,
      qrCodeDataUrl: qrDataUrl,
    };
  }

  async getSelfServiceCafeTableInfo(idOrToken: string | number) {
    const table = await this.findCafeTableByIdOrToken(idOrToken);
    const settings = await this.settingsService.getSettings();

    // Ambil pesanan aktif meja cafe jika sedang digunakan
    let activeOrders: any[] = [];
    if (table.currentTransactionId) {
      const activeTx = await this.transactionRepo.findOne({
        where: { id: table.currentTransactionId },
        relations: ['orderItems', 'orderItems.menuItem'],
      });
      if (activeTx?.orderItems?.length) {
        activeOrders = activeTx.orderItems
          .filter((item) => item.status !== 'CANCELLED')
          .map((item) => ({
            id: item.id,
            name: item.menuItem?.name || item.customName || 'Menu',
            quantity: item.quantity,
            price: Number(item.priceAtOrder || 0),
            subtotal: Number(item.priceAtOrder || 0) * item.quantity,
            status: item.status,
            isPaid: item.isPaid,
            note: item.note || null,
            createdAt: item.createdAt,
          }));
      }
    }

    return {
      table: {
        id: table.id,
        tableName: table.tableName,
        capacity: table.capacity,
        publicToken: table.publicToken,
        status: table.status,
        currentCustomer: table.currentCustomer || null,
      },
      activeOrders,
      merchant: {
        name: settings.businessName || 'VOC BILLIARD & CAFE',
        address: settings.address || '',
        hasQris: Boolean(settings.clientQrisString),
        ppnPercentage: Number(settings.ppnPercentage || 0),
        serviceChargePercentage: Number(settings.serviceChargePercentage || 0),
        roundingKelipatan: Number(settings.roundingKelipatan || 0),
      },
    };
  }

  async createSelfServiceCafeOrder(
    idOrToken: string | number,
    dto: { customerName?: string; items: { id: number; quantity: number; note?: string }[] },
  ) {
    if (!dto.items || !Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException('Pilih setidaknya 1 menu makanan atau minuman.');
    }

    const table = await this.findCafeTableByIdOrToken(idOrToken);

    // Ambil detail menu aktif dari database
    const rawItems = await this.cafeService.getAllMenuItems(false);
    const itemMap = new Map(rawItems.map((i) => [i.id, i]));

    let totalBase = 0;
    const validatedItems: {
      id: number;
      name: string;
      quantity: number;
      price: number;
      subtotal: number;
      note?: string;
    }[] = [];

    for (const entry of dto.items) {
      const qty = Math.max(1, Math.round(Number(entry.quantity) || 1));
      const menuItem = itemMap.get(entry.id);
      if (!menuItem) {
        throw new BadRequestException(`Menu dengan ID #${entry.id} tidak ditemukan atau sedang tidak aktif.`);
      }

      if (
        menuItem.category?.name?.toUpperCase() === 'STORE' &&
        menuItem.stockQuantity !== null &&
        menuItem.stockQuantity !== undefined
      ) {
        if (Number(menuItem.stockQuantity) < qty) {
          throw new BadRequestException(
            `Stok "${menuItem.name}" tidak mencukupi (sisa ${Number(menuItem.stockQuantity)} pcs).`,
          );
        }
      }

      const itemPrice = Number(
        menuItem.isDiscountActive && menuItem.discountPrice ? menuItem.discountPrice : menuItem.price,
      );
      const subtotal = Math.round(itemPrice * qty);
      totalBase += subtotal;

      validatedItems.push({
        id: menuItem.id,
        name: menuItem.name,
        quantity: qty,
        price: itemPrice,
        subtotal,
        note: entry.note?.trim() || undefined,
      });
    }

    if (totalBase <= 0) {
      throw new BadRequestException('Total pesanan tidak valid.');
    }

    const settings = await this.settingsService.getSettings();
    if (!settings.clientQrisString) {
      throw new BadRequestException(
        'QRIS Toko belum disetel oleh admin kasir. Silakan pesan langsung ke waiter/kasir.',
      );
    }

    // Service Charge + PPN + pembulatan (rumus sama dengan kasir)
    const charges = await this.transactionService.computeSelfServiceCharges(totalBase);

    // Cari kode unik 1..499 agar nominal QRIS tidak bentrok
    const existingUnpaid = await this.transactionRepo.find({
      where: { status: In([TransactionStatus.UNPAID, TransactionStatus.PARTIAL]) },
      select: ['grandTotal', 'billingDetails'],
    });
    const takenAmounts = new Set<number>();
    for (const t of existingUnpaid) {
      takenAmounts.add(Math.round(Number(t.grandTotal || 0)));
      const bd: any = t.billingDetails;
      if (bd?.pendingSelfServiceCafe?.amount) {
        takenAmounts.add(Math.round(Number(bd.pendingSelfServiceCafe.amount)));
      }
    }

    let uniqueCode = Math.floor(Math.random() * 300) + 1;
    let finalAmount = charges.total + uniqueCode;
    let tries = 0;
    while (takenAmounts.has(finalAmount) && tries < 60) {
      uniqueCode = Math.floor(Math.random() * 499) + 1;
      finalAmount = charges.total + uniqueCode;
      tries++;
    }

    const dynamicQris = QrisUtil.generateDynamicQris(settings.clientQrisString, finalAmount);
    const qrCodeDataUrl = await QRCode.toDataURL(dynamicQris, {
      margin: 1,
      width: 360,
      color: { dark: '#000000', light: '#ffffff' },
    });

    const customerName =
      dto.customerName?.trim() || table.currentCustomer || `Tamu ${table.tableName}`;

    // Cek apakah meja cafe sudah memiliki transaksi aktif (termasuk sesi QR Mandiri yang sudah PAID)
    let targetTx: Transaction | null = null;
    if (table.status === CafeTableStatus.OCCUPIED && table.currentTransactionId) {
      targetTx = await this.transactionRepo.findOne({
        where: {
          id: table.currentTransactionId,
          status: In([
            TransactionStatus.UNPAID,
            TransactionStatus.PARTIAL,
            TransactionStatus.PAID,
          ]),
        },
      });
    }

    const selfServiceCafeMeta = {
      selfServiceCafe: true,
      isCafeTable: true,
      cafeTableId: table.id,
      tableName: table.tableName,
      publicToken: table.publicToken,
      customerName,
      items: validatedItems,
      basePrice: totalBase,
      charges,
      uniqueCode,
      amount: finalAmount,
      dynamicQris,
      createdAt: new Date().toISOString(),
    };

    if (targetTx) {
      // Unified Billing: tempelkan ke transaksi aktif Meja Cafe
      targetTx.billingDetails = {
        ...(targetTx.billingDetails || {}),
        pendingSelfServiceCafe: selfServiceCafeMeta,
      };
      await this.transactionRepo.save(targetTx);

      this.logger.log(
        `[Self-Service Meja Cafe] Unified to active TX #${targetTx.invoiceNumber} | ${table.tableName} | Tamu: ${customerName} | Total: Rp ${finalAmount.toLocaleString('id-ID')} (Unik: +${uniqueCode})`,
      );

      return {
        success: true,
        transactionId: targetTx.id,
        invoiceNumber: targetTx.invoiceNumber,
        cafeTableId: table.id,
        tableName: table.tableName,
        customerName,
        items: validatedItems,
        itemCount: validatedItems.reduce((acc, i) => acc + i.quantity, 0),
        basePrice: totalBase,
        charges,
        uniqueCode,
        amount: finalAmount,
        qrisString: dynamicQris,
        qrCodeDataUrl,
        isUnified: true,
      };
    }

    // Standalone prepaid transaction untuk Meja Cafe yang masih AVAILABLE
    const activeDay = await this.shiftService.getOrCreateActiveBusinessDay();
    const assignedWaiterId = await this.shiftService.findAssignedWaiterForTable('CAFE', table.id);

    const newTx = this.transactionRepo.create({
      invoiceNumber: genInvoice(),
      customerName,
      cafeTableId: table.id,
      status: TransactionStatus.UNPAID,
      type: TransactionType.CAFE,
      cafeTotal: totalBase,
      billiardTotal: 0,
      grandTotal: finalAmount,
      serviceChargeAmount: charges.serviceCharge,
      vatAmount: charges.vat,
      roundingAmount: charges.rounding,
      sessionType: 'cafe-self-service',
      startTime: new Date(),
      openedByUserId: 1,
      createdByUserId: 1,
      commissionUserId: assignedWaiterId ?? 1,
      businessDayId: activeDay.id,
      billingDetails: selfServiceCafeMeta,
      paymentDetails: [selfServiceCafeMeta],
      remarks: `[SELF-SERVICE CAFE] ${table.tableName} - ${customerName} (${validatedItems.length} menu)`,
    });

    const savedTx = await this.transactionRepo.save(newTx);

    this.logger.log(
      `[Self-Service Meja Cafe] Order created: TX #${savedTx.invoiceNumber} | ${table.tableName} | Tamu: ${customerName} | Total: Rp ${finalAmount.toLocaleString('id-ID')} (Unik: +${uniqueCode})`,
    );

    return {
      success: true,
      transactionId: savedTx.id,
      invoiceNumber: savedTx.invoiceNumber,
      cafeTableId: table.id,
      tableName: table.tableName,
      customerName,
      items: validatedItems,
      itemCount: validatedItems.reduce((acc, i) => acc + i.quantity, 0),
      basePrice: totalBase,
      charges,
      uniqueCode,
      amount: finalAmount,
      qrisString: dynamicQris,
      qrCodeDataUrl,
      isUnified: false,
    };
  }

  async getSelfServiceCafeOrderStatus(txId: number, expectedAmount?: number) {
    const tx = await this.transactionRepo.findOne({
      where: { id: txId },
      relations: ['cafeTable'],
    });
    if (!tx) {
      throw new NotFoundException('Transaksi tidak ditemukan.');
    }

    const bd: any = tx.billingDetails || {};
    const pendingCafe = bd.pendingSelfServiceCafe;

    // Standalone order: WAJIB cek tx.status === PAID (tidak boleh asumsi dari !pendingCafe)
    // Unified order (meja cafe sedang OCCUPIED): cek apakah webhook sudah mencatat lastPaidSelfServiceCafe dengan nominal yang cocok
    let isPaid = tx.status === TransactionStatus.PAID;
    if (!isPaid && expectedAmount && bd.lastPaidSelfServiceCafe && !pendingCafe) {
      const lastPaidAmt = Math.round(Number(bd.lastPaidSelfServiceCafe.amount || 0));
      if (lastPaidAmt === Math.round(expectedAmount)) {
        isPaid = true;
      }
    }

    return {
      transactionId: tx.id,
      invoiceNumber: tx.invoiceNumber,
      status: isPaid ? 'PAID' : tx.status,
      isPaid,
      tableName: tx.cafeTable?.tableName || null,
    };
  }
}
