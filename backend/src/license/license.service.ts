import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { Subject, BehaviorSubject } from 'rxjs';
import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { checkLicense, consumeTrial, claimVoucher } from './vocml-client';
import { QrisUtil } from './qris.util';
import * as QRCode from 'qrcode';

/** Tagihan QRIS dari VOCML (field `billing` di /api/v1/check). */
export interface LicenseBilling {
  reason: 'locked' | 'expired';
  amount: number;
  amount_text: string;
  currency: string;
  merchant_name: string;
  merchant_city: string;
  qris: string;
  qris_image_url: string;
  note: string;
  contact: string;
  packages?: any[];
  unique_code?: number | null;
}

export type LicenseStatus = 'ACTIVE' | 'GRACE' | 'TRIAL' | 'EXPIRED' | 'BLOCKED' | 'NOT_REGISTERED' | 'OFFLINE';

export interface LicenseState {
  status: LicenseStatus;
  expiredAt: string | null;
  daysLeft: number;
  graceDaysLeft?: number;
  message?: string;
  machineId: string;
  lastChecked: string;
  licenseKey?: string | null;
  serverOnline?: boolean;
  serverUrl?: string;
  rawStatus?: string;
  lockReason?: string;
  /** Tagihan QRIS — hanya terisi saat EXPIRED / BLOCKED dan admin mengatur QRIS. */
  billing?: LicenseBilling | null;
  trial?: {
    enabled: boolean;
    quota: number;
    used: number;
    remaining: number;
    is_trial: boolean;
  } | null;
  uniqueCode?: number | null;
  lastPayment?: any;
  plan?: string | null;
}

export interface BroadcastMessage {
  id: string | number;
  target?: string;
  judul?: string;
  pesan: string;
  tipe: 'INFO' | 'WARNING' | 'DANGER' | 'SUCCESS';
  /** Tampil ulang tiap N menit. 0 = tampil sekali saja (sampai ditutup). */
  intervalMenit: number;
  /** Lama tampil sebelum otomatis disembunyikan (detik). 0 = tetap tampil sampai ditutup. */
  durasiDetik: number;
  /** Dipakai frontend untuk mendeteksi pesan yang diedit agar muncul lagi. */
  versi: string;
}

@Injectable()
export class LicenseService implements OnModuleInit {
  private readonly logger = new Logger(LicenseService.name);
  private readonly machineId: string;
  
