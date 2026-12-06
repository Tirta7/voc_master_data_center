import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WebhookController } from './webhook.controller';
import { WebhookService } from './webhook.service';
import { Transaction } from '../transaction/entities/transaction.entity';
import { Table } from '../billiard/entities/table.entity';
import { CafeTable } from '../cafe-table/entities/cafe-table.entity';
import { TransactionModule } from '../transaction/transaction.module';
import { SettingsModule } from '../settings/settings.module';
import { SocketModule } from '../socket/socket.module';
import { BilliardModule } from '../billiard/billiard.module';
import { CafeModule } from '../cafe/cafe.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Transaction, Table, CafeTable]),
    forwardRef(() => TransactionModule),
    forwardRef(() => SettingsModule),
    forwardRef(() => SocketModule),
    forwardRef(() => BilliardModule),
    forwardRef(() => CafeModule),
  ],
  controllers: [WebhookController],
  providers: [WebhookService],
  exports: [WebhookService],
})
export class WebhookModule {}

