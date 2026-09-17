import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage, normalizeSpaces } from '@krona/config/i18n';
import {
  RevenueOrdersChart,
  type RevenueOrdersDataPoint,
} from '../src/index.js';
import { readFileSync } from 'fs';
import { resolve } from 'path';

function getChartPoints(html: string): Array<{ cx: number; cy: number; raw: string }> {
  const matches = [...html.matchAll(/<circle[^>]*class="[^"]*\bkrona-chart-point\b[^"]*"[^>]*>/g)];
  return matches.map((m) => {
    const cxMatch = m[0].match(/\bcx="([^"]+)"/);
    const cyMatch = m[0].match(/\bcy="([^"]+)"/);
    return {
      cx: cxMatch ? parseFloat(cxMatch[1]!) : Number.NaN,
      cy: cyMatch ? parseFloat(cyMatch[1]!) : Number.NaN,
      raw: m[0],
    };
  });
}

function getChartBars(html: string): Array<{ x: number; y: number; width: number; height: number; raw: string }> {
  const matches = [...html.matchAll(/<rect[^>]*class="[^"]*\bkrona-chart-bar\b[^"]*"[^>]*>/g)];
  return matches.map((m) => {
    const xMatch = m[0].match(/\bx="([^"]+)"/);
    const yMatch = m[0].match(/\by="([^"]+)"/);
    const wMatch = m[0].match(/\bwidth="([^"]+)"/);
    const hMatch = m[0].match(/\bheight="([^"]+)"/);
    return {
      x: xMatch ? parseFloat(xMatch[1]!) : Number.NaN,
      y: yMatch ? parseFloat(yMatch[1]!) : Number.NaN,
      width: wMatch ? parseFloat(wMatch[1]!) : Number.NaN,
      height: hMatch ? parseFloat(hMatch[1]!) : Number.NaN,
      raw: m[0],
    };
  });
}

function getAxisLabels(html: string): string[] {
  const matches = [...html.matchAll(/<text[^>]*class="[^"]*\bkrona-chart-axis-label\b[^"]*"[^>]*>([\s\S]*?)<\/text>/g)];
  return matches.map((m) => normalizeSpaces(m[1]!.trim()));
}

function getRevenueAxisLabels(html: string): string[] {
  const matches = [...html.matchAll(/<text[^>]*class="[^"]*\bkrona-chart-axis-label--revenue\b[^"]*"[^>]*>([\s\S]*?)<\/text>/g)];
  return matches.map((m) => normalizeSpaces(m[1]!.trim()));
}

function getGridLineBounds(html: string): { left: number; right: number; middle: number } {
  const lines = [...html.matchAll(/<line\b[^>]*\bclass="[^"]*\bkrona-chart-grid-line\b[^"]*"[^>]*>/g)];
  for (const match of lines) {
    const lineTag = match[0];
    const x1Match = lineTag.match(/\bx1="([^"]+)"/);
    const x2Match = lineTag.match(/\bx2="([^"]+)"/);
    if (x1Match && x2Match) {
      const left = parseFloat(x1Match[1]!);
      const right = parseFloat(x2Match[1]!);
      return { left, right, middle: left + (right - left) / 2 };
    }
  }
  return { left: 54, right: 592, middle: 323 };
}

function getTableDataCells(html: string): Array<{ date: string; revenue: string; orders: string }> {
  const rowMatches = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];
  const rows: Array<{ date: string; revenue: string; orders: string }> = [];
  for (const row of rowMatches) {
    const tdMatches = [...row[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)];
    if (tdMatches.length >= 3) {
      rows.push({
        date: normalizeSpaces(tdMatches[0]![1]!.trim()),
        revenue: normalizeSpaces(tdMatches[1]![1]!.trim()),
        orders: normalizeSpaces(tdMatches[2]![1]!.trim()),
      });
    }
  }
  return rows;
}

