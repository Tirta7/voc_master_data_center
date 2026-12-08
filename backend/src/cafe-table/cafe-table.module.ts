import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CafeTable } from './entities/cafe-table.entity';
import { CafeTableService } from './cafe-table.service';
import { CafeTableController } from './cafe-table.controller';
import { Transaction } from '../transaction/entities/transaction.entity';
import { OrderItem } from '../cafe/entities/order-item.entity';

import { FinanceModule } from '../finance/finance.module';
import { SocketModule } from '../socket/socket.module';
import { TransactionModule } from '../transaction/transaction.module';
import { BilliardModule } from '../billiard/billiard.module';
import { AIModule } from '../ai/ai.module';
import { LicenseModule } from '../license/license.module';
import { SettingsModule } from '../settings/settings.module';
import { CafeModule } from '../cafe/cafe.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([CafeTable, Transaction, OrderItem]),
    forwardRef(() => FinanceModule),
    forwardRef(() => SocketModule),
    forwardRef(() => TransactionModule),
    forwardRef(() => BilliardModule),
    forwardRef(() => CafeModule),
    forwardRef(() => AIModule),
    SettingsModule,
    LicenseModule,
  ],
  providers: [CafeTableService],
  controllers: [CafeTableController],
  exports: [CafeTableService],
})
export class CafeTableModule {}
