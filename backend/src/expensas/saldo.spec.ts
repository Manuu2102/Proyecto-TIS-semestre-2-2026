import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { deudasQueCubre, repartoConSaldo } from './saldo.js';

const deuda = (id: number, total: number) => ({ id, total: new Prisma.Decimal(total) });
const ids = (deudas: { id: number }[]) => deudas.map((d) => d.id);

describe('deudasQueCubre', () => {
  it('paga de la más antigua a la más nueva mientras alcance', () => {
    expect(ids(deudasQueCubre(new Prisma.Decimal(500), [deuda(1, 250), deuda(2, 250)]))).toEqual([1, 2]);
    expect(ids(deudasQueCubre(new Prisma.Decimal(300), [deuda(1, 250), deuda(2, 250)]))).toEqual([1]);
  });

  it('se detiene en la primera que no cubre, aunque una posterior sea menor', () => {
    expect(ids(deudasQueCubre(new Prisma.Decimal(100), [deuda(1, 250), deuda(2, 80)]))).toEqual([]);
  });

  it('sin saldo no cubre nada', () => {
    expect(deudasQueCubre(new Prisma.Decimal(0), [deuda(1, 250)])).toEqual([]);
  });
});

describe('repartoConSaldo', () => {
  const reparto = (saldo: number, total: number) => {
    const r = repartoConSaldo(new Prisma.Decimal(saldo), new Prisma.Decimal(total));
    return { conSaldo: r.conSaldo.toNumber(), aCobrar: r.aCobrar.toNumber() };
  };

  it('el saldo paga una parte y se cobra el resto', () => {
    expect(reparto(200, 400)).toEqual({ conSaldo: 200, aCobrar: 200 });
  });

  it('si el saldo alcanza no se cobra nada y no se usa más de la deuda', () => {
    expect(reparto(500, 400)).toEqual({ conSaldo: 400, aCobrar: 0 });
  });

  it('sin saldo (o negativo) se cobra todo', () => {
    expect(reparto(0, 400)).toEqual({ conSaldo: 0, aCobrar: 400 });
    expect(reparto(-50, 400)).toEqual({ conSaldo: 0, aCobrar: 400 });
  });
});
