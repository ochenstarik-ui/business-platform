import React, { forwardRef } from 'react';

export type SkeletonVariant = 'text' | 'circular' | 'rectangular';
export type SkeletonAnimation = 'pulse' | 'wave' | 'none';

export interface SkeletonProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: SkeletonVariant;
  animation?: SkeletonAnimation;
  width?: string | number;
  height?: string | number;
}

export const Skeleton = forwardRef<HTMLSpanElement, SkeletonProps>(function Skeleton(
  {
    variant = 'text',
    animation = 'pulse',
    width,
    height,
    style,
    className = '',
    ...rest
  },
  ref,
) {
  const skeletonClassNames = [
    'krona-skeleton',
    `krona-skeleton--${variant}`,
    animation !== 'none' ? `krona-skeleton--${animation}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const customStyle: React.CSSProperties = {
    ...style,
    width: width !== undefined ? (typeof width === 'number' ? `${width}px` : width) : undefined,
    height: height !== undefined ? (typeof height === 'number' ? `${height}px` : height) : undefined,
  };

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={skeletonClassNames}
      style={customStyle}
      {...rest}
    />
  );
});
