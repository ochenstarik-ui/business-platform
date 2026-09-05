import React, { useId, useState } from 'react';

export type TooltipPlacement = 'top' | 'bottom';

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement;
  placement?: TooltipPlacement;
  id?: string;
  className?: string;
}

export function Tooltip({
  content,
  children,
  placement = 'top',
  id,
  className = '',
}: TooltipProps): React.JSX.Element {
  const generatedId = useId();
  const tooltipId = id || generatedId;
  const [isVisible, setIsVisible] = useState(false);

  const show = () => setIsVisible(true);
  const hide = () => setIsVisible(false);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      hide();
    }
  };

  return (
    <span
      className="krona-tooltip-anchor"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={handleKeyDown}
    >
      {React.cloneElement(children, {
        'aria-describedby': isVisible ? tooltipId : undefined,
      } as React.HTMLAttributes<HTMLElement>)}
      {isVisible && (
        <span
          id={tooltipId}
          role="tooltip"
          className={`krona-tooltip krona-tooltip--${placement} ${className}`.trim()}
        >
          {content}
        </span>
      )}
    </span>
  );
}
