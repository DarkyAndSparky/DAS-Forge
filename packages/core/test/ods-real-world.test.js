import { describe, it, expect } from 'vitest';
import { odsRef } from '../src/xlsx/read-ods.js';

// Found by reading a file that LibreOffice 24.2 wrote from our own writer's output (audit of 0.1.421).
describe('ODS names and dates as LibreOffice writes them', () => {
  it('turns an ODF range into the Excel notation', () => {
    expect(odsRef('$S.$B$2:.$B$3')).toBe('S!$B$2:$B$3');
    expect(odsRef('$S.A1')).toBe('S!A1');
    expect(odsRef("'$My sheet'.A1:.B2")).toBe("'My sheet'!A1:B2");
    expect(odsRef('of:=SUM(x)')).toBe('of:=SUM(x)');
  });
});
