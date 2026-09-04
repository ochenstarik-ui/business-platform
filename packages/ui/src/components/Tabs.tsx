import React, { useId, useState } from 'react';

export interface TabItem {
  id: string;
  label: React.ReactNode;
  content: React.ReactNode;
  disabled?: boolean;
  icon?: React.ReactNode;
}

export interface TabsProps {
  tabs: TabItem[];
  activeTab?: string;
  defaultTab?: string;
  onChange?: (tabId: string) => void;
  ariaLabel?: string;
  className?: string;
  id?: string;
}

export function Tabs({
  tabs,
  activeTab: controlledActiveTab,
  defaultTab,
  onChange,
  ariaLabel,
  className = '',
  id,
}: TabsProps): React.JSX.Element {
  const generatedId = useId();
  const baseId = id || generatedId;

  const [uncontrolledActiveTab, setUncontrolledActiveTab] = useState<string>(() => {
    if (defaultTab) return defaultTab;
    const firstEnabled = tabs.find((t) => !t.disabled);
    return firstEnabled ? firstEnabled.id : (tabs[0]?.id ?? '');
  });

  const isControlled = controlledActiveTab !== undefined;
  const currentTabId = isControlled ? controlledActiveTab : uncontrolledActiveTab;

  const selectTab = (tabId: string) => {
    if (!isControlled) {
      setUncontrolledActiveTab(tabId);
    }
    onChange?.(tabId);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const isNext = e.key === 'ArrowRight';
    const isPrev = e.key === 'ArrowLeft';
    const isHome = e.key === 'Home';
    const isEnd = e.key === 'End';

    if (!isNext && !isPrev && !isHome && !isEnd) return;

    e.preventDefault();
    const enabledTabs = tabs.filter((t) => !t.disabled);
    if (enabledTabs.length === 0) return;

    const currentIndex = enabledTabs.findIndex((t) => t.id === currentTabId);
    let nextIndex = currentIndex;

    if (isHome) {
      nextIndex = 0;
    } else if (isEnd) {
      nextIndex = enabledTabs.length - 1;
    } else if (isNext) {
      nextIndex = currentIndex < enabledTabs.length - 1 ? currentIndex + 1 : 0;
    } else if (isPrev) {
      nextIndex = currentIndex > 0 ? currentIndex - 1 : enabledTabs.length - 1;
    }

    const nextTab = enabledTabs[nextIndex];
    if (nextTab) {
      selectTab(nextTab.id);
      const tabButton = document.getElementById(`${baseId}-tab-${nextTab.id}`);
      tabButton?.focus();
    }
  };

  const currentTab = tabs.find((t) => t.id === currentTabId) || tabs[0];

  return (
    <div className={`krona-tabs ${className}`.trim()}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="krona-tablist"
        onKeyDown={handleKeyDown}
      >
        {tabs.map((tab) => {
          const isSelected = tab.id === currentTabId;
          const tabButtonId = `${baseId}-tab-${tab.id}`;
          const panelId = `${baseId}-panel-${tab.id}`;

          return (
            <button
              key={tab.id}
              id={tabButtonId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId}
              disabled={tab.disabled}
              tabIndex={isSelected ? 0 : -1}
              className={`krona-tab ${isSelected ? 'krona-tab--active' : ''}`.trim()}
              onClick={() => selectTab(tab.id)}
            >
              {tab.icon && <span aria-hidden="true">{tab.icon}</span>}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {currentTab && (
        <div
          id={`${baseId}-panel-${currentTab.id}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${currentTab.id}`}
          tabIndex={0}
          className="krona-tabpanel"
        >
          {currentTab.content}
        </div>
      )}
    </div>
  );
}
