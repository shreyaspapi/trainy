import { describe, expect, it } from 'vitest';
import {
  berthTypeName,
  clampChance,
  classNameFor,
  maskPnr,
  maskPnrsInText,
  normaliseTicketStatus,
  parseFare,
} from '../../src/domain/pnr.js';

describe('PNR masking', () => {
  it('keeps only the last three digits', () => {
    expect(maskPnr('8524631907')).toBe('*******907');
    expect(maskPnr('8524631907')).toHaveLength(10);
  });

  it('hides very short values completely', () => {
    expect(maskPnr('12')).toBe('**');
    expect(maskPnr('')).toBe('');
  });

  it('masks PNRs inside URLs and sentences', () => {
    expect(maskPnrsInText('/v1/pnr/8524631907')).toBe('/v1/pnr/*******907');
    expect(maskPnrsInText('/pnr/8524631907/prediction?x=1')).toBe('/pnr/*******907/prediction?x=1');
    expect(maskPnrsInText('PNR 8524631907 and 2457719036 failed')).toBe('PNR *******907 and *******036 failed');
  });

  it('leaves other numbers alone', () => {
    expect(maskPnrsInText('/v1/trains/12951?date=2026-12-09')).toBe('/v1/trains/12951?date=2026-12-09');
    expect(maskPnrsInText('id 12345678901')).toBe('id 12345678901');
    expect(maskPnrsInText('epoch 1765270800000')).toBe('epoch 1765270800000');
  });
});

describe('ticket fields', () => {
  it('shortens slash-separated statuses', () => {
    expect(normaliseTicketStatus('WL/14/GN')).toBe('WL 14');
    expect(normaliseTicketStatus('RAC/5')).toBe('RAC 5');
    expect(normaliseTicketStatus('GNWL/23/WL/11')).toBe('GNWL 23');
    expect(normaliseTicketStatus('CNF/B4/23/GN')).toBe('CNF');
    expect(normaliseTicketStatus('CNF/12')).toBe('CNF');
  });

  it('passes simple statuses through', () => {
    expect(normaliseTicketStatus('CNF')).toBe('CNF');
    expect(normaliseTicketStatus(' WL 12 ')).toBe('WL 12');
    expect(normaliseTicketStatus('CAN')).toBe('CAN');
    expect(normaliseTicketStatus('')).toBe('');
  });

  it('names berth codes', () => {
    expect(berthTypeName('SL')).toBe('Side Lower');
    expect(berthTypeName('lb')).toBe('Lower');
    expect(berthTypeName('UB')).toBe('Upper');
    expect(berthTypeName('ZZ')).toBe('ZZ');
    expect(berthTypeName('  ')).toBeNull();
    expect(berthTypeName(null)).toBeNull();
    expect(berthTypeName(undefined)).toBeNull();
  });

  it('names reservation classes', () => {
    expect(classNameFor('3A')).toBe('AC 3 Tier');
    expect(classNameFor('2a')).toBe('AC 2 Tier');
    expect(classNameFor('SL')).toBe('Sleeper');
    expect(classNameFor('XY')).toBe('XY');
  });

  it('parses fares given as numbers or strings', () => {
    expect(parseFare('1447')).toBe(1447);
    expect(parseFare('3,085')).toBe(3085);
    expect(parseFare(2385)).toBe(2385);
    expect(parseFare('')).toBeNull();
    expect(parseFare(null)).toBeNull();
    expect(parseFare('free')).toBeNull();
    expect(parseFare(-5)).toBeNull();
  });

  it('clamps confirmation chances into 0..1', () => {
    expect(clampChance(0.82)).toBe(0.82);
    expect(clampChance(1.4)).toBe(1);
    expect(clampChance(-0.1)).toBe(0);
    expect(clampChance(null)).toBeNull();
    expect(clampChance(Number.NaN)).toBeNull();
  });
});
