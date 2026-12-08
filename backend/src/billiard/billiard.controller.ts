import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Put,
  Patch,
  Delete,
  Logger,
  UseGuards,
  Request,
  Query,
  UploadedFile,
  UseInterceptors,
  Res,
  ParseIntPipe,
  ForbiddenException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '@nestjs/passport';
import { MessagePattern, Payload, Ctx, MqttContext } from '@nestjs/microservices';
import { BilliardService } from './billiard.service';
import { BilliardGateway } from '../socket/billiard.gateway';
import { Table, TableStatus } from './entities/table.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import type { Response } from 'express';
import { LicenseService } from '../license/license.service';

@Controller('billiard')
export class BilliardController {
  private readonly logger = new Logger(BilliardController.name);

  constructor(
    private readonly billiardService: BilliardService,
    private readonly billiardGateway: BilliardGateway,
    @InjectRepository(Table)
    private readonly tableRepository: Repository<Table>,
    private readonly licenseService: LicenseService,
  ) {}

  // ✅ DEBUG: Endpoint untuk cek isi database meja
  @Get('debug/dump-config')
  async debugDump() {
    const tables = await this.tableRepository.find({ where: { deletedAt: IsNull() } });
    return tables.map(t => ({
      id: t.id,
      name: t.tableName,
      mac: t.macAddress,
      gateway: t.espnowGatewayMac,
      relay: t.relayPin,
      hw: t.hardwareType
    }));
  }

  @Post('debug/online/:tableId')
  async debugForceOnline(@Param('tableId') tableId: string) {
    const id = Number(tableId);
    this.billiardGateway.handleHeartbeat(id, {
      online: true, lightState: false, status: 'OFF',
      hwType: 'ESPNOW_NODE', mode: 'OTOMATIS', masterEnabled: true,
      tableIdentity: `Debug Table ${id}`, isRetained: false,
    });
    return { ok: true, tableId: id, message: `Heartbeat ONLINE sent for table ${id}` };
  }

  @MessagePattern('billiard/table/+/status')
  async handleTableStatus(@Payload() data: any, @Ctx() context: MqttContext) {
    const topic = context.getTopic();
    const parts = topic.split('/');
    const idOrMac = parts[2];

    this.logger.debug(`Received status: ${idOrMac} → ${JSON.stringify(data)}`);

    // ✅ v7.2: Jika topic berupa MAC Address → SELALU gunakan MAC lookup
    // JANGAN gunakan data.tableId karena itu adalah relayPin (Mesa ID),
    // BUKAN database ID. Contoh: Meja 4 punya relayPin=4 tapi DB ID=14.
    if (isNaN(Number(idOrMac))) {
      await this.billiardService.handleHeartbeatByMac(idOrMac, { ...data, online: true });
      return;
    }

    // Jika topic berupa angka (Database Table ID)
    await this.billiardService.handleHeartbeat(Number(idOrMac), { ...data, online: true });
  }

  @Get('tables')
  async getAllTables(@Res({ passthrough: true }) res: Response) {
    // ⚡ Table list: jangan di-cache lama karena status meja berubah real-time
    // Tapi 2 detik cukup untuk menghindari burst request dari banyak client
    res.setHeader('Cache-Control', 'public, max-age=2, stale-while-revalidate=5');
    return this.billiardService.getAllTables();
  }

  @Get('suggested-id')
  async getSuggestedId() {
    const nextId = await this.billiardService.getSuggestedMesaId();
    return { nextId };
  }

