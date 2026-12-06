import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { BilliardPackage } from './billiard-package.entity';
import { AssetCategory } from '../../category/entities/category.entity';

export enum StationType {
  BILLIARD = 'BILLIARD',
  PLAYSTATION = 'PLAYSTATION',
}

export enum TableStatus {
  AVAILABLE = 'available',
  IN_USE = 'in_use',
  WARNING = 'warning', // < 10 minutes
  WAITING_PAYMENT = 'waiting_payment',
  MAINTENANCE = 'maintenance',
}

export enum HardwareType {
  PCF8575    = 'PCF8575',    // Panel konvensional: 1 ESP32 + PCF8575 I2C expander (kontrol banyak relay)
  MOC3062    = 'MOC3062',    // Modul direct: 1 ESP32 per meja, GPIO langsung ke MOC3062 + TRIAC BTA16
  ESPNOW_NODE = 'ESPNOW_NODE', // Hybrid: Node tanpa WiFi, dikontrol via ESP-NOW oleh Gateway lantai
}

@Entity('tables')
export class Table {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  tableName: string;

  @Column({ type: 'enum', enum: StationType, default: StationType.BILLIARD })
  stationType: StationType;

  @Column({ nullable: true })
  categoryId: number;

  @ManyToOne(() => AssetCategory, (cat) => cat.tables, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'categoryId' })
  categoryRelation: Relation<AssetCategory>;

  /**
   * Untuk ESPNOW_NODE: field ini menyimpan MAC Address Gateway (Komandan) lantai ini,
   * bukan MAC meja itu sendiri. Server menggunakan ini untuk routing perintah MQTT.
   * Untuk MOC3062/PCF8575: MAC Address ESP32 perangkat langsung.
   */
  @Column({ nullable: true })
  macAddress: string;

  @Column({ nullable: true })
  ipAddress: string;

  /**
   * Nomor lantai fisik tempat meja ini berada (1–4).
   * Digunakan untuk grouping di UI dan routing Gateway yang tepat.
   */
  @Column({ type: 'int', nullable: true, default: 1 })
  floorNumber: number;

  /**
   * Zona produksi untuk routing printer (misal: "ZONE_A", "ZONE_B").
   * Berguna untuk skenario 1 lantai dengan banyak dapur.
   */
  @Column({ nullable: true })
  productionZone: string;

  /**
   * MAC Address Gateway (Komandan) yang bertanggung jawab mengontrol meja ini via ESP-NOW.
   * Wajib diisi jika hardwareType = ESPNOW_NODE.
   * Format: tanpa titik dua, uppercase, 12 karakter (contoh: A1B2C3D4E5F6).
   */
  @Column({ nullable: true })
  espnowGatewayMac: string;

  /**
   * Jenis hardware controller yang digunakan:
   * - PCF8575:     Panel konvensional (1 ESP32 + modul PCF8575, relayPin = channel PCF, 0-15)
   * - MOC3062:     Modul per-meja (1 ESP32 per meja, relayPin = nomor GPIO ESP32, e.g. 4)
   * - ESPNOW_NODE: Node Prajurit (tanpa WiFi, dikontrol via ESP-NOW Gateway)
   */
  @Column({
    type: 'enum',
    enum: HardwareType,
    default: HardwareType.PCF8575,
    nullable: true,
  })
  hardwareType: HardwareType;

  @Column({ type: 'enum', enum: TableStatus, default: TableStatus.AVAILABLE })
  status: TableStatus;

  @Column({ nullable: true })
  rssi: number;

  @Column({ type: 'bigint', nullable: true })
  uptime: number;

  @Column({ type: 'timestamp', nullable: true })
  lastHeartbeat: Date;

  @Column({ default: false })
  isLightOn: boolean;

  @Column({ nullable: true })
  relayPin: number;

  @Column({ type: 'enum', enum: ['prepaid', 'open'], nullable: true })
  sessionType: 'prepaid' | 'open' | null;

  @Column({ type: 'timestamp', nullable: true })
  startTime: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  endTime: Date | null;

  @Column({ type: 'int', nullable: true })
  remainingMinutes: number | null;

  @Column({ type: 'int', nullable: true })
  packageId: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  activePackagePrice: number | null;

  @Column({ type: 'json', nullable: true })
  lastSessionData: any; // Dynamic session info

  @Column({ default: false })
  isBooked: boolean;

  @Column({ type: 'int', nullable: true })
  bookedByWaitingId: number;

  @Column({ nullable: true })
  bookedByName: string;

  @Column({ type: 'varchar', length: 10, nullable: true })
  activationPin: string | null;

  @Column({ type: 'varchar', length: 32, unique: true, nullable: true })
  publicToken: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  activeSessionSecret: string | null;

  @Column({ type: 'int', nullable: true })
  memberId: number | null;

  member?: any; // Used during query relations

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  deletedAt: Date | null;

  grandTotal?: number;
  activeTransaction?: any;
}
