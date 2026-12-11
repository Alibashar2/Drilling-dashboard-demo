// BOP nipple-down data: an operation the report codes as "Nipple down B.O.P" must be shown as one, whatever its activity group.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classifyOperation } from '../upstream/src/lib/operations';
import { bopEvents, NO_FILTERS, type WellData } from '../upstream/src/lib/kpiDashboard';

const { tables } = JSON.parse(readFileSync('public/data/demo-dataset.json', 'utf8'));
const well = (name: string) => tables.wells.find((w: any) => w.name === name);
const opsOf = (name: string) => tables.operations.filter((o: any) => o.well_id === well(name).id);
const nd = (name: string) => bopEvents([{ well: well(name), recs: [], eq: { operations: opsOf(name), sections: tables.hole_sections.filter((s: any) => s.well_id === well(name).id), runs: [], casings: [] } } as unknown as WellData], NO_FILTERS).filter(e => e.type === 'N/D');

describe('BOP nipple down', () => {
  it('a BOP task inside a wireline run is a BOP operation', () => {
    expect(classifyOperation('Nipple down B.O.P', 'Wireline run', "N/D 13-5/8'' 10K BOP Stack.", false).code).toBe('BOP_REMOVE');
    expect(classifyOperation('Function test B.O.P', 'Wireline run', 'Function test BOP.', false).code).toBe('BOP_TEST');
  });
  it('other tasks inside a wireline run are still logging', () => {
    expect(classifyOperation('Run wireline', 'Wireline run', 'RIH logging tools', false).code).toBe('WL_LOG');
    expect(classifyOperation('Rig up', 'Wireline run', 'R/U wireline', false).code).toBe('WL_LOG');
  });
  it('every "Nipple down B.O.P" row of the two reports is a BOP removal', () => {
    const rows = tables.operations.filter((o: any) => /nipple down b\.?o\.?p/i.test(o.task_raw ?? ''));
    expect(rows).toHaveLength(3);
    expect(rows.every((o: any) => o.type_code === 'BOP_REMOVE')).toBe(true);
  });
  it('XX-2 has its recorded nipple-down: 1.5 h, cell Q442', () => {
    expect(nd('XX-2').map(e => e.hours)).toEqual([1.5]);
    expect(opsOf('XX-2').find((o: any) => o.type_code === 'BOP_REMOVE').source_ref).toBe('Daily Time Breakdown.xlsx!Q442');
  });
  it('XX-1 is unchanged', () => expect(nd('XX-1').map(e => e.hours)).toEqual([3.5]));
});
