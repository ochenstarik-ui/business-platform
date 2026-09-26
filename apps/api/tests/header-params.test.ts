import { describe, expect, it } from 'vitest';
import { parseQValue, splitRespectingQuotes } from '../src/header-params.js';

describe('FND-API-95: apps/api/src/header-params.ts unit tests', () => {
  describe('parseQValue: строгий разбор q-весов', () => {
    it('корректно разбирает стандартные числовые веса в диапазоне 0..1', () => {
      expect(parseQValue('1')).toBe(1);
      expect(parseQValue('0.9')).toBe(0.9);
      expect(parseQValue('0.5')).toBe(0.5);
      expect(parseQValue('0.123')).toBe(0.123);
      expect(parseQValue('0')).toBe(0);
      expect(parseQValue('0.000')).toBe(0);
    });

    it('клампит значения больше 1 к 1, а меньше 0 к 0', () => {
      expect(parseQValue('1.5')).toBe(1);
      expect(parseQValue('100')).toBe(1);
      expect(parseQValue('-0.5')).toBe(0);
      expect(parseQValue('-10')).toBe(0);
    });

    it('отвергает нечисловые и бесконечные значения (Infinity, -Infinity, NaN) и возвращает 1', () => {
      expect(parseQValue('Infinity')).toBe(1);
      expect(parseQValue('-Infinity')).toBe(1);
      expect(parseQValue('+Infinity')).toBe(1);
      expect(parseQValue('NaN')).toBe(1);
      expect(parseQValue('invalid')).toBe(1);
      expect(parseQValue('')).toBe(1);
      expect(parseQValue('   ')).toBe(1);
    });

    it('снимает кавычки и выполняет повторный trim', () => {
      expect(parseQValue('"0.5"')).toBe(0.5);
      expect(parseQValue('"  0.5 "')).toBe(0.5);
      expect(parseQValue('"  0  "')).toBe(0);
      expect(parseQValue('"  1  "')).toBe(1);
      expect(parseQValue('""')).toBe(1);
      expect(parseQValue('"   "')).toBe(1);
      expect(parseQValue('"  Infinity  "')).toBe(1);
      expect(parseQValue('"  -Infinity  "')).toBe(1);
    });
  });

  describe('splitRespectingQuotes: разделение элементов с учётом кавычек', () => {
    it('делит строку по разделителю вне кавычек', () => {
      const result = splitRespectingQuotes('a, b, c', ',');
      expect(result.map((s) => s.trim())).toEqual(['a', 'b', 'c']);
    });

    it('сохраняет разделитель внутри кавычек без разделения', () => {
      const result = splitRespectingQuotes('a, "b, c", d', ',');
      expect(result.map((s) => s.trim())).toEqual(['a', '"b, c"', 'd']);
    });

    it('корректно работает с разделителем semicolon (;)', () => {
      const result = splitRespectingQuotes('en;q=0.9;format="text/plain;charset=utf-8"', ';');
      expect(result).toEqual(['en', 'q=0.9', 'format="text/plain;charset=utf-8"']);
    });

    it('обрабатывает экранированные кавычки внутри кавычек', () => {
      const result = splitRespectingQuotes('a, "b \\" c", d', ',');
      expect(result.map((s) => s.trim())).toEqual(['a', '"b \\" c"', 'd']);
    });

    it('обрабатывает незакрытые кавычки без исключений', () => {
      expect(() => splitRespectingQuotes('a, "unclosed, string', ',')).not.toThrow();
    });

    it('возвращает исходную строку в массиве, если разделитель не найден', () => {
      expect(splitRespectingQuotes('application/json', ',')).toEqual(['application/json']);
    });
  });
});