  @Get('tables/:id')
  async getTable(@Param('id') id: number) {
    return this.billiardService.getTableById(id);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  CUSTOMER SELF-SERVICE ENDPOINTS (PUBLIC) - SYNC
  // ═══════════════════════════════════════════════════════════════════════════

  @Get('self-service/table/:idOrToken')
  async getSelfServiceTable(
    @Param('idOrToken') idOrToken: string,
    @Query('sessionSecret') sessionSecret?: string,
  ) {
    return this.billiardService.getSelfServiceTableInfo(idOrToken, sessionSecret);
  }

  @Get('self-service/table/:idOrToken/my-orders')
  async getSelfServiceMyOrders(
    @Param('idOrToken') idOrToken: string,
    @Query('sessionSecret') sessionSecret?: string,
  ) {
    return this.billiardService.getSelfServiceMyOrders(idOrToken, sessionSecret);
  }

  @Post('self-service/table/:idOrToken/order')
  async createSelfServiceOrder(
    @Param('idOrToken') idOrToken: string,
    @Body() body: { customerName: string; packageId: number; durationMinutes?: number; pin?: string },
  ) {
    return this.billiardService.createSelfServiceOrder(idOrToken, body);
  }

  @Post('self-service/table/:idOrToken/claim-session')
  async claimSession(
    @Param('idOrToken') idOrToken: string,
    @Body('identifier') identifier: string,
  ) {
    return this.billiardService.claimSession(idOrToken, identifier);
  }

  @Get('self-service/order/:orderId/status')
  async getSelfServiceOrderStatus(@Param('orderId', ParseIntPipe) orderId: number) {
    return this.billiardService.getSelfServiceOrderStatus(orderId);
  }

  @Get('self-service/table/:id/qr')
  async getTableQr(
    @Param('id', ParseIntPipe) id: number,
    @Request() req: any,
  ) {
    const origin =
      (req.query?.baseUrl as string) ||
      req.headers.origin ||
      req.headers.referer ||
      `http://${req.headers.host}`;
    return this.billiardService.getTableQrCode(id, origin);
  }

  @Post('tables/:id/regenerate-token')
  @UseGuards(AuthGuard('jwt'))
  async regenerateTableToken(@Param('id', ParseIntPipe) id: number) {
    return this.billiardService.regenerateTableToken(id);
  }

  @Post('tables/consolidate')
  async consolidateTables() {
    await this.billiardService.consolidateActiveTableTransactions();
    return { success: true, message: 'Konsolidasi tagihan meja berhasil disatukan.' };
  }

  @Get('self-service/menu')
  async getSelfServiceMenu() {
    return this.billiardService.getSelfServiceMenu();
  }

  @Post('self-service/table/:idOrToken/cafe-order')
  async createSelfServiceCafeOrder(
    @Param('idOrToken') idOrToken: string,
    @Body() body: { customerName?: string; items: { id: number; quantity: number; note?: string }[]; sessionSecret?: string },
  ) {
    return this.billiardService.createSelfServiceCafeOrder(idOrToken, body);
  }

  @Post('self-service/table/:idOrToken/extend-order')
  async createSelfServiceExtendOrder(
    @Param('idOrToken') idOrToken: string,
    @Body() body: { packageId?: number; durationMinutes?: number; sessionSecret?: string },
  ) {
    return this.billiardService.createSelfServiceExtendOrder(idOrToken, body);
  }

  @Post('self-service/table/:idOrToken/pay-bill-order')
  async createSelfServiceBillPaymentOrder(
    @Param('idOrToken') idOrToken: string,
    @Body() body: { sessionSecret?: string },
  ) {
    return this.billiardService.createSelfServiceBillPaymentOrder(idOrToken, body?.sessionSecret);
  }

  @Post('self-service/table/:idOrToken/notify-cashier-arrival')
  async notifyCashierArrival(
    @Param('idOrToken') idOrToken: string,
    @Body() body: { sessionSecret?: string },
  ) {
    return this.billiardService.notifyCashierArrival(idOrToken, body?.sessionSecret);
  }

  @Get('packages')
  @UseGuards(AuthGuard('jwt'))
  async getPackages(@Query('all') all?: string) {
    // ⚡ No HTTP cache — packages must always return fresh data after CRUD operations
    return this.billiardService.getPackages(all === 'true');
  }

  @Post('packages')
  @UseGuards(AuthGuard('jwt'))
  async createPackage(@Body() data: any) {
    return this.billiardService.createPackage(data);
  }

  @Post('packages/import')
  @UseGuards(AuthGuard('jwt'))
  @UseInterceptors(FileInterceptor('file'))
  async importPackages(@UploadedFile() file: Express.Multer.File) {
    return this.billiardService.importPackagesFromExcel(file);
  }

  @Delete('packages/:id')
  @UseGuards(AuthGuard('jwt'))
  async deletePackage(@Param('id', ParseIntPipe) id: number) {
    return this.billiardService.deletePackage(id);
  }

  @Patch('packages/:id')
  @UseGuards(AuthGuard('jwt'))
  async updatePackage(@Param('id', ParseIntPipe) id: number, @Body() data: any) {
    return this.billiardService.updatePackage(id, data);
  }

  @Post('tables')
  @UseGuards(AuthGuard('jwt'))
  async createTable(@Body() tableData: Partial<Table>) {
    return this.billiardService.createTable(tableData);
  }

  /**
   * Bulk update IoT config (MAC, relayPin, hardwareType, categoryId) for multiple tables at once.
   * Body: { updates: Array<{ id: number; macAddress?: string; relayPin?: number; hardwareType?: string; categoryId?: number; espnowGatewayMac?: string; floorNumber?: number; productionZone?: string }> }
   */
  @Patch('tables/bulk-update')
  @UseGuards(AuthGuard('jwt'))
  async bulkUpdateTables(@Body() body: { updates: Array<Partial<Table> & { id: number }> }) {
    return this.billiardService.bulkUpdateTables(body.updates);
  }

  /**
   * Auto-generate N tables in one shot.
   * Body: { count: number; prefix: string; startIndex: number; hardwareType: string; categoryId?: number; floorNumber?: number; productionZone?: string; macAddress?: string; espnowGatewayMac?: string }
   */
  @Post('tables/bulk-generate')
  @UseGuards(AuthGuard('jwt'))
  async bulkGenerateTables(@Body() body: {
    count: number;
    prefix: string;
    startIndex: number;
    hardwareType: string;
    categoryId?: number;
    floorNumber?: number;
    productionZone?: string;
    macAddress?: string;
    espnowGatewayMac?: string;
    stationType?: string;
    autoPin?: boolean;
  }) {
    return this.billiardService.bulkGenerateTables(body);
  }

  @Patch('tables/:id')
  @UseGuards(AuthGuard('jwt'))
  async updateTable(@Param('id') id: number, @Body() data: Partial<Table>) {
    return this.billiardService.updateTable(id, data);
  }

  @Delete('tables/:id')
  @UseGuards(AuthGuard('jwt'))
  async deleteTable(@Param('id') id: number) {
    return this.billiardService.deleteTable(id);
  }

  @Patch('tables/:id/status')
  @UseGuards(AuthGuard('jwt'))
  async updateStatus(
    @Param('id') id: number,
    @Body('status') status: TableStatus,
  ) {
    return this.billiardService.updateTableStatus(id, status);
  }

  @Patch('tables/:id/toggle-light')
  @UseGuards(AuthGuard('jwt'))
  async toggleLight(@Param('id') id: string, @Body() body: { isOn: boolean }) {
    // ✅ v7.0: Cooldown Redis dihapus dari sini.
    // Debounce (80ms) kini dilakukan di Frontend (cancel-and-replace pattern).
    // Backend hanya perlu memproses setiap request valid yang masuk.
    // Anti-spam sesungguhnya sudah ada di BilliardService.lastCommandAt (v17.2).
    const isOn = body?.isOn === true;

    // 🛡️ Jika hendak menyalakan lampu meja (isOn === true), pastikan kuota sewa & lisensi tersedia
    if (isOn) {
      const licenseCheck = this.licenseService.canStartSession();
      if (!licenseCheck.allowed) {
        throw new ForbiddenException({
          statusCode: 403,
          error: licenseCheck.isQuotaExhausted ? 'TRIAL_EXHAUSTED' : 'LICENSE_EXPIRED',
          message: licenseCheck.error || 'Kuota sesi sewa meja telah habis. Silakan pilih paket lisensi atau klaim kode voucher untuk menyalakan meja.',
          billing: licenseCheck.billing || this.licenseService.getBilling(),
          trialExhausted: true,
          locked: false,
        });
      }
    }

    return this.billiardService.toggleLight(+id, isOn);
  }

  // NOTE: ping-all must be BEFORE tables/:id/ping to avoid route collision
  @Post('tables/ping-all')
  @UseGuards(AuthGuard('jwt'))
  async pingAllTables() {
    const tables = await this.billiardService.getAllTables();
    const results = await Promise.allSettled(
      tables.map((t) => this.billiardService.pingTable(t.id)),
    );
    return results.map((r, i) => ({
      tableId: tables[i].id,
      tableName: tables[i].tableName,
      status: r.status,
      result:
        r.status === 'fulfilled'
          ? r.value
          : { error: (r as any).reason?.message },
    }));
  }

  @Post('tables/:id/ping')
  @UseGuards(AuthGuard('jwt'))
  async pingTable(@Param('id') id: string) {
    return this.billiardService.pingTable(+id);
  }

  @Patch('tables/:id/gpio/:pin')
  @UseGuards(AuthGuard('jwt'))
  async testGpio(
    @Param('id') id: string,
    @Param('pin') pin: string,
    @Body('isOn') isOn: boolean,
  ) {
    return this.billiardService.testGpioPin(+id, +pin, isOn);
  }

  @Post('tables/:id/start')
  @UseGuards(AuthGuard('jwt'))
  async startSession(
    @Param('id') id: number,
    @Body()
    body: {
      type: 'prepaid' | 'open';
      duration?: number;
      customerName?: string;
      packageId?: number;
      customPriceSettings?: any;
      promoId?: number;
      memberId?: number;
      idempotencyKey?: string;
      voucherCode?: string;      // Kode voucher dari tab PROMO kasir
    },
    @Request() req: any,
  ) {
    this.logger.log(
      `BilliardController.startSession: ${id}, user: ${req.user.id}, customer: ${body.customerName}, pkg: ${body.packageId}, member: ${body.memberId}, voucher: ${body.voucherCode || 'none'}`,
    );
    return this.billiardService.startSession(
      id,
      body.type,
      body.duration,
      body.customerName,
      body.packageId,
      body.customPriceSettings,
      body.promoId,
      req.user.id,
      req.user.username,
      body.memberId,
      body.idempotencyKey,
      body.voucherCode,
    );
  }

  @Post('tables/:id/stop')
  @UseGuards(AuthGuard('jwt'))
  async stopSession(@Param('id') id: number, @Request() req: any) {
    return this.billiardService.stopSession(id, req.user.id, req.user.username);
  }

  @Patch('tables/:id/switch-session')
  @UseGuards(AuthGuard('jwt'))
  async switchSession(
    @Param('id') id: number,
    @Body() body: { type: 'prepaid' | 'open'; duration?: number },
  ) {
    return this.billiardService.switchSession(id, body.type, body.duration);
  }

  @Post('tables/:id/extend')
  @UseGuards(AuthGuard('jwt'))
  async extendSession(
    @Param('id') id: number,
    @Body()
    body: { duration?: number; packageId?: number; ignoreConflict?: boolean },
    @Request() req: any,
  ) {
    this.logger.log(
      `BilliardController.extendSession: Requested for table ${id} by ${req.user.username}. Duration: ${body.duration}, Pkg: ${body.packageId}`,
    );
    return this.billiardService.extendSession(
      id,
      body.duration,
      body.packageId,
      req.user.username,
      body.ignoreConflict,
    );
  }
  @Post('move')
  @UseGuards(AuthGuard('jwt'))
  async moveTable(
    @Body() data: { fromTableId: number; toTableId: number },
    @Request() req: any,
  ) {
    return this.billiardService.moveTable(
      data.fromTableId,
      data.toTableId,
      req.user.username,
    );
  }

  @Post('tables/:id/reset')
  @UseGuards(AuthGuard('jwt'))
  async resetTable(@Param('id') id: string, @Body('managerPin') managerPin: string, @Request() req: any) {
    return this.billiardService.resetTable(+id, req.user.username, managerPin);
  }

  @Post('tables/:id/reboot')
  @UseGuards(AuthGuard('jwt'))
  async rebootTable(@Param('id') id: string) {
    return this.billiardService.rebootTable(+id);
  }

  @Post('reset-all')
  @UseGuards(AuthGuard('jwt'))
  async resetAllDbTables(@Request() req: any) {
    try {
      const tables = await this.billiardService.getAllTables();
      for (const table of tables) {
        await this.billiardService.resetTable(table.id, req.user.username);
      }

      // Also mark all UNPAID transactions as CANCELLED (or COMPLETED if that is the business rule)
      // reset-tables.js used COMPLETED, but for a global reset, CANCELLED might be safer unless they are already "done".
      // We will stick to the service's transaction cleanup if we add it there.

      return { message: `${tables.length} tables successfully reset.` };
    } catch (e) {
      this.logger.error(e);
      return { error: e.message };
    }
  }

  @Post('emergency-stop')
  @UseGuards(AuthGuard('jwt'))
  async emergencyStop(@Body('managerPin') managerPin: string, @Request() req: any) {
    return this.billiardService.emergencyStop(req.user.username, managerPin);
  }

  // ✅ v7.0: Endpoint monitoring per-Prajurit (untuk Hardware Health page)
  @Get('prajurit/nodes')
  @UseGuards(AuthGuard('jwt'))
  async getPrajuritNodes() {
    const nodes = Array.from(this.billiardService.prajuritNodeMap.values());
    const summary = {
      total:      nodes.length,
      online:     nodes.filter(n => n.online).length,
      offline:    nodes.filter(n => !n.online).length,
      ackPending: nodes.filter(n => n.ackPending).length,
    };
    return { summary, nodes };
  }

  @Post('tables/:id/send-message')
  @UseGuards(AuthGuard('jwt'))
  async sendTvMessage(
    @Param('id') id: number,
    @Body() body: { message: string }
  ) {
    return this.billiardService.sendTvMessage(id, body.message);
  }

  @Get('tables/:id/tv-sleep')
  @UseGuards(AuthGuard('jwt'))
  async tvEmergencySleep(@Param('id') id: number) {
    return this.billiardService.tvEmergencyControl(id, 'sleep');
  }

  @Get('tables/:id/tv-wakeup')
  @UseGuards(AuthGuard('jwt'))
  async tvEmergencyWakeup(
    @Param('id') id: number,
    @Query('title') title: string,
    @Query('duration') duration: string,
  ) {
    return this.billiardService.tvEmergencyControl(id, 'wakeup', title, duration);
  }

  // ─── PS MANAGEMENT ENDPOINTS ────────────────────────────────────────────────

  /**
   * Batch ping semua PS unit (max 20 concurrent, delay 200ms antar batch).
   * Lebih aman dari ping-all biasa untuk 200+ unit.
   */
  @Post('ps/ping-all')
  @UseGuards(AuthGuard('jwt'))
  async pingAllPlaystations() {
    return this.billiardService.pingAllPlaystations();
  }

  /**
   * Auto-discover TV Android di jaringan lokal (scan port 1717).
   * Body: { subnet?: "192.168.1" } — opsional, auto-detect dari network interface jika kosong.
   */
  @Post('ps/discover')
  @UseGuards(AuthGuard('jwt'))
  async discoverPsIps(@Body() body: { subnet?: string }) {
    return this.billiardService.discoverPsIps(body?.subnet);
  }

  /**
   * Update IP Address banyak PS sekaligus.
   * Body: { updates: [{ id: number, ipAddress: string }] }
   */
  @Patch('ps/batch-update-ip')
  @UseGuards(AuthGuard('jwt'))
  async batchUpdateIpAddress(@Body() body: { updates: { id: number; ipAddress: string }[] }) {
    return this.billiardService.batchUpdateIpAddress(body.updates);
  }
}

