import { Module } from '@nestjs/common';
import { ExpensasController } from './expensas.controller.js';
import { ExpensasCron } from './expensas.cron.js';
import { RelojPublicoController } from './reloj-publico.controller.js';
import { RelojController } from './reloj.controller.js';
import { DatosPruebaController } from './datos-prueba.controller.js';
import { ExpensasService } from './expensas.service.js';
import { ExpensasExportarService } from './expensas-exportar.service.js';
import { PeticionesController } from './peticiones.controller.js';
import { PeticionesService } from './peticiones.service.js';
import { HistorialPagosController } from './historial-pagos.controller.js';
import { HistorialPagosService } from './historial-pagos.service.js';
import { NotificacionesController } from './notificaciones.controller.js';
import { NotificacionesService } from './notificaciones.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { MailModule } from '../mail/mail.module.js';
import { CajaModule } from '../caja/caja.module.js';

@Module({
  imports: [AuthModule, MailModule, CajaModule],
  controllers: [
    ExpensasController,
    PeticionesController,
    HistorialPagosController,
    NotificacionesController,
    RelojController,
    RelojPublicoController,
    DatosPruebaController,
  ],
  providers: [ExpensasService, ExpensasCron, ExpensasExportarService, PeticionesService, HistorialPagosService, NotificacionesService],
})
export class ExpensasModule {}