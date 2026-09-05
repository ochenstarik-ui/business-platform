import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changeLanguage } from '@krona/config/i18n';

import {
  KRONA_UI_VERSION,
  Button,
  IconButton,
  Input,
  Textarea,
  Select,
  Checkbox,
  Radio,
  RadioGroup,
  Switch,
  Modal,
  Drawer,
  Popover,
  Tooltip,
  Dropdown,
  Tabs,
  Card,
  Badge,
  Avatar,
  Pagination,
  Alert,
  Toast,
  ToastContainer,
  Skeleton,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../src/index.js';

describe('@krona/ui Design System & Primitives (KRONA-DEV-09)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  it('exports KRONA_UI_VERSION', () => {
    expect(KRONA_UI_VERSION).toBe('0.1.0');
  });

  describe('Architectural Invariants & Convergence with @krona/config', () => {
    function getFilesRecursively(dir: string): string[] {
      const files: string[] = [];
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          files.push(...getFilesRecursively(fullPath));
        } else {
          files.push(fullPath);
        }
      }
      return files;
    }

    it('contains NO raw HEX colors in packages/ui/src/**', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const allSrcFiles = getFilesRecursively(srcDir);
      const hexPattern = /#[0-9a-fA-F]{3,8}\b/;

      for (const filePath of allSrcFiles) {
        const content = readFileSync(filePath, 'utf8');
        const match = hexPattern.exec(content);
        expect(
          match,
          `File ${filePath} contains raw HEX code: ${match ? match[0] : ''}. Raw HEX codes are forbidden in TSX/CSS components.`,
        ).toBeNull();
      }
    });

    it('contains NO raw Russian/Cyrillic strings in packages/ui/src/**/*.tsx', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const tsxFiles = getFilesRecursively(srcDir).filter((f) => f.endsWith('.tsx'));
      const cyrillicPattern = /[а-яё]/i;

      for (const filePath of tsxFiles) {
        const content = readFileSync(filePath, 'utf8');
        const match = cyrillicPattern.exec(content);
        expect(
          match,
          `File ${filePath} contains raw Cyrillic characters: ${match ? match[0] : ''}. Raw Russian strings are forbidden in TSX components.`,
        ).toBeNull();
      }
    });

    it('ships styles.css with component rules using only CSS variables (no raw colors)', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const stylesPath = join(srcDir, 'styles.css');
      expect(existsSync(stylesPath)).toBe(true);
      const content = readFileSync(stylesPath, 'utf8');
      expect(content).toContain('.krona-btn');
      expect(content).toContain('.krona-input');
      expect(content).toContain('var(--krona-');
      expect(content).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(content).not.toMatch(/\brgba?\(/);
      const colorDecls = content.match(/(?:color|background(?:-color)?|border-color)\s*:\s*[^;{]+;/g) ?? [];
      for (const decl of colorDecls) {
        if (
          decl.includes('transparent') ||
          decl.includes('currentColor') ||
          decl.includes('inherit')
        ) {
          continue;
        }
        expect(decl, `non-variable color decl: ${decl}`).toMatch(/var\(--krona-/);
      }
    });
  });

  describe('i18n Integration with @krona/config/i18n', () => {
    it('EmptyState outputs Russian text on ru and English on en', async () => {
      await changeLanguage('ru');
      const ruHtml = renderToStaticMarkup(React.createElement(EmptyState, null));
      expect(ruHtml).toContain('Нет данных');
      expect(ruHtml).toContain('Данные для отображения отсутствуют');

      await changeLanguage('en');
      const enHtml = renderToStaticMarkup(React.createElement(EmptyState, null));
      expect(enHtml).toContain('No data');
      expect(enHtml).toContain('There is no data to display');

      await changeLanguage('ru');
    });

    it('Pagination outputs Russian navigation on ru and English on en', async () => {
      await changeLanguage('ru');
      const ruHtml = renderToStaticMarkup(
        React.createElement(Pagination, {
          currentPage: 1,
          totalPages: 5,
          onPageChange: () => {},
        }),
      );
      expect(ruHtml).toContain('Назад');
      expect(ruHtml).toContain('Вперед');
      expect(ruHtml).toContain('aria-label="Пагинация"');
      expect(ruHtml).toContain('aria-label="Страница 1"');

      await changeLanguage('en');
      const enHtml = renderToStaticMarkup(
        React.createElement(Pagination, {
          currentPage: 1,
          totalPages: 5,
          onPageChange: () => {},
        }),
      );
      expect(enHtml).toContain('Previous');
      expect(enHtml).toContain('Next');
      expect(enHtml).toContain('aria-label="Pagination"');
      expect(enHtml).toContain('aria-label="Page 1"');

      await changeLanguage('ru');
    });

    it('IconButton translates ariaLabelKey when provided, or falls back to ariaLabel', async () => {
      await changeLanguage('ru');
      const icon = React.createElement('span', null, '★');
      const ruHtml = renderToStaticMarkup(
        React.createElement(IconButton, {
          ariaLabel: 'Custom Fallback',
          ariaLabelKey: 'ui.common.close',
          icon,
        }),
      );
      expect(ruHtml).toContain('aria-label="Закрыть"');

      await changeLanguage('en');
      const enHtml = renderToStaticMarkup(
        React.createElement(IconButton, {
          ariaLabel: 'Custom Fallback',
          ariaLabelKey: 'ui.common.close',
          icon,
        }),
      );
      expect(enHtml).toContain('aria-label="Close"');

      const rawLabelHtml = renderToStaticMarkup(
        React.createElement(IconButton, {
          ariaLabel: 'Custom Action',
          icon,
        }),
      );
      expect(rawLabelHtml).toContain('aria-label="Custom Action"');

      await changeLanguage('ru');
    });
  });

  describe('1. Button', () => {
    it('renders with default primary variant, md size and button type', () => {
      const html = renderToStaticMarkup(
        React.createElement(Button, null, 'Click Me'),
      );
      expect(html).toContain('class="krona-btn krona-btn--primary krona-btn--md"');
      expect(html).toContain('type="button"');
      expect(html).toContain('Click Me');
    });

    it('renders secondary, tertiary, danger variants and sizes', () => {
      const dangerHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: 'danger', size: 'lg' }, 'Delete'),
      );
      expect(dangerHtml).toContain('krona-btn--danger');
      expect(dangerHtml).toContain('krona-btn--lg');

      const secondarySmHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: 'secondary', size: 'sm' }, 'Cancel'),
      );
      expect(secondarySmHtml).toContain('krona-btn--secondary');
      expect(secondarySmHtml).toContain('krona-btn--sm');
    });

    it('renders loading state with aria-busy="true", spinner role="status", and disabled', () => {
      const html = renderToStaticMarkup(
        React.createElement(Button, { loading: true }, 'Save'),
      );
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain('disabled=""');
      expect(html).toContain('krona-btn--loading');
      expect(html).toContain('krona-loading-spinner');
      expect(html).toContain('role="status"');
    });

    it('renders disabled state', () => {
      const html = renderToStaticMarkup(
        React.createElement(Button, { disabled: true }, 'Disabled'),
      );
      expect(html).toContain('disabled=""');
      expect(html).toContain('krona-btn--disabled');
    });
  });

  describe('2. IconButton', () => {
    it('renders icon button with mandatory translated aria-label and icon', () => {
      const icon = React.createElement('span', { className: 'test-icon' }, '★');
      const html = renderToStaticMarkup(
        React.createElement(IconButton, {
          ariaLabel: 'Закрыть',
          ariaLabelKey: 'ui.common.close',
          icon,
        }),
      );
      expect(html).toContain('aria-label="Закрыть"');
      expect(html).toContain('krona-icon-btn');
      expect(html).toContain('test-icon');
    });
  });

  describe('3. Input', () => {
    it('renders label with htmlFor matching input id', () => {
      const html = renderToStaticMarkup(
        React.createElement(Input, {
          id: 'user-email',
          label: 'Электронная почта',
          placeholder: 'name@example.com',
        }),
      );
      expect(html).toContain('for="user-email"');
      expect(html).toContain('id="user-email"');
      expect(html).toContain('placeholder="name@example.com"');
    });

    it('renders helper text linked by aria-describedby', () => {
      const html = renderToStaticMarkup(
        React.createElement(Input, {
          id: 'user-login',
          helperText: 'Не менее 3 символов',
        }),
      );
      expect(html).toContain('aria-describedby="user-login-helper"');
      expect(html).toContain('id="user-login-helper"');
      expect(html).toContain('Не менее 3 символов');
    });

    it('renders error state with aria-invalid="true" and role="alert"', () => {
      const html = renderToStaticMarkup(
        React.createElement(Input, {
          id: 'user-login',
          error: 'Поле обязательно',
        }),
      );
      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain('aria-describedby="user-login-error"');
      expect(html).toContain('role="alert"');
      expect(html).toContain('krona-input--error');
    });

    it('renders disabled state', () => {
      const html = renderToStaticMarkup(
        React.createElement(Input, { disabled: true }),
      );
      expect(html).toContain('disabled=""');
      expect(html).toContain('krona-input--disabled');
    });
  });

  describe('4. Textarea', () => {
    it('renders textarea with rows, label, and error state', () => {
      const html = renderToStaticMarkup(
        React.createElement(Textarea, {
          id: 'comments',
          label: 'Комментарий',
          rows: 5,
          error: 'Превышена длина',
        }),
      );
      expect(html).toContain('rows="5"');
      expect(html).toContain('krona-textarea');
      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain('Превышена длина');
    });
  });

  describe('5. Select', () => {
    it('renders accessible select with options and placeholder', () => {
      const options = [
        { value: 'opt1', label: 'Опция 1' },
        { value: 'opt2', label: 'Опция 2', disabled: true },
      ];
      const html = renderToStaticMarkup(
        React.createElement(Select, {
          id: 'test-select',
          label: 'Категория',
          options,
          placeholder: 'Выберите категорию...',
        }),
      );
      expect(html).toContain('krona-select');
      expect(html).toContain('value="opt1"');
      expect(html).toContain('Опция 1');
      expect(html).toContain('disabled=""');
      expect(html).toContain('Выберите категорию...');
    });
  });

  describe('6. Checkbox', () => {
    it('renders custom accessible checkbox in checked and indeterminate states', () => {
      const checkedHtml = renderToStaticMarkup(
        React.createElement(Checkbox, { checked: true, label: 'Согласен' }),
      );
      expect(checkedHtml).toContain('krona-checkbox--checked');
      expect(checkedHtml).toContain('checked=""');
      expect(checkedHtml).toContain('aria-checked="true"');

      const indetHtml = renderToStaticMarkup(
        React.createElement(Checkbox, { indeterminate: true, label: 'Выбрать часть' }),
      );
      expect(indetHtml).toContain('krona-checkbox--indeterminate');
      expect(indetHtml).toContain('aria-checked="mixed"');
    });
  });

  describe('7. Radio & RadioGroup', () => {
    it('renders radiogroup with role="radiogroup" and accessible radio options', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          RadioGroup,
          { name: 'role', value: 'admin', label: 'Роль пользователя' },
          React.createElement(Radio, { value: 'user', label: 'Пользователь' }),
          React.createElement(Radio, { value: 'admin', label: 'Администратор' }),
        ),
      );
      expect(html).toContain('role="radiogroup"');
      expect(html).toContain('name="role"');
      expect(html).toContain('value="admin"');
      expect(html).toContain('krona-radio--checked');
    });
  });

  describe('8. Switch', () => {
    it('renders toggle switch with role="switch" and aria-checked', () => {
      const html = renderToStaticMarkup(
        React.createElement(Switch, { checked: true, label: 'Уведомления' }),
      );
      expect(html).toContain('role="switch"');
      expect(html).toContain('aria-checked="true"');
      expect(html).toContain('krona-switch--checked');
      expect(html).toContain('Уведомления');
    });
  });

  describe('9. Modal', () => {
    it('renders dialog window with role="dialog", aria-modal="true" and header/body/footer', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Modal,
          {
            open: true,
            onClose: () => {},
            title: 'Удаление записи',
            description: 'Вы уверены?',
            footer: React.createElement(Button, { variant: 'danger' }, 'Удалить'),
          },
          React.createElement('p', null, 'Действие необратимо.'),
        ),
      );
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('aria-labelledby=');
      expect(html).toContain('aria-describedby=');
      expect(html).toContain('Удаление записи');
      expect(html).toContain('Вы уверены?');
      expect(html).toContain('Действие необратимо.');
    });

    it('returns null when open=false', () => {
      const html = renderToStaticMarkup(
        React.createElement(Modal, { open: false, onClose: () => {} }, 'Content'),
      );
      expect(html).toBe('');
    });
  });

  describe('10. Drawer', () => {
    it('renders side drawer with role="dialog" and correct side class', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Drawer,
          {
            open: true,
            side: 'left',
            onClose: () => {},
            title: 'Фильтры',
          },
          'Тело панели',
        ),
      );
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('krona-drawer--left');
      expect(html).toContain('Фильтры');
    });
  });

  describe('11. Popover', () => {
    it('renders popover trigger and content when open', () => {
      const html = renderToStaticMarkup(
        React.createElement(Popover, {
          open: true,
          trigger: React.createElement('button', null, 'Открыть'),
          content: React.createElement('div', null, 'Содержимое'),
        }),
      );
      expect(html).toContain('aria-haspopup="dialog"');
      expect(html).toContain('aria-expanded="true"');
      expect(html).toContain('krona-popover');
      expect(html).toContain('Содержимое');
    });
  });

  describe('12. Tooltip', () => {
    it('renders tooltip trigger with children', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Tooltip,
          { content: 'Подсказка' },
          React.createElement('button', null, 'Наведи на меня'),
        ),
      );
      expect(html).toContain('krona-tooltip-anchor');
      expect(html).toContain('Наведи на меня');
    });
  });

  describe('13. Dropdown', () => {
    it('renders action menu with role="menu" and menuitems', () => {
      const items = [
        { key: 'edit', label: 'Редактировать' },
        { key: 'div', divider: true },
        { key: 'delete', label: 'Удалить', danger: true },
      ];
      const html = renderToStaticMarkup(
        React.createElement(Dropdown, {
          open: true,
          trigger: React.createElement('button', null, 'Действия'),
          items,
        }),
      );
      expect(html).toContain('role="menu"');
      expect(html).toContain('role="menuitem"');
      expect(html).toContain('role="separator"');
      expect(html).toContain('krona-dropdown-item--danger');
      expect(html).toContain('Редактировать');
    });
  });

  describe('14. Tabs', () => {
    it('renders tabs with role="tablist", role="tab", role="tabpanel" and aria-selected', () => {
      const tabs = [
        { id: 'general', label: 'Общее', content: 'Контент общих настроек' },
        { id: 'security', label: 'Безопасность', content: 'Контент безопасности' },
      ];
      const html = renderToStaticMarkup(
        React.createElement(Tabs, { tabs, activeTab: 'general' }),
      );
      expect(html).toContain('role="tablist"');
      expect(html).toContain('role="tab"');
      expect(html).toContain('role="tabpanel"');
      expect(html).toContain('aria-selected="true"');
      expect(html).toContain('aria-controls=');
      expect(html).toContain('Контент общих настроек');
    });
  });

  describe('15. Card', () => {
    it('renders card with header, body, footer and interactive state', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Card,
          {
            header: 'Заголовок карточки',
            footer: 'Подвал',
            interactive: true,
          },
          'Тело карточки',
        ),
      );
      expect(html).toContain('krona-card--interactive');
      expect(html).toContain('krona-card-header');
      expect(html).toContain('krona-card-body');
      expect(html).toContain('krona-card-footer');
    });
  });

  describe('16. Badge', () => {
    it('renders variants and supports icon for accessible meaning', () => {
      const icon = React.createElement('span', { className: 'status-icon' }, '✓');
      const html = renderToStaticMarkup(
        React.createElement(Badge, { variant: 'success', icon }, 'Активен'),
      );
      expect(html).toContain('krona-badge--success');
      expect(html).toContain('status-icon');
      expect(html).toContain('Активен');
    });
  });

  describe('17. Avatar', () => {
    it('renders img when src is provided', () => {
      const html = renderToStaticMarkup(
        React.createElement(Avatar, { src: 'https://example.com/avatar.jpg', name: 'Иван' }),
      );
      expect(html).toContain('krona-avatar-img');
      expect(html).toContain('src="https://example.com/avatar.jpg"');
      expect(html).toContain('aria-label="Иван"');
    });

    it('computes initials fallback when src is missing', () => {
      const html = renderToStaticMarkup(
        React.createElement(Avatar, { name: 'Иван Иванов' }),
      );
      expect(html).toContain('krona-avatar-fallback');
      expect(html).toContain('ИИ');
    });
  });

  describe('18. Pagination', () => {
    it('renders navigation with prev/next buttons and page numbers', () => {
      const html = renderToStaticMarkup(
        React.createElement(Pagination, {
          currentPage: 2,
          totalPages: 5,
          onPageChange: () => {},
        }),
      );
      expect(html).toContain('role="navigation"');
      expect(html).toContain('aria-current="page"');
      expect(html).toContain('krona-pagination-page--active');
    });
  });

  describe('19. Alert', () => {
    it('renders severity info with role="status" and danger with role="alert"', () => {
      const infoHtml = renderToStaticMarkup(
        React.createElement(Alert, { severity: 'info', title: 'Информация' }, 'Текст'),
      );
      expect(infoHtml).toContain('role="status"');
      expect(infoHtml).toContain('krona-alert--info');

      const dangerHtml = renderToStaticMarkup(
        React.createElement(Alert, { severity: 'danger', dismissible: true }, 'Ошибка'),
      );
      expect(dangerHtml).toContain('role="alert"');
      expect(dangerHtml).toContain('krona-alert--danger');
      expect(dangerHtml).toContain('krona-alert-close');
    });
  });

  describe('20. Toast & ToastContainer', () => {
    it('renders Toast with message, close button and severity', () => {
      const html = renderToStaticMarkup(
        React.createElement(Toast, {
          id: 't-1',
          title: 'Уведомление',
          message: 'Текст уведомления',
          severity: 'info',
          onClose: () => {},
        }),
      );
      expect(html).toContain('krona-toast--info');
      expect(html).toContain('Уведомление');
      expect(html).toContain('Текст уведомления');
      expect(html).toContain('role="status"');
    });

    it('renders ToastContainer with role="region" and aria-live="polite"', () => {
      const toasts = [
        { id: '1', title: 'Успешно', message: 'Данные сохранены', severity: 'success' as const },
      ];
      const html = renderToStaticMarkup(
        React.createElement(ToastContainer, { toasts, onClose: () => {} }),
      );
      expect(html).toContain('role="region"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('krona-toast--success');
      expect(html).toContain('Данные сохранены');
    });
  });

  describe('21. Skeleton', () => {
    it('renders loading skeleton placeholder with aria-hidden="true"', () => {
      const html = renderToStaticMarkup(
        React.createElement(Skeleton, { variant: 'circular', animation: 'wave', width: 40, height: 40 }),
      );
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('krona-skeleton--circular');
      expect(html).toContain('krona-skeleton--wave');
      expect(html).toContain('width:40px');
      expect(html).toContain('height:40px');
    });
  });

  describe('22. EmptyState', () => {
    it('renders empty state with title, description and action', () => {
      const action = React.createElement(Button, null, 'Создать объект');
      const html = renderToStaticMarkup(
        React.createElement(EmptyState, {
          title: 'Нет заказов',
          description: 'Создайте ваш первый заказ',
          action,
        }),
      );
      expect(html).toContain('krona-empty-state');
      expect(html).toContain('Нет заказов');
      expect(html).toContain('Создайте ваш первый заказ');
      expect(html).toContain('Создать объект');
    });
  });

  describe('23. ErrorState', () => {
    it('renders error state with role="alert" and retry button', () => {
      const html = renderToStaticMarkup(
        React.createElement(ErrorState, {
          title: 'Сбой соединения',
          message: 'Сервер недоступен',
          onRetry: () => {},
          retryLabel: 'Повторить попытку',
        }),
      );
      expect(html).toContain('role="alert"');
      expect(html).toContain('krona-error-state');
      expect(html).toContain('Сбой соединения');
      expect(html).toContain('Сервер недоступен');
      expect(html).toContain('Повторить попытку');
    });
  });

  describe('24. LoadingState', () => {
    it('renders loading state with role="status", aria-busy="true" and overlay option', () => {
      const html = renderToStaticMarkup(
        React.createElement(LoadingState, {
          message: 'Загрузка модуля...',
          overlay: true,
        }),
      );
      expect(html).toContain('role="status"');
      expect(html).toContain('aria-busy="true"');
      expect(html).toContain('krona-loading-state--overlay');
      expect(html).toContain('krona-loading-spinner');
      expect(html).toContain('Загрузка модуля...');
    });
  });
});