describe('FND-UI-7: Revenue in RevenueOrdersChart preserves precision without binary float corruption', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. Requirement 7: Revenue exceeding MAX_SAFE_INTEGER gives exact signature
  //    and point position corresponding to its share of max
  // =========================================================================
  describe('1. Requirement 7: Exact signature and point position beyond Number.MAX_SAFE_INTEGER', () => {
    it('renders exact formatted signature for revenue exceeding Number.MAX_SAFE_INTEGER', () => {
      // 9_007_199_254_740_992 is 2^53 (Number.MAX_SAFE_INTEGER + 1)
      // 900719925474099205 minor units -> 9 007 199 254 740 992.05 RUB
      const largeRevenueMinor = '900719925474099205';

      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: largeRevenueMinor, ordersCount: 15 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const normalized = normalizeSpaces(html);

      // Must preserve exact minor units (.05 / ,05) and whole part
      expect(normalized).toContain('9 007 199 254 740 992,05 ₽');
      // If corrupted to Number, it would end in ,00
      expect(normalized).not.toContain('9 007 199 254 740 992,00');

      const cells = getTableDataCells(html);
      expect(cells.length).toBe(1);
      expect(cells[0]!.revenue).toContain('9 007 199 254 740 992,05 ₽');
    });

    it('positions points according to their exact share of maximum without float truncation', () => {
      // Max revenue = 18_014_398_509_481_984_00 (well beyond MAX_SAFE_INTEGER)
      // Point 1: 100% of max
      // Point 2: 50% of max
      // Point 3: 25% of max
      // Point 4: 0% of max
      const maxBig = 18_014_398_509_481_984_00n;
      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: maxBig.toString(), ordersCount: 10 },
        { date: '02.09', revenueMinor: (maxBig / 2n).toString(), ordersCount: 20 },
        { date: '03.09', revenueMinor: (maxBig / 4n).toString(), ordersCount: 30 },
        { date: '04.09', revenueMinor: '0', ordersCount: 40 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const points = getChartPoints(html);
      expect(points.length).toBe(4);

      const [p100, p50, p25, p0] = points;
      expect(p100).toBeDefined();
      expect(p50).toBeDefined();
      expect(p25).toBeDefined();
      expect(p0).toBeDefined();

      // SVG coordinate system: y=0 is top. Max value has smallest cy; 0 has largest cy.
      const cy100 = p100!.cy;
      const cy0 = p0!.cy;
      const heightSpan = cy0 - cy100;
      expect(heightSpan).toBeGreaterThan(0);

      // p50 must be exactly halfway
      const expectedCy50 = cy0 - 0.5 * heightSpan;
      expect(Math.abs(p50!.cy - expectedCy50)).toBeLessThanOrEqual(0.01);

      // p25 must be exactly at 25% height
      const expectedCy25 = cy0 - 0.25 * heightSpan;
      expect(Math.abs(p25!.cy - expectedCy25)).toBeLessThanOrEqual(0.01);

      // Strict vertical ordering
      expect(cy100).toBeLessThan(p50!.cy);
      expect(p50!.cy).toBeLessThan(p25!.cy);
      expect(p25!.cy).toBeLessThan(cy0);
    });

    it('distinguishes point positions when revenue differences are beyond Number.MAX_SAFE_INTEGER', () => {
      // 9_007_199_254_740_994n vs 9_007_199_254_740_992n
      // In JS Number: both round to 9007199254740992 or lose difference if divided by float
      const maxVal = 9_007_199_254_740_994n;
      const lowerVal = 9_007_199_254_740_992n;

      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: maxVal.toString(), ordersCount: 10 },
        { date: '02.09', revenueMinor: lowerVal.toString(), ordersCount: 10 },
        { date: '03.09', revenueMinor: '0', ordersCount: 10 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const points = getChartPoints(html);
      expect(points.length).toBe(3);

      // Point 1 is max, Point 2 is strictly lower than Point 1
      expect(points[0]!.cy).toBeLessThan(points[1]!.cy);
    });
  });

  // =========================================================================
  // 2. Requirement 8: Two points differing by 1 minor unit beyond safe integer
  //    give distinct signatures
  // =========================================================================
  describe('2. Requirement 8: Distinct signatures for values differing by 1 minor unit beyond safe integer', () => {
    it('renders different signatures for two points differing by 1 minor unit beyond Number.MAX_SAFE_INTEGER', () => {
      // Both values exceed Number.MAX_SAFE_INTEGER (9_007_199_254_740_991).
      // In double-precision float: Number('900719925474099205') === Number('900719925474099206') (both 900719925474099200)
      const sum1 = '900719925474099205';
      const sum2 = '900719925474099206';

      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: sum1, ordersCount: 10 },
        { date: '02.09', revenueMinor: sum2, ordersCount: 10 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const cells = getTableDataCells(html);
      expect(cells.length).toBe(2);

      const label1 = cells[0]!.revenue;
      const label2 = cells[1]!.revenue;

      // Both labels must be exact and must NOT be equal
      expect(label1).toContain('9 007 199 254 740 992,05 ₽');
      expect(label2).toContain('9 007 199 254 740 992,06 ₽');
      expect(label1).not.toBe(label2);
    });

    it('renders different signatures when passing BigInt values directly', () => {
      const sum1 = 9_007_199_254_740_992_01n;
      const sum2 = 9_007_199_254_740_992_02n;

      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: sum1, ordersCount: 5 },
        { date: '02.09', revenueMinor: sum2, ordersCount: 5 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const cells = getTableDataCells(html);
      expect(cells.length).toBe(2);

      expect(cells[0]!.revenue).toContain('9 007 199 254 740 992,01 ₽');
      expect(cells[1]!.revenue).toContain('9 007 199 254 740 992,02 ₽');
      expect(cells[0]!.revenue).not.toBe(cells[1]!.revenue);
    });
  });

  // =========================================================================
  // 3. Requirement 9: Money axis labels built from minor units, not float product
  // =========================================================================
  describe('3. Requirement 9: Axis labels built from minor units without float rounding or integer truncation', () => {
    it('does not round axis label to integer when value has a fractional part (e.g. 1.5M)', () => {
      // 150_000_000 minor units = 1,500,000.00 RUB = 1.5M
      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: '150000000', ordersCount: 10 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const axisLabels = getAxisLabels(html);
      expect(axisLabels.length).toBeGreaterThan(0);

      // Acceptance criterion: "подпись оси округляется до целого вместо точного значения" MUST FAIL.
      // Top axis label must NOT truncate 1.5M to 1M or 2M.
      // It must contain either '1,5' or '1.5' or '1 500 000' (or ',5').
      const hasFractionOrExact = axisLabels.some(
        (lbl) => lbl.includes('1,5') || lbl.includes('1.5') || lbl.includes('1 500 000') || lbl.includes(',5') || lbl.includes('.5'),
      );
      expect(
        hasFractionOrExact,
        `Expected axis labels to preserve fraction (got: ${axisLabels.join(', ')})`,
      ).toBe(true);

      // Verify that no axis label is erroneously rounded to just '1 млн' / '2 млн' / '1M' / '2M' without fraction
      const topLabel = axisLabels[0] ?? '';
      expect(topLabel).not.toMatch(/^1\s*(?:млн|M|₽)?$/i);
      expect(topLabel).not.toMatch(/^2\s*(?:млн|M|₽)?$/i);

      // Verify without currencyCode (short format via formatRevenueAxis preserves decimal remainder)
      const htmlShort = renderToStaticMarkup(
        <RevenueOrdersChart
          data={[{ date: '01.09', revenueMinor: '1500000', ordersCount: 5 }]}
        />,
      );
      const axisLabelsShort = getAxisLabels(htmlShort);
      const hasShortFraction = axisLabelsShort.some(
        (lbl) => lbl.includes('1.5') || lbl.includes('1,5'),
      );
      expect(
        hasShortFraction,
        `Expected short axis label to preserve decimal fraction like 1.5M, got: ${axisLabelsShort.join(', ')}`,
      ).toBe(true);
    });

    it('builds axis labels for large amounts beyond MAX_SAFE_INTEGER without binary float artifacts', () => {
      const hugeMinor = '900719925474099200';
      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: hugeMinor, ordersCount: 20 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const axisLabels = getAxisLabels(html);
      expect(axisLabels.length).toBeGreaterThan(0);

      for (const label of axisLabels) {
        expect(label).not.toContain('NaN');
        expect(label).not.toContain('undefined');
        // No float binary artifacts like 0.0000000000000002
        expect(label).not.toMatch(/00000000\d/);
        expect(label).not.toMatch(/99999999\d/);
      }
    });

    it('constructs axis labels via integer div/rem or formatMoneyTransport rather than float product', () => {
      // 125_000_000 minor units = 1.25M
      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: '125000000', ordersCount: 10 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const axisLabels = getAxisLabels(html);
      expect(axisLabels.length).toBeGreaterThan(0);

      // Look for 1,25 or 1.25 or 1 250 000
      const hasDetailedFraction = axisLabels.some(
        (lbl) => lbl.includes('1,25') || lbl.includes('1.25') || lbl.includes('1 250 000') || lbl.includes(',25') || lbl.includes('.25'),
      );
      expect(
        hasDetailedFraction,
        `Expected axis labels to preserve two-digit fraction without float rounding (got: ${axisLabels.join(', ')})`,
      ).toBe(true);
    });

    it('renders revenue axis labels in markup without currencyCode matching integer formatter with and without fractional part', () => {
      // 1. With fractional part in top label: 1.2M (1200000 minor units)
      const html12M = renderToStaticMarkup(
        <RevenueOrdersChart
          data={[{ date: '01.09', revenueMinor: '1200000', ordersCount: 1 }]}
        />,
      );
      const revLabels12M = getRevenueAxisLabels(html12M);
      expect(revLabels12M).toEqual(['0', '400k', '800k', '1.2M']);
      expect(revLabels12M[3]).toBe('1.2M');
      expect(revLabels12M[3]).not.toBe('1M');

      // 2. Without fractional part in top label: 2M (2000000 minor units)
      const html2M = renderToStaticMarkup(
        <RevenueOrdersChart
          data={[{ date: '01.09', revenueMinor: '2000000', ordersCount: 1 }]}
        />,
      );
      const revLabels2M = getRevenueAxisLabels(html2M);
      expect(revLabels2M).toEqual(['0', '666.6k', '1.3M', '2M']);
      expect(revLabels2M[3]).toBe('2M');
      expect(revLabels2M[3]).not.toBe('2.0M');
      expect(revLabels2M[1]).toBe('666.6k');
      expect(revLabels2M[2]).toBe('1.3M');
      expect(revLabels2M[1]).not.toBe('666k');
      expect(revLabels2M[2]).not.toBe('1M');

      // 3. Both integer and fractional ticks: 1.5M (1500000 minor units)
      const html15M = renderToStaticMarkup(
        <RevenueOrdersChart
          data={[{ date: '01.09', revenueMinor: '1500000', ordersCount: 1 }]}
        />,
      );
      const revLabels15M = getRevenueAxisLabels(html15M);
      expect(revLabels15M).toEqual(['0', '500k', '1M', '1.5M']);
      expect(revLabels15M[2]).toBe('1M');
      expect(revLabels15M[3]).toBe('1.5M');
      expect(revLabels15M[3]).not.toBe('1M');
    });

    it('renders exact revenue axis labels in markup without currencyCode for amounts beyond Number.MAX_SAFE_INTEGER', () => {
      // 9007199254740993000000 minor units = 9007199254740993M
      // 9007199254740993 is MAX_SAFE_INTEGER + 2. In float, it collapses to 9007199254740992.
      const beyondSafe = '9007199254740993000000';
      const html = renderToStaticMarkup(
        <RevenueOrdersChart
          data={[{ date: '01.09', revenueMinor: beyondSafe, ordersCount: 1 }]}
        />,
      );
      const revLabels = getRevenueAxisLabels(html);
      expect(revLabels.length).toBe(4);
      expect(revLabels[3]).toBe('9007199254740993M');
      expect(revLabels[3]).not.toBe('9007199254740992M');
      expect(revLabels[3]).not.toBe('9007199254740992.0M');
      expect(revLabels[3]).not.toMatch(/e\+/);
      expect(revLabels[3]).not.toMatch(/00000000\d/);
      expect(revLabels[3]).not.toMatch(/99999999\d/);
    });
  });

  // =========================================================================
  // 4. Requirement 10: Preserved behavior (empty data, single point, zero revenue, orders count)
  // =========================================================================
  describe('4. Requirement 10: Preserved behavior for edge cases and orders count', () => {
    it('handles empty dataset gracefully with accessible empty state', () => {
      const html = renderToStaticMarkup(<RevenueOrdersChart data={[]} />);

      expect(html).toContain('krona-chart-body--empty');
      expect(html).toContain('Нет данных за выбранный период');
      expect(html).not.toContain('krona-chart-point');
    });

    it('handles loading and error states correctly', () => {
      const loadingHtml = renderToStaticMarkup(<RevenueOrdersChart data={[]} loading={true} />);
      expect(loadingHtml).toContain('krona-chart-body--loading');
      expect(loadingHtml).toContain('krona-skeleton');

      const onRetry = vi.fn();
      const errorHtml = renderToStaticMarkup(
        <RevenueOrdersChart data={[]} error="Сбой загрузки" onRetry={onRetry} />,
      );
      expect(errorHtml).toContain('krona-chart-body--error');
      expect(errorHtml).toContain('Сбой загрузки');
      expect(errorHtml).toContain('Повторить');
    });

    it('handles single data point without crashing or layout distortion', () => {
      const data: RevenueOrdersDataPoint[] = [
        { date: '15.09', revenueMinor: '50000000', ordersCount: 12 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );

      // Exactly 1 point and 1 bar
      const points = getChartPoints(html);
      const bars = getChartBars(html);
      expect(points.length).toBe(1);
      expect(bars.length).toBe(1);

      // Coordinates must be finite and valid
      expect(Number.isFinite(points[0]!.cx)).toBe(true);
      expect(Number.isFinite(points[0]!.cy)).toBe(true);
      expect(Number.isNaN(points[0]!.cx)).toBe(false);
      expect(Number.isNaN(points[0]!.cy)).toBe(false);

      expect(Number.isFinite(bars[0]!.x)).toBe(true);
      expect(Number.isFinite(bars[0]!.y)).toBe(true);
      expect(bars[0]!.height).toBeGreaterThan(0);

      // Single point is at the maximum revenue position
      const twoPointHtml = renderToStaticMarkup(
        <RevenueOrdersChart
          data={[
            { date: '15.09', revenueMinor: '50000000', ordersCount: 12 },
            { date: '16.09', revenueMinor: '0', ordersCount: 0 },
          ]}
          currencyCode="RUB"
        />,
      );
      const twoPoints = getChartPoints(twoPointHtml);
      expect(twoPoints.length).toBe(2);

      // Single point's vertical coordinate must match the max coordinate of a multi-point chart with the same max
      expect(Math.abs(points[0]!.cy - twoPoints[0]!.cy)).toBeLessThanOrEqual(0.01);

      // Single point's horizontal coordinate must be exactly at the center of the plot area, not displaced to left edge
      const bounds = getGridLineBounds(html);
      expect(points[0]!.cx).toBe(bounds.middle);
      expect(points[0]!.cx).toBe(323);
      expect(points[0]!.cx).not.toBe(bounds.left);

      // Companion table has 1 row
      const cells = getTableDataCells(html);
      expect(cells.length).toBe(1);
      expect(cells[0]!.date).toBe('15.09');
      expect(cells[0]!.orders).toBe('12');
    });

    it('handles all-zero revenue without divide-by-zero or NaN coordinates', () => {
      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: '0', ordersCount: 5 },
        { date: '02.09', revenueMinor: '0', ordersCount: 8 },
      ];

      let html = '';
      expect(() => {
        html = renderToStaticMarkup(
          <RevenueOrdersChart data={data} currencyCode="RUB" />,
        );
      }).not.toThrow();

      expect(html).not.toContain('NaN');
      expect(html).not.toContain('Infinity');

      const points = getChartPoints(html);
      expect(points.length).toBe(2);
      for (const pt of points) {
        expect(Number.isFinite(pt.cy)).toBe(true);
        expect(Number.isNaN(pt.cy)).toBe(false);
      }

      // When revenue is 0 for all points, all revenue points share the same baseline coordinate
      expect(points[0]!.cy).toBe(points[1]!.cy);
    });

    it('handles orders count independently from money, scaling bar heights proportionally', () => {
      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: '100000', ordersCount: 10 },
        { date: '02.09', revenueMinor: '200000', ordersCount: 20 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );

      const bars = getChartBars(html);
      expect(bars.length).toBe(2);

      // Bar for ordersCount=20 should have twice the height of ordersCount=10
      const h1 = bars[0]!.height;
      const h2 = bars[1]!.height;
      expect(h1).toBeGreaterThan(0);
      expect(h2).toBeGreaterThan(0);
      expect(Math.abs(h2 - 2 * h1)).toBeLessThanOrEqual(0.01);

      // Companion table displays orders count
      const cells = getTableDataCells(html);
      expect(cells[0]!.orders).toBe('10');
      expect(cells[1]!.orders).toBe('20');
    });
  });

  // =========================================================================
  // 5. Acceptance Criteria: Direct mutation resistance
  // =========================================================================
  describe('5. Acceptance Criteria: Verification against regressions and mutations', () => {
    it('MUTATION 1: max revenue is NOT computed via Number() conversion', () => {
      // Point 1: 9007199254740993 (MAX_SAFE_INTEGER + 2)
      // Point 2: 9007199254740992 (MAX_SAFE_INTEGER + 1)
      // Number('9007199254740993') === 9007199254740992
      // If max revenue converts to Number(), max is 9007199254740992.
      // Point 1 would equal or exceed max erroneously, and Point 1 and 2 would have identical y coordinates.
      const p1Minor = '9007199254740993';
      const p2Minor = '9007199254740992';

      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: p1Minor, ordersCount: 5 },
        { date: '02.09', revenueMinor: p2Minor, ordersCount: 5 },
        { date: '03.09', revenueMinor: '0', ordersCount: 5 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const points = getChartPoints(html);
      expect(points.length).toBe(3);

      // In BigInt: p1Minor > p2Minor, so p1 has higher value -> smaller cy
      expect(points[0]!.cy).not.toBe(points[1]!.cy);
      expect(points[0]!.cy).toBeLessThan(points[1]!.cy);
    });

    it('MUTATION 2: point share is NOT computed via Number(val) / Number(max)', () => {
      // maxVal = 18_014_398_509_481_984_00n
      // val = 9_007_199_254_740_992_00n (exactly 50%)
      const maxVal = 18_014_398_509_481_984_00n;
      const midVal = 9_007_199_254_740_992_00n;

      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: maxVal.toString(), ordersCount: 10 },
        { date: '02.09', revenueMinor: midVal.toString(), ordersCount: 10 },
        { date: '03.09', revenueMinor: '0', ordersCount: 10 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const points = getChartPoints(html);
      expect(points.length).toBe(3);

      const topCy = points[0]!.cy;
      const midCy = points[1]!.cy;
      const baseCy = points[2]!.cy;

      const span = baseCy - topCy;
      const ratio = (baseCy - midCy) / span;

      // Ratio must be exactly 0.5 without float distortion
      expect(Math.abs(ratio - 0.5)).toBeLessThanOrEqual(0.001);
    });

    it('MUTATION 3: share is strictly clamped to [0, 1] range', () => {
      // A negative or corrupt revenue must not produce coordinates outside chart bounds
      const data: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: '1000000', ordersCount: 10 },
        { date: '02.09', revenueMinor: '-500000', ordersCount: 10 },
        { date: '03.09', revenueMinor: '0', ordersCount: 10 },
      ];

      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={data} currencyCode="RUB" />,
      );
      const points = getChartPoints(html);
      expect(points.length).toBe(3);

      const topCy = points[0]!.cy;
      const baseCy = points[2]!.cy;
      const negCy = points[1]!.cy;

      // negCy must NOT be positioned below the baseline (i.e. greater than baseCy)
      expect(negCy).toBeLessThanOrEqual(baseCy);
      expect(negCy).toBeGreaterThanOrEqual(topCy);
      // It should be clamped to baseline (share = 0)
      expect(Math.abs(negCy - baseCy)).toBeLessThanOrEqual(0.01);
    });

    it('MUTATION 4: single point position is NOT displaced or computed differently', () => {
      const dataSingle: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: '8000000', ordersCount: 10 },
      ];
      const dataDual: RevenueOrdersDataPoint[] = [
        { date: '01.09', revenueMinor: '8000000', ordersCount: 10 },
        { date: '02.09', revenueMinor: '0', ordersCount: 0 },
      ];

      const htmlSingle = renderToStaticMarkup(<RevenueOrdersChart data={dataSingle} />);
      const htmlDual = renderToStaticMarkup(<RevenueOrdersChart data={dataDual} />);

      const pointsSingle = getChartPoints(htmlSingle);
      const pointsDual = getChartPoints(htmlDual);

      expect(pointsSingle.length).toBe(1);
      expect(pointsDual.length).toBe(2);

      // Single point vertical coordinate must match the maximum revenue coordinate of dual points
      expect(Math.abs(pointsSingle[0]!.cy - pointsDual[0]!.cy)).toBeLessThanOrEqual(0.01);

      // Single point horizontal coordinate must be centered in the plot area, not displaced to left edge
      const boundsSingle = getGridLineBounds(htmlSingle);
      expect(pointsSingle[0]!.cx).toBe(boundsSingle.middle);
      expect(pointsSingle[0]!.cx).toBe(323);
      expect(pointsSingle[0]!.cx).not.toBe(boundsSingle.left);
    });

    it('MUTATION 5: revenue axis label in markup without currencyCode is NOT built via float rounding', () => {
      // Float rounding or Number() conversion loses precision on values beyond Number.MAX_SAFE_INTEGER
      const beyondSafe = '9007199254740993000000'; // 9007199254740993M
      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={[{ date: '01.09', revenueMinor: beyondSafe, ordersCount: 1 }]} />,
      );
      const revLabels = getRevenueAxisLabels(html);
      expect(revLabels.length).toBe(4);
      // Under float conversion, Number(9007199254740993000000n / 1000000n) rounds to 9007199254740992
      expect(revLabels[3]).toBe('9007199254740993M');
      expect(revLabels[3]).not.toBe('9007199254740992M');
      expect(revLabels[3]).not.toBe('9007199254740992.0M');
    });

    it('MUTATION 6: short revenue axis does NOT discard fractional part (e.g. 1.2M is not truncated to 1M)', () => {
      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={[{ date: '01.09', revenueMinor: '1200000', ordersCount: 1 }]} />,
      );
      const revLabels = getRevenueAxisLabels(html);
      expect(revLabels.length).toBe(4);
      // Top label must retain .2 and not be truncated to integer '1M'
      expect(revLabels[3]).toBe('1.2M');
      expect(revLabels[3]).not.toBe('1M');
      // Sub-ticks must retain fractional parts
      expect(revLabels[1]).toBe('400k');
      expect(revLabels[2]).toBe('800k');
    });
  });

  // =========================================================================
  // 6. Architectural and Code Invariants
  // =========================================================================
  describe('6. Architectural Invariants in RevenueOrdersChart.tsx', () => {
    it('verifies toFixed, parseFloat, and Number( are strictly absent on money values in RevenueOrdersChart.tsx', () => {
      const chartPath = resolve(__dirname, '../src/dashboard/RevenueOrdersChart.tsx');
      const content = readFileSync(chartPath, 'utf8');

      // Strip comments
      const codeWithoutComments = content.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');

      // Check for toFixed on money
      const toFixedMatches = codeWithoutComments.match(/\b\w+\.toFixed\s*\(/g) || [];
      expect(
        toFixedMatches,
        `RevenueOrdersChart.tsx must not use toFixed: ${toFixedMatches.join(', ')}`,
      ).toEqual([]);

      // Check for parseFloat on money/amounts
      const parseFloatMatches = codeWithoutComments.match(/\bparseFloat\s*\([^)]*(?:revenue|amount|money)[^)]*\)/gi) || [];
      expect(
        parseFloatMatches,
        `RevenueOrdersChart.tsx must not use parseFloat on money: ${parseFloatMatches.join(', ')}`,
      ).toEqual([]);

      // Check that revenueMinor is never wrapped in Number(...)
      const numberOnMoneyMatches = codeWithoutComments.match(/\bNumber\s*\([^)]*(?:revenueMinor|amount_minor|revenue)[^)]*\)/gi) || [];
      expect(
        numberOnMoneyMatches,
        `RevenueOrdersChart.tsx must not convert revenue/amount to Number: ${numberOnMoneyMatches.join(', ')}`,
      ).toEqual([]);
    });

    it('contains ZERO raw Russian/Cyrillic characters in RevenueOrdersChart.tsx', () => {
      const chartPath = resolve(__dirname, '../src/dashboard/RevenueOrdersChart.tsx');
      const content = readFileSync(chartPath, 'utf8');
      const lines = content.split('\n');
      const cyrillicRegex = /[а-яё]/i;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const stripped = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
        if (cyrillicRegex.test(stripped)) {
          throw new Error(`Raw Cyrillic found in RevenueOrdersChart.tsx:${i + 1}: ${line}`);
        }
      }
    });
  });
});
