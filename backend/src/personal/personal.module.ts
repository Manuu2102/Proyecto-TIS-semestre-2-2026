import { Module } from '@nestjs/common';
import { PersonalController } from './personal.controller.js';
import { PersonalService } from './personal.service.js';
import { SueldosService } from './sueldos.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CajaModule } from '../caja/caja.module.js';

@Module({
  imports: [PrismaModule, AuthModule, CajaModule],
  controllers: [PersonalController],
  providers: [PersonalService, SueldosService],
})
export class PersonalModule {}