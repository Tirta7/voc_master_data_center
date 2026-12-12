import {
  Controller,
  Get,
  Patch,
  Body,
  Request,
  UseGuards,
  Query,
  Res,
  BadRequestException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import * as os from 'os';
import * as si from 'systeminformation';
import { SettingsService } from './settings.service';
import { Setting } from './entities/setting.entity';
import { QrisUtil } from '../license/qris.util';
import type { Response } from 'express';


@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  async getSettings(@Res({ passthrough: true }) res: Response): Promise<Setting> {
    // ⚡ Cache settings di browser & Cloudflare selama 30 detik
    // stale-while-revalidate: boleh sajikan data lama sambil fetch baru di background
    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    return this.settingsService.getSettings();
  }

  @Patch()
  @UseGuards(AuthGuard('jwt'))
  async updateSettings(
    @Body() data: Partial<Setting>,
    @Request() req: any,
  ): Promise<Setting> {
    return this.settingsService.updateSettings(data, req.user.username);
  }

  @Get('ping')
  getPing(@Res({ passthrough: true }) res: Response) {
    // ⚡ Ping endpoint tidak perlu di-cache, tapi beri header no-cache yang eksplisit
    res.setHeader('Cache-Control', 'no-store');
    return { ok: true, ts: Date.now() };
  }


  @Get('qris/dynamic')
  async getDynamicQris(@Query('amount') amount: string) {
    const settings = await this.settingsService.getSettings();
    const staticQris = settings.clientQrisString?.trim();
    if (!staticQris) {
      throw new BadRequestException('QRIS Merchant belum dikonfigurasi di Pengaturan Kasir.');
    }

    const amt = Math.round(Number(amount));
    if (isNaN(amt) || amt <= 0) {
      throw new BadRequestException('Nominal pembayaran QRIS tidak valid.');
    }

    const dynamicQris = QrisUtil.generateDynamicQris(staticQris, amt);
    const merchantName = settings.qrisMerchantName?.trim() || QrisUtil.getMerchantName(staticQris) || 'MERCHANT';
    
    return {
      qrisString: dynamicQris,
      amount: amt,
      merchantName: merchantName,
      templatePath: settings.qrisTemplatePath || null,
    };
  }

  @Get('network')
  @UseGuards(AuthGuard('jwt'))
  async getNetworkInfo() {
    const interfaces = os.networkInterfaces();
    const addresses: string[] = [];
    for (const k in interfaces) {
      const networkInterface = interfaces[k];
      if (!networkInterface) continue;
      for (const address of networkInterface) {
        if (address.family === 'IPv4' && !address.internal) {
          addresses.push(address.address);
        }
      }
    }
    return {
      ipAddresses: addresses,
      primaryIp:
        addresses.find((ip) => ip.startsWith('192.168')) ||
        addresses[0] ||
        '127.0.0.1',
    };
  }

  private cachedStats: { data: any; expiresAt: number } | null = null;

  @Get('stats')
  @UseGuards(AuthGuard('jwt'))
  async getServerStats() {
    // Share 1 hasil pengukuran setiap 2 detik untuk semua kasir/waiter yang terhubung
    if (this.cachedStats && this.cachedStats.expiresAt > Date.now()) {
      return this.cachedStats.data;
    }

    const [cpu, mem, networkStats] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.networkStats(),
    ]);

    const netIface = networkStats[0] || { rx_sec: 0, tx_sec: 0 };
    // Di Linux/Docker, `mem.used` ikut menghitung Page Cache/Buffers disk (yang otomatis dilepas OS),
    // sehingga sering tampak 95-98% padahal RAM aplikasi sebenarnya rendah.
    // Gunakan `mem.active` (atau `mem.total - mem.available`) untuk pemakaian RAM riil aplikasi.
    const realUsedBytes =
      mem.active && mem.active > 0
        ? mem.active
        : Math.max(0, mem.total - (mem.available || mem.free || 0));

    const payload = {
      cpu: Math.round(cpu.currentLoad),
      memUsed: mem.total > 0 ? Math.round((realUsedBytes / mem.total) * 100) : 0,
      memUsedMB: Math.round(realUsedBytes / 1024 / 1024),
      memTotalMB: Math.round(mem.total / 1024 / 1024),
      download: Math.round((netIface.rx_sec || 0) / 1024), // KB/s
      upload: Math.round((netIface.tx_sec || 0) / 1024), // KB/s
      timestamp: Date.now(),
    };

    this.cachedStats = { data: payload, expiresAt: Date.now() + 2000 };
    return payload;
  }
}