  // VOC ML Config
  private readonly vocmlServerUrl = 'https://vocml.vocpos.id';
  private readonly vocmlPublicKey = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEADenKScMcRxd/GFPnwHLgO26Y3mKwNmtyUR1KPQgLTFI=
-----END PUBLIC KEY-----`;

  private state: LicenseState;
  
  readonly broadcast$ = new Subject<BroadcastMessage[]>();
  readonly statusChange$ = new BehaviorSubject<{
    status: string;
    daysLeft: number;
    expiredAt: string | null;
    billing?: LicenseBilling | null;
    message?: string;
    trial?: any;
  } | null>(null);
  /** Snapshot status lisensi lengkap (incl. billing) untuk SSE /api/license/stream. */
  readonly license$ = new BehaviorSubject<LicenseState | null>(null);
  /** Event khusus saat lisensi berhasil diperpanjang (event: renew dari VOCML atau terdeteksi saat check). */
  readonly licenseRenewed$ = new Subject<LicenseState>();
  
  private lastEmittedStatus: string = '';

  // Pesan broadcast dari VOCML dashboard
  private messages: BroadcastMessage[] = [];
  private lastMessagesJson = '[]';
  private messagesFetching = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly eventEmitter: EventEmitter2,
  ) {
    this.machineId = this.getOrGenerateMachineId();

    let cachedTrial: any = null;
    try {
      const cacheFile = path.join(process.cwd(), 'storage', 'vocml-cache.json');
      if (fs.existsSync(cacheFile)) {
        const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
        if (raw && raw.trial) {
          cachedTrial = raw.trial;
        }
      }
    } catch {}

    this.state = {
      status: 'NOT_REGISTERED',
      expiredAt: null,
      daysLeft: 0,
      machineId: this.machineId,
      lastChecked: new Date().toISOString(),
      trial: cachedTrial,
    };
  }

  private getOrGenerateMachineId(): string {
    let id = this.configService.get<string>('MACHINE_ID');
    if (id && id !== 'VOC-UNREGISTERED' && id.trim() !== '') {
      return id.trim();
    }

    const storageDir = path.join(process.cwd(), 'storage');
    const machineIdFile = path.join(storageDir, 'machine-id.txt');

    try {
      if (!fs.existsSync(storageDir)) {
        fs.mkdirSync(storageDir, { recursive: true });
      }

      if (fs.existsSync(machineIdFile)) {
        const storedId = fs.readFileSync(machineIdFile, 'utf8').trim();
        if (storedId && storedId.startsWith('VOC-')) {
          return storedId;
        }
      }

      const randomHex = randomBytes(6).toString('hex').toUpperCase();
      const newId = `VOC-${randomHex.slice(0, 4)}-${randomHex.slice(4, 8)}-${randomHex.slice(8, 12)}`;
      
      fs.writeFileSync(machineIdFile, newId, 'utf8');
      return newId;
    } catch (err) {
      const randomHex = randomBytes(6).toString('hex').toUpperCase();
      return `VOC-TMP-${randomHex.slice(0, 4)}-${randomHex.slice(4, 8)}-${randomHex.slice(8, 12)}`;
    }
  }

  private vocmlStreamReq: any = null;
  private vocmlStreamReconnectTimer: NodeJS.Timeout | null = null;
  private pendingStreamRecheck = false;

  async onModuleInit() {
    this.logger.log(`LicenseService init. Machine ID: ${this.machineId}`);
    setTimeout(async () => {
      await this.checkLicense();
      await this.fetchMessages();
      this.connectVocmlStream();
    }, 3000);
  }

  private scheduleVocmlStreamReconnect(delayMs = 5000) {
    if (this.vocmlStreamReconnectTimer) {
      clearTimeout(this.vocmlStreamReconnectTimer);
    }
    this.vocmlStreamReconnectTimer = setTimeout(() => {
      this.vocmlStreamReconnectTimer = null;
      this.connectVocmlStream();
    }, delayMs);
  }

  /**
   * Koneksi SSE langsung ke VOCML (/api/v1/stream) untuk menerima event renew, lock, dan unlock secara real-time.
   * Auto-reconnect setiap 5 detik bila koneksi terputus.
   */
  private connectVocmlStream() {
    if (!this.machineId || !this.vocmlServerUrl) return;

    if (this.vocmlStreamReconnectTimer) {
      clearTimeout(this.vocmlStreamReconnectTimer);
      this.vocmlStreamReconnectTimer = null;
    }

    try {
      if (this.vocmlStreamReq) {
        try { this.vocmlStreamReq.destroy(); } catch {}
        this.vocmlStreamReq = null;
      }

      const qs = new URLSearchParams({ machine_id: this.machineId, product: 'billiard' });
      const streamUrl = new URL(`${this.vocmlServerUrl}/api/v1/stream?${qs}`);
      const httpLib = streamUrl.protocol === 'https:' ? require('https') : require('http');
      const apiKey = this.configService.get<string>('VOCML_API_KEY') || '';

      const reqOptions: any = {
        headers: {
          Accept: 'text/event-stream',
          'Cache-Control': 'no-cache',
          ...(apiKey ? { 'X-VOCML-Key': apiKey } : {}),
        },
      };

      const req = httpLib.get(streamUrl.toString(), reqOptions, (res: any) => {
        if (res.statusCode !== 200) {
          this.logger.warn(`[VOCML Stream] HTTP ${res.statusCode}, reconnect dalam 5 detik...`);
          req.destroy();
          this.scheduleVocmlStreamReconnect(5000);
          return;
        }

        this.logger.log(`[VOCML Stream] Terhubung ke ${streamUrl.pathname} (real-time SSE)`);
        let buffer = '';
        res.on('data', (chunk: Buffer) => {
          buffer += chunk.toString().replace(/\r\n/g, '\n');
          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const block of parts) {
            const eventLine = block
              .split('\n')
              .find((line) => line.startsWith('event:'));
            const eventName = eventLine ? eventLine.slice(6).trim().toLowerCase() : '';

            if (
              eventName === 'renew' ||
              eventName === 'lock' ||
              eventName === 'unlock' ||
              eventName === 'update' ||
              eventName === 'billing' ||
              block.includes('event: renew') ||
              block.includes('event: lock') ||
              block.includes('event: unlock') ||
              block.includes('event: update') ||
              block.includes('event: billing')
            ) {
              const isRenew = eventName === 'renew' || block.includes('event: renew');
              this.logger.log(`[VOCML Stream] Event "${eventName || 'update'}" diterima -> panggil /api/v1/check seketika!`);
              if (isRenew) {
                this.billingCache = null;
                this.renewalCache = null;
              }
              void (async () => {
                await this.checkLicense(true, true);
                if (
                  isRenew &&
                  (this.state.status === 'ACTIVE' || this.state.status === 'GRACE' || (this.state.trial && this.state.trial.enabled))
                ) {
                  const lpName = String(this.state.lastPayment?.package_name || this.state.lastPayment?.action || '').toLowerCase();
                  const isQuota = lpName.includes('sesi') || lpName.includes('kuota');
                  const numMatch = lpName.match(/(\d+)\s*sesi/) || lpName.match(/\d+/);
                  const extractedQuota = numMatch ? parseInt(numMatch[0], 10) : 0;
                  const renewPayload = {
                    ...this.state,
                    isQuota,
                    type: isQuota ? 'quota' : 'days',
                    addedQuota: extractedQuota > 0 ? extractedQuota : undefined,
                    totalRemaining: this.state.trial?.remaining,
                    packageName: this.state.lastPayment?.package_name || (extractedQuota > 0 ? `Paket ${extractedQuota} Sesi` : undefined),
                  };
                  this.licenseRenewed$.next(renewPayload);
                  this.eventEmitter.emit('license.renewed', renewPayload);
                }
              })();
            }
          }
        });

        res.on('end', () => {
          this.logger.warn('[VOCML Stream] Koneksi berakhir, reconnect dalam 5 detik...');
          this.scheduleVocmlStreamReconnect(5000);
        });

        res.on('close', () => {
          this.scheduleVocmlStreamReconnect(5000);
        });
      });

      req.on('error', (err: any) => {
        this.logger.warn(`[VOCML Stream] Error: ${err?.message || err}, reconnect dalam 5 detik...`);
        this.scheduleVocmlStreamReconnect(5000);
      });

      this.vocmlStreamReq = req;
    } catch (err: any) {
      this.logger.warn(`[VOCML Stream] Exception: ${err?.message || err}, reconnect dalam 5 detik...`);
      this.scheduleVocmlStreamReconnect(5000);
    }
  }

  private isCheckingLicense = false;

  /** Pengecekan cadangan berkala tiap 30 detik (karena koneksi stream SSE sudah menangani event seketika) */
  @Cron("*/30 * * * * *")
  async checkLicenseRegularly() {
    await this.checkLicense();
  }

  /** Ambil pesan broadcast dari VOCML tiap 1 menit. */
  @Cron('0 * * * * *')
  async fetchMessagesRegularly() {
    await this.fetchMessages();
  }

  private normalizeType(t: any): BroadcastMessage['tipe'] {
    const v = String(t || 'info').toUpperCase();
    if (v === 'WARNING' || v === 'DANGER' || v === 'SUCCESS') return v;
    if (v === 'ERROR') return 'DANGER';
    return 'INFO';
  }

  /**
   * GET {VOCML}/api/v1/messages?machine_id=...&product=billiard
   * Response: { messages: [{ id, title?, message, type, interval_minutes, display_seconds, updated_at }] }
   * VOCML hanya mengirim pesan yang AKTIF & dalam rentang tanggal tayang.
   * Pesan yang dinonaktifkan/dihapus di VOCML otomatis hilang dari aplikasi pada sinkron berikutnya.
   */
  async fetchMessages(): Promise<BroadcastMessage[]> {
    if (this.messagesFetching) return this.messages;
    this.messagesFetching = true;
    try {
      const apiKey = this.configService.get<string>('VOCML_API_KEY') || '';
      const qs = new URLSearchParams({ machine_id: this.machineId, product: 'billiard' });
      const res = await fetch(`${this.vocmlServerUrl}/api/v1/messages?${qs}`, {
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'X-VOCML-Key': apiKey } : {}) },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 404) {
        // Endpoint belum tersedia di VOCML / client belum terdaftar → kosongkan
        this.applyMessages([]);
        return this.messages;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body: any = await res.json();
      const list: any[] = Array.isArray(body) ? body : Array.isArray(body?.messages) ? body.messages : [];

      const mapped: BroadcastMessage[] = list
        .filter((m) => m && m.id !== undefined && (m.message || m.pesan) && m.is_active !== false)
        .map((m) => ({
          id: m.id,
          judul: m.title || m.judul || undefined,
          pesan: String(m.message ?? m.pesan),
          tipe: this.normalizeType(m.type ?? m.tipe),
          intervalMenit: Math.max(0, Number(m.interval_minutes ?? m.intervalMenit ?? 0) || 0),
          durasiDetik: Math.max(0, Number(m.display_seconds ?? m.durasiDetik ?? 15) || 0),
          versi: String(m.updated_at ?? m.versi ?? ''),
        }));

      this.applyMessages(mapped);
    } catch (err: any) {
      // Offline: pertahankan pesan terakhir, jangan spam log
      this.logger.debug(`Gagal ambil pesan VOCML: ${err?.message || err}`);
    } finally {
      this.messagesFetching = false;
    }
    return this.messages;
  }

  private applyMessages(list: BroadcastMessage[]) {
    const json = JSON.stringify(list);
    if (json === this.lastMessagesJson) return;
    this.lastMessagesJson = json;
    this.messages = list;
    this.logger.log(`Pesan VOCML diperbarui: ${list.length} pesan aktif`);
    this.broadcast$.next(list); // push real-time ke semua browser via SSE
  }

  getMessages(): BroadcastMessage[] {
    return this.messages;
  }

  private calculateDaysLeft(expiresAt: string | undefined): number {
    if (!expiresAt) return 0;
    const exp = new Date(expiresAt);
    exp.setHours(23, 59, 59, 999);
    const diff = exp.getTime() - Date.now();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  }

  private lastForceCheckAt = 0;

  async checkLicense(force = false, bypassCooldown = false) {
    const now = Date.now();
    // Cegah burst double-click/spam < 2 detik, tapi tetap dukung polling cepat 3 detik & SSE real-time
    if (force && !bypassCooldown && now - this.lastForceCheckAt < 2_000) {
      return;
    }
    if (this.isCheckingLicense) {
      if (bypassCooldown) this.pendingStreamRecheck = true;
      return;
    }
    this.isCheckingLicense = true;
    if (force) this.lastForceCheckAt = now;
    try {
      const prevStatus = this.state.status;
      const prevExpiredAt = this.state.expiredAt ? new Date(this.state.expiredAt).getTime() : 0;
      const prevLicenseKey = this.state.licenseKey || '';
      const prevTrialRemaining = typeof this.state.trial?.remaining === 'number' ? this.state.trial.remaining : -1;
      const prevTrialQuota = typeof this.state.trial?.quota === 'number' ? this.state.trial.quota : -1;

      const storeName = this.configService.get<string>('LOCATION_NAME') || 'Billiard VOC';
      const cacheFile = path.join(process.cwd(), 'storage', 'vocml-cache.json');
      
      const rawLic = await checkLicense({
        serverUrl: this.vocmlServerUrl,
        product: 'billiard',
        machineId: this.machineId,
        publicKeyPem: this.vocmlPublicKey,
        cacheFile: cacheFile,
        apiKey: this.configService.get<string>('VOCML_API_KEY') || '',
        storeName: storeName,
        appVersion: '2.0.0',
        timeoutMs: 8000
      });
      const lic: any = rawLic;

      let mappedStatus: LicenseStatus = 'NOT_REGISTERED';
      if (lic.status === 'active' || lic.status === 'expiring') mappedStatus = 'ACTIVE';
      else if (lic.status === 'trial') mappedStatus = 'TRIAL';
      else if (lic.status === 'expired') mappedStatus = 'EXPIRED';
      else if (lic.status === 'locked') mappedStatus = 'BLOCKED';
      else if (lic.status === 'pending') mappedStatus = 'NOT_REGISTERED';
      else if (lic.status === 'offline') mappedStatus = 'OFFLINE';
      
      if (mappedStatus === 'ACTIVE' && lic.status === 'expiring') {
        mappedStatus = 'GRACE';
      }

      // Jika mesin terdaftar sebagai mode trial (memiliki kuota coba gratis yang masih tersisa):
      // Maka mesin tetap diizinkan memakai status TRIAL selama tidak dikunci manual (BLOCKED / locked).
      const hasRemainingTrial = lic.trial && lic.trial.enabled && (typeof lic.trial.remaining === 'number' ? lic.trial.remaining > 0 : true);
      if (hasRemainingTrial && lic.status !== 'locked' && mappedStatus !== 'ACTIVE' && mappedStatus !== 'GRACE') {
        mappedStatus = 'TRIAL';
      } else if (lic.trial && lic.trial.enabled && (lic.status === "trial" || lic.status === "pending")) {
        mappedStatus = "TRIAL";
      }

      // Saat online, days_left dari server dipakai apa adanya (sumber kebenaran)
      const daysLeft = !lic.offline && typeof lic.daysLeft === 'number'
        ? lic.daysLeft
        : this.calculateDaysLeft(lic.expiresAt);

      // Billing selalu disimpan agar client yang aktif tetap bisa melihat daftar paket untuk perpanjangan
      let billing: LicenseBilling | null = lic.billing || null;
      if (!billing || !billing.packages || billing.packages.length === 0) {
        const fetched = await this.fetchBillingFromVocml();
        if (fetched) billing = fetched;
      }

      // License key & expiry SELALU mengikuti hasil terakhir (server / snapshot), tanpa
      // mempertahankan key lama — agar koreksi pengurangan masa aktif langsung berlaku.
      // Rekonsiliasi kuota sudah dilakukan di vocml-client.ts; di sini cukup pastikan
      // pemakaian lokal yang belum sempat tersimpan ke cache tidak hilang pada siklus yang sama.
      let trial = lic.trial ? { ...lic.trial } : (this.state.trial || null);
      if (trial && this.state.trial) {
        const prevSrvQ = Number((this.state.trial as any).serverQuota ?? this.state.trial.quota ?? 0);
        const newSrvQ = Number((trial as any).serverQuota ?? trial.quota ?? 0);
        if (prevSrvQ === newSrvQ && trial.quota === this.state.trial.quota) {
          const localUsed = this.state.trial.used || 0;
          const resolvedUsed = trial.used || 0;
          const effectiveUsed = Math.max(localUsed, resolvedUsed);
          trial.used = effectiveUsed;
          trial.remaining = Math.max(0, trial.quota - effectiveUsed);
        }
      }

      this.state = {
        status: mappedStatus,
        expiredAt: lic.expiresAt || null,
        daysLeft: daysLeft,
        // Sama persis dengan "Sisa Waktu" di Pengaturan (days_left dari VOCML)
        graceDaysLeft: mappedStatus === 'GRACE' ? Math.max(0, daysLeft) : undefined,
        message: lic.reason,
        machineId: this.machineId,
        lastChecked: new Date().toISOString(),
        licenseKey: lic.licenseKey ?? null,
        serverOnline: !lic.offline,
        serverUrl: this.vocmlServerUrl,
        rawStatus: lic.status,
        lockReason: lic.lockReason || '',
        billing,
        trial,
        uniqueCode: lic.uniqueCode || null,
        lastPayment: lic.lastPayment || lic.last_payment || null,
        plan: lic.plan || null,
      };

      this.logger.log(`VOCML License check: ${this.state.status} | Days left: ${this.state.daysLeft}${billing ? ` | Tagihan: ${billing.amount_text}` : ''}`);

      const newExpiredAt = this.state.expiredAt ? new Date(this.state.expiredAt).getTime() : 0;
      const newLicenseKey = this.state.licenseKey || '';
      const isCurrentlyActive =
        (mappedStatus === 'ACTIVE' || mappedStatus === 'GRACE') &&
        daysLeft > 0 &&
        (newExpiredAt === 0 || newExpiredAt > Date.now());

      const newTrialRemaining = typeof this.state.trial?.remaining === 'number' ? this.state.trial.remaining : -1;
      const newTrialQuota = typeof this.state.trial?.quota === 'number' ? this.state.trial.quota : -1;
      const isQuotaIncreased = (prevTrialRemaining >= 0 && newTrialRemaining > prevTrialRemaining) ||
                              (prevTrialQuota >= 0 && newTrialQuota > prevTrialQuota);

      const lpName = String(lic.lastPayment?.package_name || lic.lastPayment?.action || lic.last_payment?.package_name || '').toLowerCase();
      const isQuotaPayment = isQuotaIncreased || lpName.includes('sesi') || lpName.includes('kuota');
      const numMatch = lpName.match(/(\d+)\s*sesi/) || lpName.match(/\d+/);
      const lpQuotaNum = numMatch ? parseInt(numMatch[0], 10) : 0;
      const addedQuota = isQuotaIncreased
        ? Math.max(newTrialRemaining - prevTrialRemaining, newTrialQuota - prevTrialQuota)
        : (lpQuotaNum > 0 ? lpQuotaNum : (isQuotaPayment ? undefined : 0));

      const wasRenewed =
        (isCurrentlyActive || (lic.trial && lic.trial.enabled)) &&
        ((prevExpiredAt > 0 && newExpiredAt > prevExpiredAt) ||
          (!!prevLicenseKey && !!newLicenseKey && newLicenseKey !== prevLicenseKey) ||
          ((prevStatus === 'BLOCKED' || prevStatus === 'EXPIRED') &&
            (mappedStatus === 'ACTIVE' || mappedStatus === 'GRACE' || mappedStatus === 'TRIAL')) ||
          isQuotaIncreased);

      const emitKey = JSON.stringify([
        this.state.status,
        this.state.expiredAt || '',
        this.state.daysLeft,
        this.state.licenseKey || '',
        this.state.message || '',
        billing ? [billing.amount, billing.qris, billing.note, billing.contact, billing.reason, billing.packages] : null,
        this.state.trial ? [this.state.trial.remaining, this.state.trial.used] : null,
      ]);
      if (emitKey !== this.lastEmittedStatus || wasRenewed) {
        this.lastEmittedStatus = emitKey;
        this.statusChange$.next({
          status: this.state.status,
          daysLeft: this.state.daysLeft,
          expiredAt: this.state.expiredAt,
          message: this.state.message,
          billing,
          trial: this.state.trial,
        });
        this.license$.next(this.state);
        this.eventEmitter.emit('license.updated', this.state);
        if (wasRenewed) {
          this.billingCache = null;
          this.renewalCache = null;
          const renewPayload = {
            ...this.state,
            isQuota: isQuotaPayment,
            type: isQuotaPayment ? 'quota' : 'days',
            addedQuota: (typeof addedQuota === 'number' && addedQuota > 0) ? addedQuota : undefined,
            totalRemaining: this.state.trial?.remaining,
            packageName: lic.lastPayment?.package_name || (typeof addedQuota === 'number' && addedQuota > 0 ? `Paket ${addedQuota} Sesi` : undefined),
          };
          this.licenseRenewed$.next(renewPayload);
          this.eventEmitter.emit('license.renewed', renewPayload);
        }
      }
    } catch (err) {
      this.logger.error('Error checking VOCML license', err);
    } finally {
      this.isCheckingLicense = false;
      if (this.pendingStreamRecheck) {
        this.pendingStreamRecheck = false;
        setImmediate(() => void this.checkLicense(true, true));
      }
    }
  }

  async triggerExpiryWarning() {
    const now = Date.now();
    const { status, daysLeft, expiredAt } = this.state;
    if ((status === 'ACTIVE' && daysLeft <= 7) || status === 'GRACE' || status === 'EXPIRED' || status === 'BLOCKED') {
      this.eventEmitter.emit('license.expiring', {
        daysLeft,
        expiredAt,
        status
      });
      return { success: true };
    }
    return { success: false, message: 'Lisensi tidak sedang dalam masa peringatan.' };
  }

  private renewalCache: { at: number; data: any } | null = null;

  /**
   * Info pembayaran perpanjangan dari VOCML.
   * GET {VOCML}/api/v1/payment-info?machine_id=...&product=billiard
   * Response VOCML: { qris_string, amount, merchant_name?, admin_whatsapp?, note?, period_label? }
   * Billiard mengubah QRIS statis → QRIS dinamis (nominal tertanam), jadi saat discan nominal terisi otomatis.
   */
  async getRenewalInfo(force = false): Promise<{
    success: boolean; message?: string; qrisString?: string; nominal?: number;
    merchantName?: string | null; adminWhatsapp?: string | null; note?: string | null; periodLabel?: string | null;
  }> {
    if (!force && this.renewalCache && Date.now() - this.renewalCache.at < 60_000) return this.renewalCache.data;
    try {
      const apiKey = this.configService.get<string>('VOCML_API_KEY') || '';
      const qs = new URLSearchParams({ machine_id: this.machineId, product: 'billiard' });
      const res = await fetch(`${this.vocmlServerUrl}/api/v1/payment-info?${qs}`, {
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'X-VOCML-Key': apiKey } : {}) },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(res.status === 404 ? 'Info pembayaran belum diatur di VOCML' : `HTTP ${res.status}`);
      const b: any = await res.json();

      const amount = Math.round(Number(b.amount ?? b.nominal ?? 0));
      const staticQris = String(b.qris_string ?? b.qris ?? '').trim();
      let qrisString: string | undefined = b.qris_dynamic ? String(b.qris_dynamic) : undefined;
      if (!qrisString && staticQris) {
        qrisString = amount > 0 ? QrisUtil.generateDynamicQris(staticQris, amount) : staticQris;
      }

      const data = {
        success: !!qrisString,
        message: qrisString ? undefined : 'QRIS belum diatur di VOCML',
        qrisString,
        nominal: amount > 0 ? amount : undefined,
        merchantName: b.merchant_name || (staticQris ? QrisUtil.getMerchantName(staticQris) : null),
        adminWhatsapp: b.admin_whatsapp || null,
        note: b.note || null,
        periodLabel: b.period_label || null,
      };
      this.renewalCache = { at: Date.now(), data };
      return data;
    } catch (err: any) {
      return { success: false, message: err?.message || 'Gagal memuat info pembayaran' };
    }
  }

  async activateLicense(licenseKey: string): Promise<{ success: boolean; message: string; state: LicenseState }> {
    return { success: false, message: 'Tidak diperlukan lagi di VOCML. Cukup cek status otomatis.', state: this.state };
  }

  private billingCache: { at: number; data: LicenseBilling } | null = null;

  async fetchBillingFromVocml(forceFresh = false): Promise<LicenseBilling | null> {
    if (!forceFresh && this.billingCache && Date.now() - this.billingCache.at < 300_000) {
      return this.billingCache.data;
    }
    try {
      const apiKey = this.configService.get<string>('VOCML_API_KEY') || '';
      const qs = new URLSearchParams({
        machine_id: this.machineId,
        product: 'billiard',
        ...(forceFresh ? { _t: String(Date.now()) } : {}),
      });
      const res = await fetch(`${this.vocmlServerUrl}/api/v1/billing?${qs}`, {
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache, no-store',
          ...(apiKey ? { 'X-VOCML-Key': apiKey } : {}),
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      if (data?.billing) {
        this.billingCache = { at: Date.now(), data: data.billing };
        this.state.billing = data.billing;
        return data.billing;
      }
    } catch (err: any) {
      this.logger.warn(`Gagal fetch billing langsung dari VOCML: ${err?.message || err}`);
    }
    return null;
  }

  getState(): LicenseState {
    return this.state;
  }

  canStartSession(): {
    allowed: boolean;
    isQuotaExhausted?: boolean;
    isLicenseExpired?: boolean;
    error?: string;
    billing?: LicenseBilling | null;
  } {
    const isLicenseExpired =
      this.state.status === 'BLOCKED' ||
      this.state.status === 'EXPIRED' ||
      this.state.status === 'NOT_REGISTERED' ||
      (this.state.daysLeft !== undefined && this.state.daysLeft <= 0 && this.state.status !== 'ACTIVE');

    if (isLicenseExpired) {
      return {
        allowed: false,
        isLicenseExpired: true,
        error:
          this.state.lockReason ||
          'Masa aktif lisensi sistem telah berakhir atau aplikasi terkunci. Silakan hubungi kasir atau administrator.',
        billing: this.getBilling(),
      };
    }

    const hasTrial = !!(this.state.trial && this.state.trial.enabled);
    const prevRemaining =
      typeof this.state.trial?.remaining === 'number'
        ? this.state.trial.remaining
        : 0;

    if (hasTrial && prevRemaining <= 0) {
      return {
        allowed: false,
        isQuotaExhausted: true,
        error:
          'Kuota sesi sewa meja telah habis (0 sesi). Silakan hubungi kasir untuk top-up kuota sesi.',
        billing: this.getBilling(),
      };
    }

    return { allowed: true };
  }

  getBilling(): LicenseBilling | null {
    return this.state.billing || null;
  }

  /**
   * PNG QRIS tagihan untuk proxy GET /api/license/billing/qris.png.
   * 1) Ambil billing.qris_image_url dari VOCML (dengan X-VOCML-Key bila ada).
   * 2) Fallback: render sendiri dari billing.qris (qrcode, ECC "M", margin 2).
   * Mengembalikan null bila tidak ada tagihan.
   */
  async getBillingQrisPng(size = 512, amount?: number): Promise<Buffer | null> {
    let billing = this.getBilling();
    if (!billing || !billing.packages?.length) {
      const fetched = await this.fetchBillingFromVocml();
      if (fetched) billing = fetched;
    }
    const px = Math.min(1024, Math.max(240, Math.round(size) || 512));

    if (!billing) {
      try {
        const apiKey = this.configService.get<string>('VOCML_API_KEY') || '';
        const qs = new URLSearchParams({
          machine_id: this.machineId,
          product: 'billiard',
          ...(amount ? { amount: String(amount) } : {}),
          size: String(px),
        });
        const res = await fetch(`${this.vocmlServerUrl}/api/v1/billing/qris.png?${qs}`, {
          headers: apiKey ? { 'X-VOCML-Key': apiKey } : {},
          signal: AbortSignal.timeout(8000),
        });
        const type = res.headers.get('content-type') || '';
        if (res.ok && type.includes('image/png')) {
          return Buffer.from(await res.arrayBuffer());
        }
      } catch (err: any) {
        this.logger.warn(`Fallback QRIS VOCML gagal: ${err?.message || err}`);
      }
      return null;
    }

    let targetUrl = billing.qris_image_url;
    let matchingPackage: any = null;
    if (amount && billing.packages && billing.packages.length > 0) {
      matchingPackage = billing.packages.find((p: any) => p.amount === amount || p.final_amount === amount);
      if (matchingPackage?.qris_image_url) {
        targetUrl = matchingPackage.qris_image_url;
      } else if (billing.qris_image_url) {
        try {
          const u = new URL(billing.qris_image_url);
          u.searchParams.set('amount', String(amount));
          targetUrl = u.toString();
        } catch {}
      }
    }

    if (targetUrl) {
      try {
        const url = new URL(targetUrl);
        if (!url.searchParams.has('size')) url.searchParams.set('size', String(px));
        const apiKey = this.configService.get<string>('VOCML_API_KEY') || '';
        const res = await fetch(url.toString(), {
          headers: apiKey ? { 'X-VOCML-Key': apiKey } : {},
          signal: AbortSignal.timeout(8000),
        });
        const type = res.headers.get('content-type') || '';
        if (res.ok && type.includes('image/png')) {
          return Buffer.from(await res.arrayBuffer());
        }
        this.logger.warn(`Gagal ambil QRIS VOCML: HTTP ${res.status} ${type}`);
      } catch (err: any) {
        this.logger.warn(`Gagal ambil QRIS VOCML: ${err?.message || err}`);
      }
    }

    let qrisString = matchingPackage?.qris || billing.qris;
    if (amount && billing.qris && (!matchingPackage || !matchingPackage.qris)) {
      try {
        qrisString = QrisUtil.generateDynamicQris(billing.qris, amount);
      } catch {}
    }

    if (!qrisString) return null;
    return QRCode.toBuffer(qrisString, {
      type: 'png',
      errorCorrectionLevel: 'M',
      margin: 2,
      width: px,
      color: { dark: '#000000', light: '#ffffff' },
    });
  }

  isLocked(): boolean {
    if (this.state.status === 'TRIAL') {
      // Jangan kunci aplikasi ke /activate selama mode trial (penyalaan meja baru dicegat oleh popup harga & voucher)
      return false;
    }
    return ['EXPIRED', 'BLOCKED', 'NOT_REGISTERED', 'OFFLINE'].includes(this.state.status);
  }

  /**
   * Panggil VOCML saat aksi rental meja dimulai.
   * Mengurangi 1 kuota trial jika status lisensi adalah TRIAL.
   */
  async consumeTrial(): Promise<{ allowed: boolean; trialExhausted?: boolean; trial?: any; error?: string; billing?: any }> {
    if (this.state.status === "BLOCKED" || this.state.status === "EXPIRED") {
      return {
        allowed: false,
        error: this.state.lockReason || "Aplikasi terkunci. Silakan lakukan pembayaran lisensi.",
        billing: this.getBilling(),
      };
    }
    const hasTrial = !!(this.state.trial && this.state.trial.enabled);

    // Hanya skip jika lisensi aktif/grace DAN memang TIDAK ada kuota trial/sesi yang diatur
    if (!hasTrial && (this.state.status === 'ACTIVE' || this.state.status === 'GRACE')) {
      return { allowed: true, trial: this.state.trial };
    }

    const prevRemaining = typeof this.state.trial?.remaining === 'number' ? this.state.trial.remaining : 0;

    // Jika kuota sesi SUDAH 0 sebelumnya (habis), tolak penyalaan meja baru dan minta bayar/top-up kuota
    if (hasTrial && prevRemaining <= 0) {
      return {
        allowed: false,
        trialExhausted: true,
        error: 'Kuota sesi sewa meja Anda telah habis. Silakan pilih paket kuota lisensi atau klaim kode voucher untuk menyalakan meja baru.',
        billing: this.getBilling(),
        trial: this.state.trial,
      };
    }

    try {
      const apiKey = this.configService.get<string>('VOCML_API_KEY') || '';
      const res = await consumeTrial({
        serverUrl: this.vocmlServerUrl,
        product: 'billiard',
        machineId: this.machineId,
        apiKey,
      });

      // Hitung pemotongan 1 kuota sesi
      const newRemaining = Math.max(0, prevRemaining - 1);
      const newUsed = (this.state.trial?.used || 0) + 1;

      if (res.trial && typeof res.trial.remaining === 'number' && res.trial.remaining < prevRemaining) {
        // Server VOCML memotong kuota secara sukses
        const prevSrvQ = Number((this.state.trial as any)?.serverQuota ?? res.trial.quota ?? 0);
        const isSameServerCycle = res.trial.quota === prevSrvQ;
        if (isSameServerCycle && this.state.trial && this.state.trial.quota !== res.trial.quota) {
          // Pertahankan tampilan siklus lokal (misal 0/5 -> 1/5) sambil update serverUsed
          this.state.trial.remaining = newRemaining;
          this.state.trial.used = newUsed;
          (this.state.trial as any).serverUsed = res.trial.used || 0;
        } else {
          this.state.trial = {
            ...res.trial,
            serverQuota: res.trial.quota,
            serverUsed: res.trial.used || 0,
          } as any;
        }
      } else {
        // Server VOCML mengembalikan kuota yang sama (misal karena status active) -> kurangi di state lokal
        if (this.state.trial) {
          this.state.trial.remaining = newRemaining;
          this.state.trial.used = newUsed;
        } else {
          this.state.trial = {
            enabled: true,
            quota: prevRemaining,
            used: 1,
            remaining: newRemaining,
            is_trial: false,
            serverQuota: prevRemaining,
            serverUsed: 0,
          } as any;
        }
      }

      // Simpan perubahan kuota ke file cache lokal agar persisten saat restart
      try {
        const cacheFile = path.join(process.cwd(), 'storage', 'vocml-cache.json');
        if (fs.existsSync(cacheFile)) {
          const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
          raw.trial = this.state.trial;
          fs.writeFileSync(cacheFile, JSON.stringify(raw));
        }
      } catch {}

      // Jika kuota sebelum sewa >= 1, sesi ini adalah SESI TERAKHIR YANG BERHAK MENYALA.
      // Biarkan menyala normal, jangan langsung kunci aplikasi atau gagalkan meja!
      const isLastSessionUsed = prevRemaining >= 1;

      if (!res.allowed && !isLastSessionUsed) {
        // Kuota memang sudah habis sejak awal
        return {
          allowed: false,
          trialExhausted: true,
          error: res.error || 'Kuota sesi sewa meja Anda telah habis.',
          billing: res.billing || this.state.billing || this.getBilling(),
          trial: this.state.trial,
        };
      }

      // Status lokal tetap TRIAL jika belum berlangganan paket hari agar aplikasi tidak terkunci ke /activate saat sesi terakhir berjalan
      if (this.state.status !== 'ACTIVE' && this.state.status !== 'GRACE') {
        this.state.status = 'TRIAL';
      }

      // ✅ Emit status ke SSE & WebSocket agar status kuota di frontend seketika berkurang tanpa perlu refresh
      this.statusChange$.next({
        status: this.state.status,
        daysLeft: this.state.daysLeft,
        expiredAt: this.state.expiredAt,
        message: this.state.message,
        billing: this.state.billing || this.getBilling(),
        trial: this.state.trial,
      });
      this.license$.next(this.state);
      this.eventEmitter.emit('license.updated', this.state);

      this.logger.log(`[Kuota Sesi] 1 sesi sewa meja digunakan. Sisa kuota: ${this.state.trial?.remaining ?? 0}`);
      return { allowed: true, trial: this.state.trial };
    } catch (err: any) {
      this.logger.error('Gagal panggil consumeTrial ke server VOCML:', err);
      // Fail-safe jika offline sementara: tetap potong kuota lokal 1 sesi
      if (prevRemaining >= 1) {
        const newRemaining = Math.max(0, prevRemaining - 1);
        const newUsed = (this.state.trial?.used || 0) + 1;
        if (this.state.trial) {
          this.state.trial.remaining = newRemaining;
          this.state.trial.used = newUsed;
        }
        try {
          const cacheFile = path.join(process.cwd(), 'storage', 'vocml-cache.json');
          if (fs.existsSync(cacheFile)) {
            const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
            raw.trial = this.state.trial;
            fs.writeFileSync(cacheFile, JSON.stringify(raw));
          }
        } catch {}
        this.statusChange$.next({
          status: this.state.status,
          daysLeft: this.state.daysLeft,
          expiredAt: this.state.expiredAt,
          message: this.state.message,
          billing: this.state.billing || this.getBilling(),
          trial: this.state.trial,
        });
        this.license$.next(this.state);
        this.eventEmitter.emit('license.updated', this.state);
        return { allowed: true, trial: this.state.trial };
      }
      return {
        allowed: false,
        trialExhausted: true,
        error: 'Kuota sesi sewa meja Anda telah habis. Silakan pilih paket lisensi untuk menyalakan meja baru.',
        billing: this.getBilling(),
        trial: this.state.trial,
      };
    }
  }

  /**
   * Klaim voucher promo dari VOCML.
   */
  async claimVoucher(code: string): Promise<{ success: boolean; message: string; data?: any }> {
    try {
      const apiKey = this.configService.get<string>('VOCML_API_KEY') || '';
      const res = await claimVoucher({
        serverUrl: this.vocmlServerUrl,
        product: 'billiard',
        machineId: this.machineId,
        code,
        apiKey,
      });

      if (!res.ok) {
        return { success: false, message: res.error || 'Gagal klaim voucher' };
      }

      // Berhasil klaim -> refresh status lisensi dari VOCML seketika
      await this.checkLicense();
      return { success: true, message: res.message || 'Voucher berhasil digunakan', data: res };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Gagal klaim voucher' };
    }
  }

  hasLicenseKey(): boolean {
    return true; 
  }
}
