import React from 'react';
import { useI18n } from '../i18n.js';
import { Button } from './Button.js';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  ariaLabel?: string;
  showPageNumbers?: boolean;
  maxVisiblePages?: number;
  className?: string;
}

export function Pagination({
  currentPage,
  totalPages,
  onPageChange,
  ariaLabel,
  showPageNumbers = true,
  maxVisiblePages = 5,
  className = '',
}: PaginationProps): React.JSX.Element {
  const { t } = useI18n();

  const handlePrev = () => {
    if (currentPage > 1) {
      onPageChange(currentPage - 1);
    }
  };

  const handleNext = () => {
    if (currentPage < totalPages) {
      onPageChange(currentPage + 1);
    }
  };

  const getPageNumbers = (): number[] => {
    if (totalPages <= maxVisiblePages) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    const half = Math.floor(maxVisiblePages / 2);
    let start = Math.max(1, currentPage - half);
    const end = Math.min(totalPages, start + maxVisiblePages - 1);

    if (end - start + 1 < maxVisiblePages) {
      start = Math.max(1, end - maxVisiblePages + 1);
    }

    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  };

  const pages = getPageNumbers();

  return (
    <nav
      role="navigation"
      aria-label={ariaLabel ?? t('ui.pagination.page', 'Пагинация')}
      className={`krona-pagination ${className}`.trim()}
    >
      <Button
        variant="secondary"
        size="sm"
        disabled={currentPage <= 1}
        onClick={handlePrev}
        aria-label={t('ui.pagination.prev', 'Назад')}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="15 18 9 12 15 6" />
        </svg>
        <span>{t('ui.pagination.prev', 'Назад')}</span>
      </Button>

      {showPageNumbers && (
        <div className="krona-pagination-pages" style={{ display: 'flex', gap: '0.25rem' }}>
          {pages.map((page) => {
            const isCurrent = page === currentPage;
            return (
              <button
                key={page}
                type="button"
                className={`krona-pagination-page ${
                  isCurrent ? 'krona-pagination-page--active' : ''
                }`.trim()}
                aria-current={isCurrent ? 'page' : undefined}
                aria-label={`${t('ui.pagination.page', 'Страница')} ${page}`}
                onClick={() => onPageChange(page)}
              >
                {page}
              </button>
            );
          })}
        </div>
      )}

      <Button
        variant="secondary"
        size="sm"
        disabled={currentPage >= totalPages}
        onClick={handleNext}
        aria-label={t('ui.pagination.next', 'Вперед')}
      >
        <span>{t('ui.pagination.next', 'Вперед')}</span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </Button>
    </nav>
  );
}
