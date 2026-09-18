import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { t } from '@krona/config/i18n';
import {
  compareMoneyBoundaries,
  countActiveFilters,
  isFilterValueEmpty,
  isMoneyRangeFilter,
  isValidMoneyBoundary,
} from '../filter/serialization.js';
import type {
  DateRangeFilterDef,
  DateRangeValue,
  FilterBarProps,
  FilterDef,
  FilterValue,
  FilterValues,
  NumberRangeFilterDef,
  NumberRangeValue,
  SelectFilterDef,
  TextFilterDef,
} from '../filter/types.js';
import { Badge } from './Badge.js';
import { Button } from './Button.js';
import { Drawer } from './Drawer.js';

export function FilterBar<Fields extends string = string>({
  filters,
  values: controlledValues,
  defaultValue,
  onChange,
  debounceMs = 300,
  className = '',
  showActiveChips = true,
  showClearAll = true,
  showActiveCount = true,
  ariaLabel,
  ariaLabelKey,
  isMobile,
  mobileDrawerOpen: controlledMobileDrawerOpen,
  onMobileDrawerOpenChange,
}: FilterBarProps<Fields>): React.JSX.Element {
  const instanceId = useId();
  const [internalValues, setInternalValues] = useState<FilterValues<Fields>>(
    defaultValue || {},
  );
  const [draftTexts, setDraftTexts] = useState<Record<string, string>>({});
  const [announcement, setAnnouncement] = useState<string>('');
  const [internalMobileDrawerOpen, setInternalMobileDrawerOpen] = useState(false);
  const mobileToggleRef = useRef<HTMLButtonElement | null>(null);

  const isMobileDrawerOpen =
    controlledMobileDrawerOpen !== undefined
      ? controlledMobileDrawerOpen
      : internalMobileDrawerOpen;

  const handleMobileDrawerOpenChange = useCallback(
    (open: boolean) => {
      if (controlledMobileDrawerOpen === undefined) {
        setInternalMobileDrawerOpen(open);
      }
      onMobileDrawerOpenChange?.(open);
    },
    [controlledMobileDrawerOpen, onMobileDrawerOpenChange],
  );

  const debounceTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const values: FilterValues<Fields> = useMemo(() => {
    return controlledValues !== undefined ? controlledValues : internalValues;
  }, [controlledValues, internalValues]);

  // Synchronize draft texts when values change from outside
  useEffect(() => {
    const nextDrafts: Record<string, string> = {};
    for (const f of filters) {
      if (f.type === 'text') {
        const currentVal = values[f.field];
        nextDrafts[f.field] = typeof currentVal === 'string' ? currentVal : '';
      }
    }
    setDraftTexts(nextDrafts);
  }, [values, filters]);

  // Clean up debounce timers on unmount
  useEffect(() => {
    const timers = debounceTimersRef.current;
    return () => {
      for (const key of Object.keys(timers)) {
        clearTimeout(timers[key]);
      }
    };
  }, []);

  const triggerChange = useCallback(
    (nextValues: FilterValues<Fields>) => {
      if (controlledValues === undefined) {
        setInternalValues(nextValues);
      }
      onChange?.(nextValues);
    },
    [controlledValues, onChange],
  );

  const updateSingleFilter = useCallback(
    (field: Fields, newValue: FilterValue) => {
      const next: FilterValues<Fields> = { ...values };
      if (isFilterValueEmpty(newValue)) {
        delete next[field];
      } else {
        next[field] = newValue;
      }
      triggerChange(next);
    },
    [values, triggerChange],
  );

  const handleTextChange = useCallback(
    (field: Fields, text: string, customDebounce?: number) => {
      setDraftTexts((prev) => ({ ...prev, [field]: text }));

      const delay = customDebounce !== undefined ? customDebounce : debounceMs;

      if (debounceTimersRef.current[field]) {
        clearTimeout(debounceTimersRef.current[field]);
      }

      if (delay <= 0) {
        updateSingleFilter(field, text.trim() === '' ? undefined : text);
      } else {
        debounceTimersRef.current[field] = setTimeout(() => {
          updateSingleFilter(field, text.trim() === '' ? undefined : text);
        }, delay);
      }
    },
    [debounceMs, updateSingleFilter],
  );

  const handleTextKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>, field: Fields) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (debounceTimersRef.current[field]) {
          clearTimeout(debounceTimersRef.current[field]);
        }
        const text = draftTexts[field] ?? '';
        updateSingleFilter(field, text.trim() === '' ? undefined : text);
      }
    },
    [draftTexts, updateSingleFilter],
  );

  const getFilterLabel = useCallback((filter: FilterDef<Fields>): string => {
    if (filter.labelKey) {
      return t(filter.labelKey);
    }
    return filter.label;
  }, []);

  const handleRemoveFilter = useCallback(
    (field: Fields) => {
      const targetFilter = filters.find((f) => f.field === field);
      const label = targetFilter ? getFilterLabel(targetFilter) : String(field);

      const next: FilterValues<Fields> = { ...values };
      delete next[field];

      if (targetFilter?.type === 'text') {
        setDraftTexts((prev) => ({ ...prev, [field]: '' }));
      }

      setAnnouncement(t('filter.removedAnnouncement', { label }));
      triggerChange(next);
    },
    [filters, getFilterLabel, values, triggerChange],
  );

  const handleClearAll = useCallback(() => {
    setDraftTexts({});
    setAnnouncement(t('filter.clearedAllAnnouncement'));
    triggerChange({});
  }, [triggerChange]);

  const activeCount = useMemo(() => {
    return countActiveFilters(values, filters);
  }, [values, filters]);

  // Compute active chips
  const activeChips = useMemo(() => {
    const list: { field: Fields; label: string; formattedValue: string }[] = [];

    for (const filter of filters) {
      const val = values[filter.field];
      if (isFilterValueEmpty(val)) {
        continue;
      }

      const label = getFilterLabel(filter);
      let formattedValue = '';

      if (filter.type === 'text') {
        formattedValue = `"${String(val)}"`;
      } else if (filter.type === 'select') {
        if (Array.isArray(val)) {
          const selectedLabels = val.map((v) => {
            const opt = filter.options.find((o) => o.value === v);
            return opt ? (opt.labelKey ? t(opt.labelKey) : opt.label) : String(v);
          });
          formattedValue = selectedLabels.join(', ');
        } else {
          const opt = filter.options.find((o) => o.value === val);
          formattedValue = opt ? (opt.labelKey ? t(opt.labelKey) : opt.label) : String(val);
        }
      } else if (filter.type === 'date-range') {
        const range = val as DateRangeValue;
        if (range.from && range.to) {
          formattedValue = `${range.from} — ${range.to}`;
        } else if (range.from) {
          formattedValue = `${t('filter.from')} ${range.from}`;
        } else if (range.to) {
          formattedValue = `${t('filter.to')} ${range.to}`;
        }
      } else if (filter.type === 'number-range' || (filter as FilterDef<Fields>).type === 'money-range') {
        const range = val as NumberRangeValue;
        const isMoney = isMoneyRangeFilter(filter);
        if (range.min !== undefined && range.max !== undefined) {
          if (isMoney && compareMoneyBoundaries(range.min, range.max) === 0) {
            formattedValue = `${range.min}`;
          } else {
            formattedValue = `${range.min} — ${range.max}`;
          }
        } else if (range.min !== undefined) {
          formattedValue = `≥ ${range.min}`;
        } else if (range.max !== undefined) {
          formattedValue = `≤ ${range.max}`;
        }
      }

      list.push({ field: filter.field, label, formattedValue });
    }

    return list;
  }, [filters, values, getFilterLabel]);

  const regionLabel = ariaLabel || (ariaLabelKey ? t(ariaLabelKey) : t('filter.searchRegion'));

  const renderFilterItems = (idSuffix = '') =>
    filters.map((filter) => {
      const fieldId = `krona-filter-${instanceId}-${filter.field}${idSuffix}`;
      const label = getFilterLabel(filter);

      if (filter.type === 'text') {
        const textFilter = filter as TextFilterDef<Fields>;
        const placeholder = textFilter.placeholderKey
          ? t(textFilter.placeholderKey)
          : textFilter.placeholder || t('filter.searchPlaceholder');

        const currentVal = draftTexts[filter.field] ?? '';

        return (
          <div key={filter.field} className="krona-filter-item krona-filter-item--text">
            <label htmlFor={fieldId} className="krona-filter-label">
              {label}
            </label>
            <div className="krona-filter-input-wrapper">
              <input
                id={fieldId}
                type="text"
                className="krona-filter-input"
                value={currentVal}
                placeholder={placeholder}
                onChange={(e) =>
                  handleTextChange(filter.field, e.target.value, textFilter.debounceMs)
                }
                onKeyDown={(e) => handleTextKeyDown(e, filter.field)}
              />
              {currentVal && (
                <button
                  type="button"
                  className="krona-filter-clear-input"
                  aria-label={t('filter.removeFilter', { label })}
                  onClick={() => handleRemoveFilter(filter.field)}
                >
                  ×
                </button>
              )}
            </div>
          </div>
        );
      }

      if (filter.type === 'select') {
        const selectFilter = filter as SelectFilterDef<Fields>;
        const placeholder = selectFilter.placeholderKey
          ? t(selectFilter.placeholderKey)
          : selectFilter.placeholder || t('filter.selectPlaceholder');

        const currentVal = values[filter.field];
        const selectValue =
          currentVal === null || currentVal === undefined
            ? ''
            : Array.isArray(currentVal)
              ? currentVal.join(',')
              : String(currentVal);

        return (
          <div key={filter.field} className="krona-filter-item krona-filter-item--select">
            <label htmlFor={fieldId} className="krona-filter-label">
              {label}
            </label>
            <select
              id={fieldId}
              className="krona-filter-select"
              value={selectValue}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '') {
                  updateSingleFilter(filter.field, undefined);
                } else if (selectFilter.multiple) {
                  updateSingleFilter(filter.field, val.split(','));
                } else {
                  updateSingleFilter(filter.field, val);
                }
              }}
            >
              <option value="">{placeholder}</option>
              {selectFilter.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.labelKey ? t(opt.labelKey) : opt.label}
                </option>
              ))}
            </select>
          </div>
        );
      }

      if (filter.type === 'date-range') {
        const dateFilter = filter as DateRangeFilterDef<Fields>;
        const range: DateRangeValue =
          (values[filter.field] as DateRangeValue | undefined) || {};

        const fromId = `${fieldId}-from`;
        const toId = `${fieldId}-to`;

        const fromLabelText = dateFilter.fromLabelKey
          ? t(dateFilter.fromLabelKey)
          : dateFilter.fromLabel || t('filter.from');

        const toLabelText = dateFilter.toLabelKey
          ? t(dateFilter.toLabelKey)
          : dateFilter.toLabel || t('filter.to');

        return (
          <fieldset
            key={filter.field}
            className="krona-filter-item krona-filter-item--date-range"
          >
            <legend className="krona-filter-label">{label}</legend>
            <div className="krona-filter-range-inputs">
              <div className="krona-filter-range-field">
                <label htmlFor={fromId} className="krona-filter-sublabel">
                  {fromLabelText}
                </label>
                <input
                  id={fromId}
                  type="date"
                  className="krona-filter-input krona-filter-input--date"
                  value={range.from || ''}
                  onChange={(e) => {
                    updateSingleFilter(filter.field, {
                      from: e.target.value || undefined,
                      to: range.to,
                    });
                  }}
                />
              </div>
              <span className="krona-filter-range-separator" aria-hidden="true">
                —
              </span>
              <div className="krona-filter-range-field">
                <label htmlFor={toId} className="krona-filter-sublabel">
                  {toLabelText}
                </label>
                <input
                  id={toId}
                  type="date"
                  className="krona-filter-input krona-filter-input--date"
                  value={range.to || ''}
                  onChange={(e) => {
                    updateSingleFilter(filter.field, {
                      from: range.from,
                      to: e.target.value || undefined,
                    });
                  }}
                />
              </div>
            </div>
          </fieldset>
        );
      }

      if (filter.type === 'number-range' || (filter as FilterDef<Fields>).type === 'money-range') {
        const numFilter = filter as NumberRangeFilterDef<Fields>;
        const isMoney = isMoneyRangeFilter(filter);
        const range: NumberRangeValue =
          (values[filter.field] as NumberRangeValue | undefined) || {};

        const minId = `${fieldId}-min`;
        const maxId = `${fieldId}-max`;

        const minLabelText = numFilter.minLabelKey
          ? t(numFilter.minLabelKey)
          : numFilter.minLabel || t('filter.min');

        const maxLabelText = numFilter.maxLabelKey
          ? t(numFilter.maxLabelKey)
          : numFilter.maxLabel || t('filter.max');

        if (isMoney) {
          return (
            <fieldset
              key={filter.field}
              className="krona-filter-item krona-filter-item--number-range"
            >
              <legend className="krona-filter-label">{label}</legend>
              <div className="krona-filter-range-inputs">
                <div className="krona-filter-range-field">
                  <label htmlFor={minId} className="krona-filter-sublabel">
                    {minLabelText}
                  </label>
                  <input
                    id={minId}
                    type="text"
                    inputMode="numeric"
                    className="krona-filter-input krona-filter-input--text"
                    value={range.min !== undefined ? String(range.min) : ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const val = raw !== '' && isValidMoneyBoundary(raw) ? raw : undefined;
                      updateSingleFilter(filter.field, {
                        min: val,
                        max: range.max,
                      });
                    }}
                  />
                </div>
                <span className="krona-filter-range-separator" aria-hidden="true">
                  —
                </span>
                <div className="krona-filter-range-field">
                  <label htmlFor={maxId} className="krona-filter-sublabel">
                    {maxLabelText}
                  </label>
                  <input
                    id={maxId}
                    type="text"
                    inputMode="numeric"
                    className="krona-filter-input krona-filter-input--text"
                    value={range.max !== undefined ? String(range.max) : ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const val = raw !== '' && isValidMoneyBoundary(raw) ? raw : undefined;
                      updateSingleFilter(filter.field, {
                        min: range.min,
                        max: val,
                      });
                    }}
                  />
                </div>
              </div>
            </fieldset>
          );
        }

        return (
          <fieldset
            key={filter.field}
            className="krona-filter-item krona-filter-item--number-range"
          >
            <legend className="krona-filter-label">{label}</legend>
            <div className="krona-filter-range-inputs">
              <div className="krona-filter-range-field">
                <label htmlFor={minId} className="krona-filter-sublabel">
                  {minLabelText}
                </label>
                <input
                  id={minId}
                  type="number"
                  step={numFilter.step}
                  min={numFilter.min}
                  max={numFilter.max}
                  className="krona-filter-input krona-filter-input--number"
                  value={range.min !== undefined ? range.min : ''}
                  onChange={(e) => {
                    const val = e.target.value === '' ? undefined : Number(e.target.value);
                    updateSingleFilter(filter.field, {
                      min: val,
                      max: range.max,
                    });
                  }}
                />
              </div>
              <span className="krona-filter-range-separator" aria-hidden="true">
                —
              </span>
              <div className="krona-filter-range-field">
                <label htmlFor={maxId} className="krona-filter-sublabel">
                  {maxLabelText}
                </label>
                <input
                  id={maxId}
                  type="number"
                  step={numFilter.step}
                  min={numFilter.min}
                  max={numFilter.max}
                  className="krona-filter-input krona-filter-input--number"
                  value={range.max !== undefined ? range.max : ''}
                  onChange={(e) => {
                    const val = e.target.value === '' ? undefined : Number(e.target.value);
                    updateSingleFilter(filter.field, {
                      min: range.min,
                      max: val,
                    });
                  }}
                />
              </div>
            </div>
          </fieldset>
        );
      }

      return null;
    });

  const showDesktopControls = isMobile !== true;
  const showMobileElements = isMobile !== false;

  return (
    <div
      role="search"
      aria-label={regionLabel}
      className={`krona-filter-bar ${className}`.trim()}
    >
      {/* Polite live region for screen reader announcements */}
      <div role="status" aria-live="polite" aria-atomic="true" className="krona-sr-only">
        {announcement}
      </div>

      {showDesktopControls && (
        <div className="krona-filter-bar-controls krona-filter-bar-controls--desktop">
          {renderFilterItems()}
        </div>
      )}

      {showMobileElements && (
        <div className="krona-filter-mobile-toggle-wrapper">
          <button
            type="button"
            ref={mobileToggleRef}
            className="krona-filter-mobile-toggle krona-touch-target"
            aria-expanded={isMobileDrawerOpen}
            aria-controls={`krona-filter-drawer-${instanceId}`}
            aria-label={t('filter.openMobileFilters')}
            onClick={() => handleMobileDrawerOpenChange(true)}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
            </svg>
            <span className="krona-filter-mobile-toggle-label">{t('filter.openMobileFilters')}</span>
            <Badge variant={activeCount > 0 ? 'info' : 'default'} className="krona-filter-badge">
              {activeCount}
            </Badge>
          </button>

          <Drawer
            id={`krona-filter-drawer-${instanceId}`}
            open={isMobileDrawerOpen}
            onClose={() => handleMobileDrawerOpenChange(false)}
            side="bottom"
            triggerRef={mobileToggleRef}
            title={t('filter.mobileTitle')}
            className="krona-filter-bottom-drawer"
            footer={
              <div className="krona-filter-drawer-footer-actions">
                {showClearAll && activeCount > 0 && (
                  <Button
                    variant="secondary"
                    size="md"
                    className="krona-filter-drawer-clear"
                    onClick={() => {
                      handleClearAll();
                    }}
                  >
                    {t('filter.clearAll')}
                  </Button>
                )}
                <Button
                  variant="primary"
                  size="md"
                  className="krona-filter-drawer-apply"
                  onClick={() => handleMobileDrawerOpenChange(false)}
                >
                  {t('filter.done')}
                </Button>
              </div>
            }
          >
            <div className="krona-filter-bar-controls krona-filter-bar-controls--drawer">
              {renderFilterItems('-drawer')}
            </div>
          </Drawer>
        </div>
      )}

      {/* Active chips and summary header */}
      {(showActiveChips || showClearAll || showActiveCount) && (
        <div className="krona-filter-bar-summary">
          <div className="krona-filter-bar-meta">
            {showActiveCount && (
              <div className="krona-filter-count">
                <Badge variant={activeCount > 0 ? 'info' : 'default'}>
                  {t('filter.activeCount', { count: activeCount })}
                </Badge>
              </div>
            )}

            {showClearAll && activeCount > 0 && (
              <Button
                variant="tertiary"
                size="sm"
                className="krona-filter-clear-all"
                onClick={handleClearAll}
              >
                {t('filter.clearAll')}
              </Button>
            )}
          </div>

          {showActiveChips && activeChips.length > 0 && (
            <ul className="krona-filter-chips" aria-label={t('filter.searchRegion')}>
              {activeChips.map((chip) => (
                <li key={chip.field} className="krona-filter-chip">
                  <span className="krona-filter-chip-text">
                    <strong className="krona-filter-chip-name">{chip.label}:</strong>{' '}
                    <span className="krona-filter-chip-value">{chip.formattedValue}</span>
                  </span>
                  <button
                    type="button"
                    className="krona-filter-chip-remove"
                    onClick={() => handleRemoveFilter(chip.field)}
                    aria-label={t('filter.removeFilter', { label: chip.label })}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
